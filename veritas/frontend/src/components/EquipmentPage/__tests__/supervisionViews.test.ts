import { describe, expect, it, vi } from "vitest";
import {
  countViews,
  detectNewArrivals,
  filterByView,
  formatAge,
  isDeadlineItem,
  isHandledBy,
  rootMatchesView,
  syncFreshness,
} from "../supervision/supervisionViews";
import {
  buildAlertMenuEntries,
  initials,
  primaryAction,
} from "../supervision/supervisionAlertActions";

const ME = "user-1";
const open = { id: "1", alertId: "a1", workflowStatus: "open", domain: "devices" };
const mine = {
  id: "2",
  alertId: "a2",
  workflowStatus: "acked",
  domain: "devices",
  alertState: { ackedBy: ME },
};
const other = {
  id: "3",
  alertId: "a3",
  workflowStatus: "linked",
  domain: "devices",
  alertState: { ackedBy: "user-2" },
};
const deadline = { id: "4", alertId: "a4", workflowStatus: "open", domain: "contracts" };
const child = {
  id: "5",
  alertId: "a5",
  workflowStatus: "open",
  domain: "devices",
  isMergeChild: true,
  parentAlertId: "a2",
};
const all = [open, mine, other, deadline, child];

describe("supervision views", () => {
  it("keeps contract deadlines out of the work queue", () => {
    expect(rootMatchesView(deadline, "todo", ME)).toBe(false);
    expect(rootMatchesView(deadline, "in_progress", ME)).toBe(false);
  });

  it("puts an alert in « Les miennes » only when the current user handles it", () => {
    expect(isHandledBy(mine, ME)).toBe(true);
    expect(isHandledBy(other, ME)).toBe(false);
    expect(isHandledBy(open, ME)).toBe(false);
    expect(isHandledBy(mine, null)).toBe(false);
  });

  it("uses the intervention assignee when there is one", () => {
    const takenOver = { ...mine, intervention: { assigneeUserId: "user-2" } };
    expect(isHandledBy(takenOver, ME)).toBe(false);
    expect(isHandledBy(takenOver, "user-2")).toBe(true);
  });

  it("treats a legacy ticket link as in progress", () => {
    expect(rootMatchesView(other, "in_progress", ME)).toBe(true);
    expect(rootMatchesView(other, "todo", ME)).toBe(false);
  });

  it("counts one line per main alert", () => {
    expect(countViews(all, ME)).toEqual({ todo: 1, mine: 1, in_progress: 2 });
  });

  it("lets merged alerts follow their main alert", () => {
    const ids = filterByView(all, all, "mine", ME).map((item) => item.id);
    expect(ids).toEqual(["2", "5"]);
    expect(filterByView(all, all, "todo", ME).map((item) => item.id)).toEqual(["1"]);
  });

  it("shows every live alert in one list, without contract deadlines", () => {
    const ids = filterByView(all, all, "all", ME).map((item) => item.id);
    expect(ids).toEqual(all.filter((item) => !isDeadlineItem(item)).map((item) => item.id));
  });

  it("formats ages briefly", () => {
    expect(formatAge(null)).toBe("—");
    expect(formatAge(0)).toBe("1 min");
    expect(formatAge(42)).toBe("42 min");
    expect(formatAge(190)).toBe("3 h");
    expect(formatAge(3000)).toBe("2 j");
  });
});

describe("TV wall", () => {
  const now = Date.parse("2026-12-01T10:00:00Z");
  const ago = (min: number) => new Date(now - min * 60000).toISOString();

  it("says how old the last sync is, and when it is late", () => {
    const base = { pollerActive: true, syncIntervalMinutes: 15 };
    expect(syncFreshness({ ...base, lastPollerAt: ago(4) }, now)).toEqual({
      state: "fresh",
      minutes: 4,
    });
    // A manual sync counts too: the newest wins.
    expect(syncFreshness({ ...base, lastPollerAt: ago(90), lastManualAt: ago(2) }, now).state).toBe(
      "fresh",
    );
    expect(syncFreshness({ ...base, lastPollerAt: ago(45) }, now).state).toBe("late");
    expect(syncFreshness({ ...base }, now).state).toBe("never");
    expect(syncFreshness({ pollerActive: false, lastPollerAt: ago(3) }, now).state).toBe(
      "suspended",
    );
  });

  it("announces only open alerts that were not there before", () => {
    const first = detectNewArrivals(null, [open, mine]);
    expect(first.arrived).toEqual([]);
    const fresh = { id: "9", alertId: "a9", workflowStatus: "open", domain: "devices" };
    const next = detectNewArrivals(first.known, [open, mine, fresh, deadline, child]);
    expect(next.arrived.map((item: { id: string }) => item.id)).toEqual(["9"]);
    expect(detectNewArrivals(next.known, [open, mine, fresh]).arrived).toEqual([]);
  });

  it("leaves out alerts of a tool set to arrive without popup or sound", () => {
    const first = detectNewArrivals(null, [open]);
    const loud = { id: "mk:1:eq:cpu", workflowStatus: "open", domain: "devices" };
    const quiet = { id: "bd:1:ep:threat", workflowStatus: "open", domain: "devices" };
    const next = detectNewArrivals(first.known, [open, loud, quiet], {
      isSilent: (item: { id: string }) => item.id.startsWith("bd:"),
    });
    expect(next.arrived.map((item: { id: string }) => item.id)).toEqual(["mk:1:eq:cpu"]);
    // Connue quand même : elle ne surgit pas plus tard si on remet le son.
    expect(next.known.has("bd:1:ep:threat")).toBe(true);
  });
});

describe("alert actions", () => {
  const n2 = { primary: { take: "Prendre", resolve: "Résoudre" }, menu: {} };

  const keys = (item: object, handlers = {}) =>
    buildAlertMenuEntries(item, n2, handlers).map((entry: { key: string }) => entry.key);
  const mkOpen = { ...open, id: "mk:1:eq:disk", queueItemId: "mk:1:eq:disk" };
  const mkMine = { ...mine, id: "mk:1:eq:cpu", queueItemId: "mk:1:eq:cpu" };
  const mkLinked = { ...mkMine, workflowStatus: "linked", linkedTicketId: "t1" };

  it("offers to take an open alert, then its follow-up once created", () => {
    expect(primaryAction(open, n2)?.kind).toBe("take");
    expect(primaryAction(mkOpen, n2)?.kind).toBe("take");
    expect(primaryAction(mkMine, n2)?.kind).toBe("follow");
    expect(primaryAction(mkLinked, n2)?.kind).toBe("follow");
    expect(primaryAction(child, n2)).toBeNull();
  });

  it("never closes an alert by hand: no resolve, release, ignore or unmerge", () => {
    const handlers = { onMaintenance: () => {}, onIgnore: () => {}, onResync: () => {} };
    for (const item of [open, mine, mkOpen, mkMine, mkLinked, child]) {
      const k = keys(item, handlers);
      for (const removed of ["resolve", "release", "ignore", "unmerge", "resync", "ticket"]) {
        expect(k).not.toContain(removed);
      }
    }
    expect(primaryAction(mine, n2)?.kind).not.toBe("resolve");
  });

  it("opens the follow-up of an alert that has one, and still opens a legacy ticket", () => {
    const handlers = { onOpenFollow: () => {} };
    const followed = { ...mine, intervention: { id: "i1", number: 1 } };
    expect(keys(followed, handlers)).toContain("follow");
    expect(keys(open, handlers)).not.toContain("follow");
    expect(keys(child, handlers)).not.toContain("follow");
    expect(keys(mkLinked)).toContain("openTicket");
  });

  it("silences supervision alerts only through a pause", () => {
    const handlers = { onMaintenance: () => {} };
    expect(keys(mkOpen, handlers)).toContain("pause");
  });

  it("re-reads a Checkmk alert's device on demand, and only Checkmk alerts", () => {
    const onRefresh = vi.fn();
    const entries = buildAlertMenuEntries(mkOpen, n2, { onRefresh });
    const refresh = entries.find((entry: { key: string }) => entry.key === "refresh");
    expect(refresh).toBeTruthy();
    refresh?.onClick?.();
    expect(onRefresh).toHaveBeenCalledWith(mkOpen);
    expect(keys(open, { onRefresh })).not.toContain("refresh");
    // Lecture seule (« voir ») : pas de handler, pas d'entrée.
    expect(keys(mkOpen)).not.toContain("refresh");
    const busy = buildAlertMenuEntries(mkOpen, n2, { onRefresh }, { busy: true });
    expect(busy.find((entry: { key: string }) => entry.key === "refresh")?.disabled).toBe(true);
  });

  it("never starts or ends the menu with a separator", () => {
    const entries = buildAlertMenuEntries(child, n2, {});
    expect(entries[0]?.separator).toBeFalsy();
    expect(entries[entries.length - 1]?.separator).toBeFalsy();
  });

  it("builds initials from a name", () => {
    expect(initials("Sophie Martin")).toBe("SM");
    expect(initials("lucas.goulinet")).toBe("LG");
  });
});

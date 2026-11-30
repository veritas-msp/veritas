import { describe, expect, it } from "vitest";
import {
  countViews,
  filterByView,
  formatAge,
  isHandledBy,
  rootMatchesView,
} from "../supervisionViews";
import { buildAlertMenuEntries, initials, primaryAction } from "../supervisionAlertActions";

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
    expect(rootMatchesView(deadline, "all", ME)).toBe(false);
    expect(rootMatchesView(deadline, "deadlines", ME)).toBe(true);
    expect(rootMatchesView(open, "deadlines", ME)).toBe(false);
  });

  it("puts an alert in « Mes alertes » only when the current user handles it", () => {
    expect(isHandledBy(mine, ME)).toBe(true);
    expect(isHandledBy(other, ME)).toBe(false);
    expect(isHandledBy(open, ME)).toBe(false);
    expect(isHandledBy(mine, null)).toBe(false);
  });

  it("counts one line per main alert", () => {
    expect(countViews(all, ME)).toEqual({ todo: 1, mine: 1, in_progress: 2, all: 3, deadlines: 1 });
  });

  it("lets merged alerts follow their main alert", () => {
    const ids = filterByView(all, all, "mine", ME).map((item) => item.id);
    expect(ids).toEqual(["2", "5"]);
    expect(filterByView(all, all, "todo", ME).map((item) => item.id)).toEqual(["1"]);
  });

  it("formats ages briefly", () => {
    expect(formatAge(null)).toBe("—");
    expect(formatAge(0)).toBe("1 min");
    expect(formatAge(42)).toBe("42 min");
    expect(formatAge(190)).toBe("3 h");
    expect(formatAge(3000)).toBe("2 j");
  });
});

describe("alert actions", () => {
  const n2 = { primary: { take: "Prendre", resolve: "Résoudre" }, menu: {} };

  it("offers to take an open alert and to resolve a handled one", () => {
    expect(primaryAction(open, n2)?.kind).toBe("take");
    expect(primaryAction(mine, n2)?.kind).toBe("resolve");
    expect(primaryAction(child, n2)).toBeNull();
  });

  it("only offers the support ticket once the alert is taken", () => {
    const keys = (item: object) =>
      buildAlertMenuEntries(item, n2, {}).map((entry: { key: string }) => entry.key);
    expect(keys(open)).not.toContain("ticket");
    expect(keys(mine)).toContain("ticket");
    expect(keys(mine)).toContain("release");
    expect(keys(child)).toContain("unmerge");
    expect(keys(child)).not.toContain("ignore");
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

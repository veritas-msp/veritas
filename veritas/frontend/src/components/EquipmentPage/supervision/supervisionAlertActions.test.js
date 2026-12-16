import { describe, expect, it, vi } from "vitest";

import { buildAlertMenuEntries, isProjectLink, primaryAction } from "./supervisionAlertActions";

const n2 = { primary: { take: "Créer un suivi", follow: "Suivi" }, menu: { pause: "Pause" } };
const openAlert = { id: "mk:1", queueItemId: "mk:1", workflowStatus: "open" };

describe("primaryAction", () => {
  it("offers to take an open alert when the user may act", () => {
    expect(primaryAction(openAlert, n2)?.kind).toBe("take");
  });

  it("offers nothing on an open alert in read-only mode", () => {
    expect(primaryAction(openAlert, n2, { canTake: false })).toBeNull();
  });

  it("still lets a read-only user open an existing follow-up", () => {
    const handled = { ...openAlert, workflowStatus: "acked" };
    expect(primaryAction(handled, n2, { canTake: false })?.kind).toBe("follow");
  });
});

describe("buildAlertMenuEntries", () => {
  it("hides the pause entry without a maintenance handler", () => {
    const keys = (handlers) => buildAlertMenuEntries(openAlert, n2, handlers).map((e) => e.key);
    expect(keys({ onMaintenance: () => {} })).toContain("pause");
    expect(keys({})).not.toContain("pause");
  });
});

describe("buildAlertMenuEntries — ticket", () => {
  const menu = { ...n2.menu, ticket: "Créer un ticket", openTicket: "Ouvrir le ticket" };
  const copy = { ...n2, menu };
  const entry = (item, handlers) =>
    buildAlertMenuEntries(item, copy, handlers).find((e) => /Ticket$/.test(e.key || ""));

  it("offers « Créer un ticket » on an alert without ticket", () => {
    const onCreateTicket = vi.fn();
    const found = entry(openAlert, { onCreateTicket });
    expect(found?.key).toBe("createTicket");
    found.onClick();
    expect(onCreateTicket).toHaveBeenCalledWith(openAlert);
  });

  it("hides it without the handler (read-only) and on a merged child", () => {
    expect(entry(openAlert, {})).toBeUndefined();
    expect(
      entry({ ...openAlert, isMergeChild: true }, { onCreateTicket: () => {} }),
    ).toBeUndefined();
  });

  it("opens the linked ticket, or the linked project, instead", () => {
    const linked = { ...openAlert, linkedTicketId: "t-1", linkedTicketKind: "support" };
    const handlers = { onCreateTicket: () => {}, onOpenTicket: () => {} };
    expect(entry(linked, handlers)?.key).toBe("openTicket");
    const project = { ...openAlert, linkedTicketId: "12", linkedTicketKind: "project" };
    expect(isProjectLink(project)).toBe(true);
    expect(entry(project, handlers)).toMatchObject({
      key: "openTicket",
      label: "Ouvrir le projet",
      icon: "lucide:square-pen",
    });
  });
});

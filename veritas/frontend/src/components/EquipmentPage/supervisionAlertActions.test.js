import { describe, expect, it } from "vitest";

import { buildAlertMenuEntries, primaryAction } from "./supervisionAlertActions";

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

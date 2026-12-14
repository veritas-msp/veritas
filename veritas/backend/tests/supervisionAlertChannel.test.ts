import { describe, expect, it } from "vitest";
import { tagAlertChannel } from "../utils/supervision/supervisionAlertReconcile.js";
import { metaForRefresh } from "../utils/supervision/supervisionAlerts.js";

/** Provenance des alertes Checkmk : webhook (notification) ou synchronisation. */
describe("supervision alert channel", () => {
  it("tags the alerts of a webhook-triggered sync", () => {
    const tagged = tagAlertChannel(
      [{ queueItemId: "mk:1:eq:cpu", meta: { serviceKey: "cpu" } }],
      "webhook",
    );
    expect(tagged[0].meta).toEqual({ serviceKey: "cpu", channel: "webhook" });
  });

  it("falls back to sync for any other trigger", () => {
    expect(tagAlertChannel([{ meta: {} }])[0].meta.channel).toBe("sync");
    expect(tagAlertChannel([{ meta: {} }], "manual")[0].meta.channel).toBe("sync");
    expect(tagAlertChannel([{}], "sync")[0].meta.channel).toBe("sync");
  });

  it("keeps the channel the alert was opened through", () => {
    expect(
      metaForRefresh({ channel: "webhook" }, { channel: "sync", pluginOutput: "CRIT" }),
    ).toEqual({ pluginOutput: "CRIT" });
  });

  it("records the channel of an alert that had none yet", () => {
    expect(metaForRefresh({}, { channel: "sync" })).toEqual({ channel: "sync" });
    expect(metaForRefresh(null, null)).toEqual({});
  });
});

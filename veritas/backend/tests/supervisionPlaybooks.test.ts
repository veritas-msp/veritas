import { describe, expect, it } from "vitest";
import {
  parseStorageUsage,
  suggestFollowupsForAlert,
} from "../utils/supervision/supervisionPlaybooks.js";

describe("supervision playbooks", () => {
  it("reads disk usage from common plugin outputs", () => {
    expect(parseStorageUsage("Used: 92.31% - 461.55 GiB of 500.00 GiB")).toMatchObject({
      usedPct: 92.31,
      used: 461.55,
      total: 500,
      unit: "GiB",
    });
    expect(parseStorageUsage("CRIT - 97.4% used (195 of 200 GiB)")).toMatchObject({
      usedPct: 97.4,
      used: 195,
      total: 200,
      free: 5,
    });
    expect(parseStorageUsage("")).toBeNull();
  });

  it("suggests clean-up, a storage quote and watching for a full disk", () => {
    const keys = suggestFollowupsForAlert({
      title: "Critical - Filesystem E:/",
      clientName: "ACME",
      meta: {
        criterionKey: "monitor_critical",
        serviceName: "Filesystem E:/",
        equipmentName: "SRV-FILES",
        pluginOutput: "Used: 92.31% - 461.55 GiB of 500.00 GiB",
      },
    });
    expect(keys.map((s) => s.key)).toEqual(
      expect.arrayContaining([
        "storage_cleanup",
        "storage_quote",
        "storage_watch",
        "client_ticket",
      ]),
    );
    const quote = keys.find((s) => s.key === "storage_quote");
    expect(quote?.kind).toBe("quote");
    expect(quote?.description).toContain("92.31 %");
    expect(quote?.description).toContain("ACME");
  });

  it("suggests a quote for an expired warranty and a root-cause task for recurring alerts", () => {
    const warranty = suggestFollowupsForAlert({
      title: "Garantie expirée",
      meta: { criterionKey: "warranty_expired", equipmentName: "NAS-01" },
    }).map((s) => s.key);
    expect(warranty).toContain("warranty_quote");
    const recurring = suggestFollowupsForAlert({
      title: "Warning - CPU load",
      occurrences: 4,
      meta: { criterionKey: "monitor_warning", serviceName: "CPU load" },
    }).map((s) => s.key);
    expect(recurring).toEqual(expect.arrayContaining(["cpu_watch", "root_cause"]));
    expect(recurring).not.toContain("storage_quote");
  });
});

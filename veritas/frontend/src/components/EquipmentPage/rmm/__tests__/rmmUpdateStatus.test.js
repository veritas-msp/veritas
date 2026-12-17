import { describe, expect, it } from "vitest";
import { getUpdatesDetail, getWindowsUpdateStatus } from "../rmmMonitoringUtils";
import {
  getRmmUpdateScanInfo,
  getTrustedPendingCount,
  getUpdateErrorKey,
  getUpdateKind,
} from "../rmmUpdateStatus";

const NOW = new Date("2026-12-17T12:00:00Z").getTime();
const hoursAgo = (h) => new Date(NOW - h * 3_600_000).toISOString();

describe("statut Windows Update d'un poste RMM", () => {
  it("à jour seulement si le dernier scan réussi a moins de 72 h", () => {
    const fresh = getWindowsUpdateStatus({ updates: { pendingCount: 0, lastScanAt: hoursAgo(5) } }, NOW);
    expect(fresh).toMatchObject({ pendingCount: 0, tone: "good", hasPendingScan: true });

    const old = getWindowsUpdateStatus({ updates: { pendingCount: 0, lastScanAt: hoursAgo(24 * 9) } }, NOW);
    expect(old).toMatchObject({ pendingCount: null, lastKnownPendingCount: 0, stale: true, hasPendingScan: false });
  });

  it("un agent 1.3 qui n'a jamais réussi de scan n'est pas « à jour »", () => {
    const status = getWindowsUpdateStatus(
      { updates: { scanSource: "wua", pendingCount: 0, scanError: "boom", scanErrorCode: "0x8024402c" } },
      NOW,
    );
    expect(status.pendingCount).toBeNull();
    expect(status.scan).toMatchObject({ scheduled: true, known: false, errorCode: "0X8024402C" });
  });

  it("ancien agent : la date du dernier inventaire complet tient lieu de date de scan", () => {
    const inventory = {
      lastFullInventoryAt: hoursAgo(24 * 120),
      updates: { pendingCount: 0, pending: false },
    };
    expect(getWindowsUpdateStatus(inventory, NOW)).toMatchObject({ pendingCount: null, stale: true });
    expect(getTrustedPendingCount(inventory.updates, NOW, hoursAgo(2))).toBe(0);
    // Un agent 1.3 donne sa propre date : celle de l'inventaire ne compte pas.
    expect(getRmmUpdateScanInfo({ scanSource: "wua" }, NOW, hoursAgo(2)).known).toBe(false);
  });

  it("garde le nombre d'un ancien relevé sans date de scan", () => {
    expect(getWindowsUpdateStatus({ updates: { pendingCount: 3 } }, NOW).pendingCount).toBe(3);
    expect(getTrustedPendingCount({ pendingCount: 3 }, NOW)).toBe(3);
  });

  it("le nombre fiable vient du scan, pas du booléen « pending »", () => {
    expect(getTrustedPendingCount({ pending: true, pendingCount: 4, lastScanAt: hoursAgo(1) }, NOW)).toBe(4);
    expect(getTrustedPendingCount({ pending: true, pendingCount: 4, lastScanAt: hoursAgo(100) }, NOW)).toBeNull();
  });

  it("compte la sécurité d'après l'agent, sinon d'après la liste", () => {
    const fromAgent = getUpdatesDetail({
      updates: { securityPendingCount: 2, pendingItems: [{ title: "x" }], lastScanAt: new Date().toISOString() },
    });
    expect(fromAgent.securityPendingCount).toBe(2);
    const legacy = getUpdatesDetail({
      updates: {
        pendingItems: [
          { title: "Mise à jour de sécurité pour Windows (KB1)", category: "Mises à jour de sécurité" },
          { title: "Outil de suppression de logiciels malveillants" },
        ],
      },
    });
    expect(legacy.securityPendingCount).toBe(1);
  });

  it("classe les mises à jour et explique les codes d'erreur courants", () => {
    expect(getUpdateKind({ classification: "security" })).toBe("security");
    expect(getUpdateKind({ classification: "definition", security: false })).toBe("definition");
    expect(getUpdateKind({ classification: "update", security: true })).toBe("security");
    expect(getUpdateErrorKey("0x80070422")).toBe("serviceDisabled");
    expect(getUpdateErrorKey("0x12345678")).toBeNull();
    expect(getRmmUpdateScanInfo({ scanInProgress: true }, NOW).inProgress).toBe(true);
  });
});

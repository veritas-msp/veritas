import { describe, expect, it } from "vitest";
import {
  canRequestAgentUpdate,
  getAgentUpdateState,
  summarizeUpdateStates,
} from "../rmm/rmmAgentUpdateState";

const NOW = Date.parse("2026-12-01T10:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60000).toISOString();
const agent = (extra: Record<string, unknown> = {}) => ({
  id: "a1",
  agent_version: "1.0.12",
  latest_agent_version: "1.0.16",
  online: true,
  last_seen_at: ago(1),
  ...extra,
});

describe("getAgentUpdateState", () => {
  it("signale un agent en retard", () => {
    expect(getAgentUpdateState(agent(), NOW)).toMatchObject({
      state: "outdated",
      step: 0,
      from: "1.0.12",
      target: "1.0.16",
    });
  });

  it("met une demande en file tant que l'agent ne l'a pas reçue", () => {
    const info = getAgentUpdateState(
      agent({ update_requested_at: ago(2), last_seen_at: ago(3), online: false }),
      NOW,
    );
    expect(info).toMatchObject({ state: "queued", step: 1, waitingOffline: true });
  });

  it("passe en installation quand le serveur a remis l'ordre", () => {
    const info = getAgentUpdateState(
      agent({ update_requested_at: ago(5), update_delivered_at: ago(4) }),
      NOW,
    );
    expect(info).toMatchObject({ state: "installing", step: 2, stalled: false });
  });

  it("déduit la remise d'un heartbeat postérieur (ancien serveur)", () => {
    const info = getAgentUpdateState(
      agent({ update_requested_at: ago(5), last_seen_at: ago(1) }),
      NOW,
    );
    expect(info.state).toBe("installing");
  });

  it("expose l'étape remontée par l'agent (téléchargement 40 %)", () => {
    const info = getAgentUpdateState(
      agent({
        update_requested_at: ago(5),
        update_delivered_at: ago(4),
        update_progress: { stage: "downloading", percent: 40, at: ago(1) },
      }),
      NOW,
    );
    expect(info).toMatchObject({
      state: "installing",
      stage: "downloading",
      percent: 40,
      stageAt: ago(1),
    });
  });

  it("ignore une étape restée d'une tentative précédente", () => {
    const info = getAgentUpdateState(
      agent({
        update_requested_at: ago(5),
        update_progress: { stage: "installing", percent: null, at: ago(60) },
        last_seen_at: ago(6),
      }),
      NOW,
    );
    expect(info).toMatchObject({ state: "queued", step: 1 });
  });

  it("une étape récente évite le statut « sans retour »", () => {
    const info = getAgentUpdateState(
      agent({
        update_requested_at: ago(90),
        update_delivered_at: ago(80),
        update_progress: { stage: "restarting", at: ago(2) },
      }),
      NOW,
    );
    expect(info).toMatchObject({ state: "installing", stage: "restarting", stalled: false });
  });

  it("suit une mise à jour automatique (sans demande console)", () => {
    const info = getAgentUpdateState(
      agent({ update_progress: { stage: "installing", at: ago(1) } }),
      NOW,
    );
    expect(info).toMatchObject({ state: "installing", stage: "installing", requestedAt: null });
  });

  it("signale une installation sans retour", () => {
    const info = getAgentUpdateState(
      agent({ update_requested_at: ago(90), update_delivered_at: ago(80) }),
      NOW,
    );
    expect(info).toMatchObject({ state: "installing", stalled: true });
  });

  it("garde l'échec tant que l'agent est en retard", () => {
    const failed = {
      state: "failed",
      targetVersion: "1.0.16",
      error: "SHA-256 mismatch",
      receivedAt: ago(20),
    };
    expect(getAgentUpdateState(agent({ update_status: failed }), NOW)).toMatchObject({
      state: "failed",
      step: 3,
      error: "SHA-256 mismatch",
    });
    // Updated some other way since: no longer a failure.
    expect(
      getAgentUpdateState(agent({ agent_version: "1.0.16", update_status: failed }), NOW).state,
    ).toBe("upToDate");
  });

  it("met en avant une mise à jour réussie récente, puis revient à « à jour »", () => {
    const succeeded = (minutes: number) => ({
      state: "succeeded",
      fromVersion: "1.0.12",
      targetVersion: "1.0.16",
      receivedAt: ago(minutes),
    });
    expect(
      getAgentUpdateState(agent({ agent_version: "1.0.16", update_status: succeeded(15) }), NOW),
    ).toMatchObject({ state: "updated", from: "1.0.12", target: "1.0.16" });
    expect(
      getAgentUpdateState(
        agent({ agent_version: "1.0.16", update_status: succeeded(60 * 30) }),
        NOW,
      ).state,
    ).toBe("upToDate");
  });

  it("n'invente pas de cible sans paquet publié", () => {
    expect(getAgentUpdateState(agent({ latest_agent_version: null }), NOW).state).toBe("unknown");
  });
});

describe("summarizeUpdateStates / canRequestAgentUpdate", () => {
  it("compte chaque état et n'autorise pas de double demande", () => {
    const list = [
      agent(),
      agent({ id: "a2", update_requested_at: ago(1), last_seen_at: ago(2) }),
      agent({ id: "a3", agent_version: "1.0.16" }),
    ];
    expect(summarizeUpdateStates(list, NOW)).toMatchObject({
      outdated: 1,
      queued: 1,
      upToDate: 1,
    });
    expect(list.map(canRequestAgentUpdate)).toEqual([true, false, false]);
  });
});

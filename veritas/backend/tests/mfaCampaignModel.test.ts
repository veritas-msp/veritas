import { describe, expect, it } from "vitest";
import {
  buildInsights,
  compareUsers,
  evaluateObjectives,
  levelFromMethods,
  levelTransitions,
  mergeConfig,
  normalizeConfig,
  normalizeDurationHours,
  normalizeExternalCommunication,
  normalizeMethods,
  scopeReason,
  summarizeLegacySnapshot,
  summarizePosture,
  summarizeSnapshotRow,
  summarizeUsers,
} from "../services/integrations/mfaCampaignModel.js";

type TestUser = Record<string, unknown>;

function user(id: string, overrides: TestUser = {}): TestUser {
  return {
    id,
    upn: `${id}@contoso.test`,
    name: id,
    type: "member",
    enabled: true,
    licensed: true,
    admin: false,
    service: false,
    methods: [],
    level: "none",
    lastSignIn: "2026-12-01T10:00:00Z",
    lastSignInKnown: true,
    ...overrides,
  };
}

function snapshot(users: TestUser[], capturedAt = "2026-12-10T08:00:00Z") {
  return { version: 3, capturedAt, users, posture: null };
}

describe("MFA methods", () => {
  it("maps registration report values and Graph types to one key each", () => {
    expect(
      normalizeMethods([
        "microsoftAuthenticatorPush",
        "#microsoft.graph.microsoftAuthenticatorAuthenticationMethod",
        "mobilePhone",
        "passKeyDeviceBound",
        "windowsHelloForBusiness",
        "password",
        "securityQuestion",
      ]),
    ).toEqual(["authenticator", "phone", "fido2", "windowsHello"]);
  });

  it("ranks the strongest method and ignores email and temporary passes", () => {
    expect(levelFromMethods(["phone", "fido2"])).toBe("phishingResistant");
    expect(levelFromMethods(["phone", "authenticator"])).toBe("app");
    expect(levelFromMethods(["email", "temporaryAccessPass"])).toBe("none");
    expect(levelFromMethods([], true)).toBe("other");
  });
});

describe("campaign scope", () => {
  const scope = normalizeConfig({}).scope;

  it("keeps licensed members and admins, leaves out the rest with a reason", () => {
    expect(scopeReason(user("a"), scope)).toBeNull();
    expect(scopeReason(user("b", { enabled: false }), scope)).toBe("disabled");
    expect(scopeReason(user("c", { type: "guest" }), scope)).toBe("guest");
    expect(scopeReason(user("d", { service: true }), scope)).toBe("service");
    expect(scopeReason(user("e", { licensed: false }), scope)).toBe("unlicensed");
    expect(scopeReason(user("f", { licensed: false, admin: true }), scope)).toBeNull();
  });

  it("honours manual exclusions before anything else", () => {
    const config = normalizeConfig({
      scope: { exclusions: { g: { reason: "breakGlass", note: "Compte d'urgence" } } },
    });
    expect(scopeReason(user("g", { admin: true }), config.scope)).toBe("excluded");
  });
});

describe("summary and objectives", () => {
  const data = snapshot([
    user("a", { level: "app", methods: ["authenticator"] }),
    user("b", { level: "phone", methods: ["phone"] }),
    user("c"),
    user("d", { admin: true, level: "phishingResistant", methods: ["fido2"] }),
    user("e", { admin: true }),
    user("f", { type: "guest", level: "app" }),
    user("g", { enabled: false }),
    user("h", { lastSignIn: "2026-01-01T00:00:00Z" }),
  ]);

  it("counts only the population in scope", () => {
    const summary = summarizeUsers(data, {});
    expect(summary).toMatchObject({
      population: 6,
      covered: 3,
      rate: 50,
      admins: 2,
      adminsCovered: 1,
      adminRate: 50,
      phishingResistant: 1,
      stalePending: 1,
      outOfScope: { guest: 1, disabled: 1 },
      methods: { authenticator: 1 },
    });
  });

  it("tells how many accounts are still missing to reach each objective", () => {
    const config = { objectives: { usersRate: 80, adminsRate: 100 } };
    const objectives = evaluateObjectives(summarizeUsers(data, config), config);
    expect(objectives).toMatchObject({
      users: { target: 80, met: false, missing: 2 },
      admins: { met: false, missing: 1 },
      allMet: false,
    });
  });

  it("reads old aggregate-only snapshots", () => {
    const summary = summarizeLegacySnapshot({
      user_count: 40,
      mfa_enabled_count: 30,
      admin_count: 4,
      admin_mfa_percentage: 50,
      snapshot_data: { phishingResistantCount: 2, methods: { authenticator: 25 } },
    });
    expect(summary).toMatchObject({ legacy: true, population: 40, covered: 30, rate: 75 });
    expect(summary.adminsCovered).toBe(2);
    expect(summarizeSnapshotRow({ snapshot_data: data, id: 9 }, {})?.legacy).toBe(false);
  });
});

describe("start / end comparison", () => {
  const start = snapshot([
    user("a"),
    user("b", { level: "phone", methods: ["phone"] }),
    user("c", { level: "app" }),
    user("d"),
    user("gone", { level: "app" }),
  ]);
  const end = snapshot([
    user("a", { level: "app", methods: ["authenticator"] }),
    user("b", { level: "app", methods: ["authenticator", "phone"] }),
    user("c"),
    user("d"),
    user("new", { level: "app" }),
  ]);

  it("labels every account", () => {
    const { rows, totals, hasStart } = compareUsers(start, end, {});
    const outcome = Object.fromEntries(rows.map((row) => [row.id, row.outcome]));
    expect(hasStart).toBe(true);
    expect(outcome).toEqual({
      a: "enrolled",
      b: "upgraded",
      c: "regressed",
      d: "pending",
      new: "enrolled",
      gone: "left",
    });
    expect(totals).toMatchObject({
      enrolled: 2,
      upgraded: 1,
      regressed: 1,
      pending: 1,
      left: 1,
      new: 1,
    });
  });

  it("builds the level transition matrix", () => {
    const matrix = levelTransitions(compareUsers(start, end, {}).rows);
    expect(matrix).toMatchObject({ none: { app: 1 }, phone: { app: 1 }, app: { none: 1 } });
  });

  it("describes the current state when the campaign has not started", () => {
    const { rows, hasStart } = compareUsers(null, end, {});
    expect(hasStart).toBe(false);
    expect(rows.find((row) => row.id === "a")?.outcome).toBe("alreadyCovered");
    expect(rows.find((row) => row.id === "d")?.outcome).toBe("pending");
  });
});

describe("posture and insights", () => {
  const posture = {
    license: { available: true, tier: "P1" },
    securityDefaults: { available: true, enabled: false },
    conditionalAccess: {
      available: true,
      policies: [
        { state: "enabled", requiresMfa: true, allUsers: false, roleCount: 3 },
        { state: "enabledForReportingButNotEnforced", requiresMfa: true, allUsers: true },
      ],
    },
    methodsPolicy: {
      available: true,
      methods: [{ id: "sms", state: "enabled" }],
      registrationCampaign: { state: "disabled" },
    },
    signIns: { available: true, legacyUsers: [{ upn: "x" }], mfaRate: 40 },
  };

  it("summarises how MFA is enforced on the tenant", () => {
    const summary = summarizePosture(posture);
    expect(summary).toMatchObject({
      securityDefaults: false,
      enforcement: "partial",
      caReportOnly: 1,
      legacyAuthBlocked: false,
      smsEnabled: true,
      legacySignIns: 1,
    });
  });

  it("raises the right points of attention, most severe first", () => {
    const data = snapshot([user("a", { admin: true }), user("b", { level: "phone" })]);
    const summary = summarizeUsers(data, {});
    const insights = buildInsights({
      summary,
      posture,
      config: {},
      objectives: evaluateObjectives(summary, {}),
      comparison: null,
    });
    const ids = insights.map((item) => item.id);
    expect(ids[0]).toBe("adminsWithoutMfa");
    expect(ids).toEqual(
      expect.arrayContaining([
        "partialEnforcement",
        "caReportOnly",
        "legacyAuthOpen",
        "legacySignIns",
        "registrationCampaignOff",
        "smsStillEnabled",
        "phoneHeavy",
        "noBreakGlass",
      ]),
    );
  });
});

describe("configuration", () => {
  it("fills defaults and merges partial updates", () => {
    const config = mergeConfig(
      { objectives: { usersRate: 90 } },
      { enforcement: { mode: "conditionalAccess" }, objectives: { adminsRate: 150 } },
    );
    expect(config.objectives).toEqual({
      usersRate: 90,
      adminsRate: 100,
      phishingResistantAdmins: false,
    });
    expect(config.enforcement.mode).toBe("conditionalAccess");
    expect(config.scope.excludeServiceAccounts).toBe(true);
    expect(normalizeConfig({}, { legacyObjective: 70 }).objectives.usersRate).toBe(70);
  });

  it("rounds step durations to half hours", () => {
    expect(normalizeDurationHours("1.3")).toBe(1.5);
    expect(normalizeDurationHours(0.2)).toBe(0);
    expect(normalizeDurationHours("")).toBeNull();
    expect(normalizeDurationHours(undefined)).toBeUndefined();
  });
});

describe("normalizeExternalCommunication", () => {
  const now = new Date("2026-12-17T10:00:00Z");

  it("keeps a dated communication made outside Veritas", () => {
    const { payload, error } = normalizeExternalCommunication(
      {
        occurredAt: "2026-09-02",
        channel: "teams",
        recipientsText: "  Direction  ",
        subject: "  Lancement MFA ",
        body: "Bonjour,\nvoici le calendrier.",
        sent: 999,
      },
      now,
    );
    expect(error).toBeUndefined();
    expect(payload).toEqual({
      external: true,
      occurredAt: "2026-09-02",
      channel: "teams",
      recipientsText: "Direction",
      subject: "Lancement MFA",
      body: "Bonjour,\nvoici le calendrier.",
    });
  });

  it("requires a real date that is not in the future", () => {
    const base = { subject: "Annonce" };
    expect(normalizeExternalCommunication(base, now).error).toBe("date_required");
    expect(normalizeExternalCommunication({ ...base, occurredAt: "2026-02-30" }, now).error).toBe(
      "date_required",
    );
    expect(normalizeExternalCommunication({ ...base, occurredAt: "02/09/2026" }, now).error).toBe(
      "date_required",
    );
    expect(normalizeExternalCommunication({ ...base, occurredAt: "2026-12-20" }, now).error).toBe(
      "date_in_future",
    );
    // Le lendemain passe : l'intervenant peut être en avance sur le fuseau du serveur.
    expect(normalizeExternalCommunication({ ...base, occurredAt: "2026-12-18" }, now).error).toBe(
      undefined,
    );
  });

  it("requires a subject and falls back to the other channel", () => {
    expect(
      normalizeExternalCommunication({ occurredAt: "2026-12-01", subject: " " }, now).error,
    ).toBe("subject_required");
    const { payload } = normalizeExternalCommunication(
      { occurredAt: "2026-12-01", subject: "Affiche", channel: "pigeon" },
      now,
    );
    expect(payload?.channel).toBe("other");
    expect(payload?.body).toBe("");
  });
});

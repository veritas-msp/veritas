import { describe, expect, it } from "vitest";
import {
  buildAdminRows,
  buildCollabSummary,
  buildInsights,
  buildLicenseRows,
  buildMailSummary,
  buildRecommendationRows,
  buildSignInBuckets,
  buildUserRows,
  formatBytes,
  methodFamily,
  normalizeSnapshot,
  pickCredential,
  pickSnapshotRecord,
  resolveMfaCoverage,
  resolvePrimaryDomain,
  resolveSecureScore,
  summarizeLicenses,
  summarizeUsers,
} from "../tenantDetailModel";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const daysAgo = (days) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

const users = [
  {
    id: "u1",
    name: "Alice Admin",
    userPrincipalName: "alice@contoso.fr",
    licenses: "SPB",
    accountEnabled: true,
    lastLoginDate: daysAgo(1),
    createdDate: daysAgo(400),
  },
  {
    id: "u2",
    name: "Bob Sans MFA",
    userPrincipalName: "bob@contoso.fr",
    licenses: "SPB, POWER_BI_STANDARD",
    accountEnabled: true,
    lastLoginDate: daysAgo(120),
    createdDate: daysAgo(400),
  },
  {
    id: "u3",
    name: "Carla Partie",
    userPrincipalName: "carla@contoso.fr",
    licenses: "SPB",
    accountEnabled: false,
    lastLoginDate: daysAgo(200),
  },
  {
    id: "u4",
    name: "Invité",
    userPrincipalName: "guest_fabrikam.com#EXT#@contoso.onmicrosoft.com",
    licenses: "",
    accountEnabled: true,
  },
  {
    id: "u5",
    name: "Scanner",
    userPrincipalName: "scanner@contoso.fr",
    licenses: "",
    accountEnabled: true,
    isServiceAccount: true,
  },
  {
    id: "u6",
    name: "Dan SMS",
    userPrincipalName: "dan@contoso.fr",
    licenses: "SPB",
    accountEnabled: true,
    lastLoginDate: daysAgo(10),
  },
];

const mfaDetails = [
  {
    id: "u1",
    userPrincipalName: "alice@contoso.fr",
    has_mfa: false,
    mfa_methods: ["passwordauthenticationmethod"],
    is_admin: true,
    admin_role: "Global Administrator",
  },
  { userPrincipalName: "bob@contoso.fr", has_mfa: false, mfa_methods: [] },
  {
    userPrincipalName: "dan@contoso.fr",
    has_mfa: true,
    mfa_methods: ["phoneauthenticationmethod"],
  },
];

const licences = [
  { nom: "SPB", total: 3, utilisees: 4, disponibles: -1, skuId: "sku-spb", servicePlans: [] },
  { nom: "POWER_BI_STANDARD", total: 1000000, utilisees: 1, disponibles: 999999 },
  {
    nom: "EXCHANGESTANDARD",
    total: 5,
    utilisees: 2,
    disponibles: 3,
    servicePlans: [{ servicePlanName: "EXCHANGE_S_STANDARD", provisioningStatus: "Success" }],
  },
];

describe("snapshot resolution", () => {
  it("normalizes modern and legacy keys", () => {
    const snap = normalizeSnapshot({
      item_key: "t1",
      updated_at: "2026-12-01",
      data: { licenses: [{ nom: "SPB" }], exchange: { mailboxes: {} }, securityData: null },
    });
    expect(snap.tenantId).toBe("t1");
    expect(snap.licences).toHaveLength(1);
    expect(snap.exchange).toEqual({ mailboxes: {} });
    expect(snap.security).toBeNull();
    expect(normalizeSnapshot({ data: null })).toBeNull();
  });

  it("only accepts the requested tenant or an untagged legacy record", () => {
    const records = [
      { item_key: "other", data: { tenantId: "other" } },
      { item_key: "t1", data: { tenantId: "t1" } },
    ];
    expect(pickSnapshotRecord(records, "t1").item_key).toBe("t1");
    expect(pickSnapshotRecord(records, "missing")).toBeNull();
    expect(pickSnapshotRecord([{ item_key: null, data: {} }], "t1")).not.toBeNull();
    expect(pickSnapshotRecord(records, null).item_key).toBe("other");
  });

  it("never falls back to another tenant's credential", () => {
    const list = [
      { id: 1, tenantId: "a" },
      { id: 2, tenantId: "b" },
    ];
    expect(pickCredential(list, { azureCredentialId: 2 }).tenantId).toBe("b");
    expect(pickCredential(list, { azureCredentialId: 9, tenantId: "a" }).id).toBe(1);
    expect(pickCredential(list, { azureCredentialId: 9 })).toBeNull();
    expect(pickCredential(list, { tenantId: "z" })).toBeNull();
    expect(pickCredential(list, {}).id).toBe(1);
  });

  it("derives the primary domain from member accounts", () => {
    expect(resolvePrimaryDomain(users)).toEqual({ primary: "contoso.fr", domains: 1 });
    expect(resolvePrimaryDomain([{ userPrincipalName: "x@t.onmicrosoft.com" }]).primary).toBe(
      "t.onmicrosoft.com",
    );
  });
});

describe("users", () => {
  const rows = buildUserRows({ users, mfaDetails, now: NOW });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));

  it("maps MFA method families", () => {
    expect(methodFamily("microsoftauthenticatorauthenticationmethod")).toBe("authenticator");
    expect(methodFamily("microsoftAuthenticatorPasswordless")).toBe("authenticator");
    expect(methodFamily("passwordauthenticationmethod")).toBe("password");
    expect(methodFamily("passKeyDeviceBound")).toBe("fido2");
    expect(methodFamily("temporaryaccesspassauthenticationmethod")).toBe("tap");
    expect(methodFamily("softwareOneTimePasscode")).toBe("softwareOath");
    expect(methodFamily("mobilePhone")).toBe("phone");
  });

  it("flags admins without MFA, weak MFA, idle and disabled licensed accounts", () => {
    expect(byId.u1.flags.adminNoMfa).toBe(true);
    expect(byId.u1.isGlobalAdmin).toBe(true);
    expect(byId.u1.status).toBe("danger");
    expect(byId.u1.issues).not.toContain("noMfa");
    expect(byId.u2.flags.noMfa).toBe(true);
    expect(byId.u2.flags.inactive).toBe(true);
    expect(byId.u2.flags.idleLicensed).toBe(true);
    expect(byId.u3.flags.disabledLicensed).toBe(true);
    expect(byId.u3.flags.inactive).toBe(false);
    expect(byId.u4.isGuest).toBe(true);
    expect(byId.u4.flags.noMfa).toBe(false);
    expect(byId.u5.flags.mfaUnknown).toBe(false);
    expect(byId.u6.flags.weakMfa).toBe(true);
    expect(byId.u6.status).toBe("good");
  });

  it("does not judge sign-in activity when no date is known", () => {
    const blind = buildUserRows({
      users: users.map((user) => ({ ...user, lastLoginDate: null })),
      mfaDetails,
      now: NOW,
    });
    expect(blind.some((row) => row.flags.inactive || row.flags.neverSignedIn)).toBe(false);
  });

  it("summarizes coverage on enabled member accounts", () => {
    const summary = summarizeUsers(rows);
    expect(summary.members).toBe(3);
    expect(summary.mfaKnown).toBe(3);
    expect(summary.mfaCovered).toBe(1);
    expect(summary.mfaRate).toBe(33.3);
    expect(summary.adminNoMfa).toBe(1);
    expect(summary.globalAdmins).toBe(1);
    expect(summary.methods).toEqual({ phone: 1 });
    expect(resolveMfaCoverage(summary, null).source).toBe("users");
    expect(
      resolveMfaCoverage(summarizeUsers([]), {
        mfa: { totalUsers: 10, usersWithMFA: 7, mfaRate: 70 },
      }),
    ).toEqual({ rate: 70, covered: 7, total: 10, source: "snapshot" });
    expect(buildSignInBuckets(rows)).toEqual({ week: 1, month: 1, quarter: 0, older: 1, never: 0 });
  });

  it("lists administrators from Graph and falls back to MFA roles", () => {
    const admins = buildAdminRows(
      {
        administrators: [
          {
            id: "u1",
            name: "Alice",
            email: "alice@contoso.fr",
            role: "Global Administrator, Exchange Administrator",
          },
        ],
      },
      rows,
    );
    expect(admins[0].roles).toEqual(["Global Administrator", "Exchange Administrator"]);
    expect(admins[0].mfa.has).toBe(false);
    expect(buildAdminRows(null, rows).map((row) => row.key)).toEqual(["u1"]);
  });
});

describe("licenses", () => {
  const userRows = buildUserRows({ users, mfaDetails, now: NOW });
  const rows = buildLicenseRows(licences, userRows);

  it("separates free SKUs and flags over-allocation and idle holders", () => {
    const spb = rows.find((row) => row.sku === "SPB");
    expect(spb.flags.overAllocated).toBe(true);
    expect(spb.status).toBe("danger");
    expect(spb.disabledHolders).toBe(1);
    expect(spb.idleHolders).toBe(1);
    expect(rows.find((row) => row.sku === "POWER_BI_STANDARD").free).toBe(true);
    expect(rows[rows.length - 1].free).toBe(true);
    const exchange = rows.find((row) => row.sku === "EXCHANGESTANDARD");
    expect(exchange.flags.unused).toBe(true);
    expect(exchange.plans[0].enabled).toBe(true);
  });

  it("summarizes paid seats only", () => {
    const summary = summarizeLicenses(rows);
    expect(summary.total).toBe(8);
    expect(summary.used).toBe(6);
    expect(summary.available).toBe(3);
    expect(summary.overAllocated).toBe(1);
    expect(summary.freeSkus).toBe(1);
    expect(summary.idleSeats).toBe(2);
  });
});

describe("security", () => {
  it("computes the secure score percentage", () => {
    expect(resolveSecureScore({ secureScore: { currentScore: 45, maxScore: 90 } })).toEqual({
      current: 45,
      max: 90,
      pct: 50,
    });
    expect(resolveSecureScore({ secureScore: { currentScore: 1, maxScore: 0 } })).toBeNull();
  });

  it("normalizes recommendations, preferring French text and sorting by priority", () => {
    const rows = buildRecommendationRows(
      [
        { id: "a", title: "Low", maxScore: 2, currentScore: 0, state: "Default" },
        {
          id: "b",
          title: "Enable MFA",
          titleFr: "Activer le MFA",
          maxScore: 10,
          currentScore: 10,
          priorityLevel: 3,
          state: "completed",
        },
        { id: "c", title: "Block legacy auth", maxScore: 8, score: 2, state: "riskAccepted" },
      ],
      "fr",
    );
    expect(rows.map((row) => row.key)).toEqual(["b", "c", "a"]);
    expect(rows[0].title).toBe("Activer le MFA");
    expect(rows[0].state).toBe("done");
    expect(rows[1].state).toBe("accepted");
    expect(rows[1].gap).toBe(6);
    expect(rows[2].state).toBe("todo");
    expect(buildRecommendationRows([{ id: "b", title: "T", titleFr: "TF" }], "en")[0].title).toBe(
      "T",
    );
  });
});

describe("workloads", () => {
  it("builds mail activity and weekday averages", () => {
    const mail = buildMailSummary({
      emailActivity: {
        sent: 30,
        received: 60,
        read: 45,
        dailyActivity: [
          { date: "2026-12-08", sent: 10, received: 20, read: 15 },
          { date: "2026-12-07", sent: 20, received: 40, read: 30 },
        ],
      },
      mailboxes: {
        total: 2,
        quotas: [{ displayName: "A", email: "a@x", storageUsed: 2048, itemCount: 3 }],
      },
      topUsers: [{ name: "A", email: "a@x", sent: 3, received: 4 }],
    });
    expect(mail.from).toBe("2026-12-07");
    expect(mail.to).toBe("2026-12-08");
    expect(mail.readRate).toBe(75);
    expect(mail.weekdays).toHaveLength(7);
    expect(mail.mailboxes[0].bytes).toBe(2048);
    expect(mail.topUsers[0].total).toBe(7);
    expect(buildMailSummary(null)).toBeNull();
  });

  it("flags dormant SharePoint sites and empty teams", () => {
    const collab = buildCollabSummary(
      {
        teams: { teams: { total: 60, teamsList: [{ id: "t", displayName: "T", memberCount: 0 }] } },
        sharepoint: {
          sites: [
            { id: "s1", name: "Old", lastActivityDate: daysAgo(400) },
            { id: "s2", name: "New", lastActivityDate: daysAgo(3) },
          ],
        },
      },
      NOW,
    );
    expect(collab.teams.listTruncated).toBe(true);
    expect(collab.teams.list[0].empty).toBe(true);
    expect(collab.sharepoint.dormant).toBe(1);
    expect(collab.hasOneDrive).toBe(false);
  });

  it("formats byte sizes", () => {
    expect(formatBytes(0)).toBe("0 o");
    expect(formatBytes(1536, "en")).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 ** 3)).toBe("5 Go");
  });
});

describe("insights", () => {
  it("orders findings by severity with deep-link targets", () => {
    const rows = buildUserRows({ users, mfaDetails, now: NOW });
    const insights = buildInsights({
      users: summarizeUsers(rows),
      mfa: { rate: 33.3 },
      licenses: summarizeLicenses(buildLicenseRows(licences, rows)),
      secureScore: { pct: 40 },
      secret: { daysLeft: 5 },
      snapshotAge: 9,
      collab: null,
    });
    const ids = insights.map((insight) => insight.id);
    expect(ids.slice(0, 5)).toEqual([
      "adminNoMfa",
      "secretExpiring",
      "overAllocated",
      "noMfa",
      "secureScoreLow",
    ]);
    expect(ids).toContain("staleSnapshot");
    expect(ids).toContain("singleGlobalAdmin");
    expect(insights.find((insight) => insight.id === "noMfa").target).toEqual(["users", "noMfa"]);
    expect(insights.find((insight) => insight.id === "secretExpiring").target).toBeNull();
  });
});

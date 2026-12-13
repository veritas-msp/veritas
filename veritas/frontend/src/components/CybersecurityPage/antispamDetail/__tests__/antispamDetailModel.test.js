import { describe, expect, it } from "vitest";
import {
  buildDistributions,
  buildDomainRows,
  buildEmailRows,
  buildInsights,
  buildSenderRows,
  buildSpoolRows,
  buildUserRows,
  dropRepeatedEvents,
  licenseChangeDetail,
  mapMx,
  mapSenderStatus,
  mapSpoolStatus,
  mapUserRole,
  parseLooseDate,
  resolveCustomer,
  resolveLicenses,
  summarize,
} from "../antispamDetailModel";

const NOW = new Date("2026-12-13T12:00:00Z").getTime();
const inDays = (days) => new Date(NOW + days * 86400000).toISOString();

const dashboard = {
  sections: {
    customer: {
      status: "ok",
      data: { id: "42", name: "ACME", domain: "acme.fr", status: "Active", expiration: inDays(20) },
    },
    users: {
      status: "ok",
      total: 4,
      items: [
        {
          id: "u1",
          email: "a@acme.fr",
          name: "Alice",
          status: "Protected",
          protected: true,
          role: "Admin",
        },
        {
          id: "u2",
          email: "b@acme.fr",
          firstName: "Bob",
          lastName: "Martin",
          status: "Unprotected",
          role: "User",
        },
        { id: "u3", email: "c@acme.fr", status: "Disabled", protected: true, role: "Manager" },
        {
          id: "u4",
          email: "d@acme.fr",
          status: "Protected",
          protected: true,
          role: "User",
          lastLogin: inDays(-2),
        },
      ],
    },
    emails: {
      status: "ok",
      items: [
        { id: "e1", email: "alias@acme.fr", type: "alias", userId: "U1" },
        { id: "e2", email: "a@acme.fr", primary: true, userId: "u1" },
      ],
    },
    domains: {
      status: "ok",
      items: [
        {
          id: "d1",
          name: "acme.fr",
          status: "Validated",
          mx: "OK",
          expiration: inDays(200),
          autoRenew: "Yes",
        },
        {
          id: "d2",
          name: "acme.com",
          status: "Validated",
          mx: "Invalid",
          expiration: "15/12/2026",
          autoRenew: "No",
        },
        {
          id: "d3",
          name: "old.fr",
          status: "Validated",
          mx: "OK",
          expiration: Math.floor((NOW - 5 * 86400000) / 1000),
        },
      ],
    },
    spools: {
      status: "ok",
      total: 10,
      items: [
        { id: "s1", subject: "Hello", status: "Processed", category: "Legit" },
        {
          id: "s2",
          subject: "Win",
          status: "Quarantined",
          category: "Phishing",
          threat: "Phishing",
        },
        { id: "s3", subject: "Wait", status: "Waiting" },
      ],
    },
    senders: {
      status: "ok",
      items: [
        { id: "x1", email: "ok@partner.fr", status: "Authorized", authorized: true },
        { id: "x2", email: "bad@spam.io", status: "Banned", authorized: false },
        { id: "x3", email: "list@foo.fr", status: "whitelist", authorized: null },
      ],
    },
    licenses: {
      status: "ok",
      summary: { total: 4, used: 4 },
      contract: { expiration: inDays(20), status: "Active" },
      items: [{ id: "l1", product: "Protect", total: 4, used: 4, status: "Active" }],
    },
  },
};

describe("literal mapping", () => {
  it("maps backend literals to stable keys", () => {
    expect(mapSpoolStatus("Processed")).toBe("processed");
    expect(mapSpoolStatus("Waiting")).toBe("waiting");
    expect(mapSpoolStatus("Quarantined")).toBe("quarantined");
    expect(mapSenderStatus({ status: "Authorized" })).toBe("authorized");
    expect(mapSenderStatus({ status: "Banned" })).toBe("banned");
    expect(mapSenderStatus({ authorized: false, status: "whatever" })).toBe("banned");
    expect(mapUserRole("Admin")).toBe("admin");
    expect(mapUserRole("Manager")).toBe("manager");
    expect(mapUserRole("User")).toBe("user");
    expect(mapUserRole("Helpdesk")).toBe("other");
    expect(mapMx("OK").state).toBe("ok");
    expect(mapMx("Invalid").state).toBe("invalid");
    expect(mapMx("mx1.example.net").state).toBe("listed");
    expect(mapMx(null).state).toBe("unknown");
  });

  it("parses raw expiration scalars defensively", () => {
    expect(parseLooseDate("15/12/2026")).toMatch(/^2026-12-1[45]/);
    expect(parseLooseDate(1765000000)).toBe(new Date(1765000000 * 1000).toISOString());
    expect(parseLooseDate("not a date")).toBeNull();
    expect(parseLooseDate(null)).toBeNull();
  });
});

describe("rows", () => {
  it("builds user rows with protection, status and aliases", () => {
    const users = buildUserRows(dashboard);
    const byId = Object.fromEntries(users.map((u) => [u.id, u]));
    expect(byId.u1).toMatchObject({ isProtected: true, role: "admin", aliasCount: 2 });
    expect(byId.u2).toMatchObject({ name: "Bob Martin", unprotected: true, protectedState: false });
    expect(byId.u3).toMatchObject({ disabled: true, disabledProtected: true, role: "manager" });
    expect(byId.u4.lastLogin).toBe(inDays(-2));
  });

  it("builds domain rows with MX state and expiry windows", () => {
    const domains = buildDomainRows(dashboard, NOW);
    const byName = Object.fromEntries(domains.map((d) => [d.name, d]));
    expect(byName["acme.fr"]).toMatchObject({
      status: "valid",
      mx: "ok",
      autoRenew: true,
      issue: false,
    });
    expect(byName["acme.com"]).toMatchObject({
      mx: "invalid",
      autoRenew: false,
      expiringSoon: true,
      issue: true,
    });
    expect(byName["old.fr"]).toMatchObject({ expired: true, issue: true });
  });

  it("builds spool, sender and email rows", () => {
    const spools = buildSpoolRows(dashboard);
    expect(spools.map((s) => s.status)).toEqual(["processed", "quarantined", "waiting"]);
    expect(spools[1].categoryKey).toBe("phishing");
    expect(spools[0].categoryKey).toBe("clean");
    expect(buildSenderRows(dashboard).map((s) => s.status)).toEqual([
      "authorized",
      "banned",
      "authorized",
    ]);
    const emails = buildEmailRows(dashboard);
    expect(emails[0]).toMatchObject({ typeKey: "alias", userId: "u1", domain: "acme.fr" });
    expect(emails[1].typeKey).toBe("primary");
  });
});

describe("summary and insights", () => {
  const users = buildUserRows(dashboard);
  const domains = buildDomainRows(dashboard, NOW);
  const spools = buildSpoolRows(dashboard);
  const senders = buildSenderRows(dashboard);
  const summary = summarize({ users, domains, spools, senders, dashboard });
  const licenses = resolveLicenses(null, dashboard, NOW);
  const customer = resolveCustomer(null, dashboard);

  it("summarizes coverage over active users only", () => {
    expect(summary).toMatchObject({
      activeUsers: 3,
      protectedUsers: 2,
      unprotectedUsers: 1,
      disabledUsers: 1,
      disabledProtected: 1,
      domainsMxInvalid: 1,
      domainsExpired: 1,
      quarantined: 1,
      waiting: 1,
      spoolsTotal: 10,
      banned: 1,
    });
    expect(summary.coverage).toBeCloseTo(66.7, 1);
    expect(customer).toMatchObject({ id: "42", status: "active", domain: "acme.fr" });
    expect(licenses).toMatchObject({ total: 4, used: 4, available: 0, contractDays: 20 });
  });

  it("orders insights by severity with tab/filter targets", () => {
    const insights = buildInsights({ summary, licenses, customer }, NOW);
    const ids = insights.map((i) => i.id);
    expect(ids.slice(0, 2)).toEqual(["mxInvalid", "domainsExpired"]);
    expect(ids).toContain("licenseNearFull");
    expect(ids).toContain("contractExpiring");
    const tones = insights.map((i) => i.tone);
    const rank = { danger: 0, warn: 1, info: 2 };
    expect(tones.map((t) => rank[t])).toEqual([...tones.map((t) => rank[t])].sort((a, b) => a - b));
    expect(insights.find((i) => i.id === "unprotected").target).toEqual(["users", "unprotected"]);
    expect(insights.find((i) => i.id === "waiting").target).toEqual(["spools", "waiting"]);
  });

  it("returns no insight for a healthy tenant", () => {
    const healthy = summarize({ users: [], domains: [], spools: [], senders: [], dashboard: null });
    expect(
      buildInsights(
        { summary: healthy, licenses: resolveLicenses(null, null, NOW), customer: {} },
        NOW,
      ),
    ).toEqual([]);
  });

  it("builds distributions keyed for translation", () => {
    const dist = buildDistributions({ users, spools });
    expect(dist.userRole.map((e) => e.key).sort()).toEqual(["admin", "manager", "user"]);
    expect(dist.spoolCategory.map((e) => e.key)).toEqual(["clean", "phishing"]);
  });
});

describe("event log", () => {
  const base = [
    { id: "a", at: "2026-12-01T00:00:00Z", type: "user_added", subjectId: "u1", message: "" },
    {
      id: "b",
      at: "2026-12-02T00:00:00Z",
      type: "license_changed",
      subjectId: "licenses",
      message: "Licences mises à jour : 3 / 4",
    },
  ];

  it("drops events repeated after a page reload", () => {
    const next = [
      { id: "c", at: "2026-12-10T00:00:00Z", type: "user_added", subjectId: "u1", message: "" },
      { id: "d", at: "2026-12-10T00:00:00Z", type: "user_removed", subjectId: "u2", message: "" },
      {
        id: "e",
        at: "2026-12-10T00:00:00Z",
        type: "license_changed",
        subjectId: "licenses",
        message: "Licences mises à jour : 3 / 4",
      },
      ...base,
    ];
    const { eventLog, addedCount } = dropRepeatedEvents(base, next);
    expect(addedCount).toBe(1);
    expect(eventLog.map((e) => e.id)).toEqual(["d", "a", "b"]);
  });

  it("keeps a real licence change and extracts its counts", () => {
    const next = [
      {
        id: "f",
        at: "2026-12-10T00:00:00Z",
        type: "license_changed",
        subjectId: "licenses",
        message: "Licences mises à jour : 4 / 4",
      },
      ...base,
    ];
    expect(dropRepeatedEvents(base, next).addedCount).toBe(1);
    expect(licenseChangeDetail("Licences mises à jour : 4 / 4")).toBe("4 / 4");
  });
});

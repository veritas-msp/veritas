import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "VRT-PRO-AAAA-BBBB-CCCC-DDDD";
const MINUTE = 60_000;

// The license server, answered by each test.
const fetchMock = vi.hoisted(() => vi.fn());
vi.mock("node-fetch", () => ({ default: fetchMock }));

// Any signed lease the server sends is accepted for KEY, with its user count.
const leaseState = vi.hoisted(() => ({ agentCount: 10 }));
vi.mock("../utils/platform/licenseLease.js", () => ({
  clearStoredLicenseLease: vi.fn(),
  extractLeaseTokenFromDocument: vi.fn(),
  getLeaseSecretDiagnostics: () => ({ configured: true }),
  getOrCreateInstanceId: () => "instance-test",
  hydrateLicenseKeyFromStoredLease: () => null,
  isLeaseVerifyConfigured: () => true,
  readLicenseSnapshot: () => null,
  resolveOfflineLease: () => null,
  storeLicenseLease: () => true,
  storeLicenseSnapshot: vi.fn(),
  verifyLicenseLease: () => ({
    licenseKey: KEY,
    status: "active",
    agentCount: leaseState.agentCount,
  }),
}));
vi.mock("../utils/platform/envFile.js", () => ({ persistBootSecrets: vi.fn() }));

// Active internal accounts, for the user limit.
const db = vi.hoisted(() => ({ users: 10 }));
vi.mock("../database/db.js", () => ({
  pool: { query: vi.fn(async () => ({ rows: [{ count: db.users }] })) },
}));

function accepted() {
  return {
    ok: true,
    status: 200,
    json: async () => ({ valid: true, status: "active", signedLease: "signed-lease" }),
  };
}

function answered(status: number, body: Record<string, unknown>) {
  return { ok: false, status, json: async () => body };
}

/** Lets a check started in the background finish. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

let license: typeof import("../utils/platform/proLicense.js");

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-16T09:00:00Z"));
  process.env.VERITAS_EDITION = "pro";
  process.env.VERITAS_LICENSE_KEY = KEY;
  delete process.env.LICENSE_REFRESH_MS;
  delete process.env.LICENSE_CACHE_MS;
  leaseState.agentCount = 10;
  db.users = 10;
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(accepted());
  vi.resetModules();
  license = await import("../utils/platform/proLicense.js");
});

afterEach(() => {
  vi.useRealTimers();
});

function advance(ms: number) {
  vi.setSystemTime(Date.now() + ms);
}

describe("license check pace", () => {
  it("asks the license server once, then serves the cached answer for 15 minutes", async () => {
    await license.ensureFreshLicense();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(license.isLicenseCacheValid()).toBe(true);

    for (let i = 0; i < 14; i += 1) {
      advance(MINUTE);
      await license.ensureFreshLicense();
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Due: the request gets the cached answer at once, the check runs behind it.
    advance(MINUTE);
    let resolveCheck: (value: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (resolveCheck = resolve)));
    const state = await license.ensureFreshLicense();
    expect(state.valid).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // A second request while the check runs does not start another one.
    await license.ensureFreshLicense();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    resolveCheck(accepted());
    await settle();

    advance(MINUTE);
    await license.ensureFreshLicense();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("asks again a minute after the license server did not answer", async () => {
    fetchMock.mockRejectedValueOnce(
      Object.assign(new Error("fetch failed"), { code: "ECONNREFUSED" }),
    );
    await license.ensureFreshLicense();
    expect(license.isLicenseCacheValid()).toBe(false);

    advance(30_000);
    await license.ensureFreshLicense();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    advance(31_000);
    await license.ensureFreshLicense();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(license.isLicenseCacheValid()).toBe(true);

    // Answered again: back to the 15-minute pace.
    advance(2 * MINUTE);
    await license.ensureFreshLicense();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries a server error after a minute, but keeps a refusal for 15 minutes", async () => {
    fetchMock.mockResolvedValueOnce(answered(503, {}));
    await license.ensureFreshLicense();
    advance(MINUTE);
    await license.ensureFreshLicense();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      answered(403, { error: "LICENSE_INACTIVE", message: "License suspended." }),
    );
    await license.refreshProLicenseState();
    expect(license.isLicenseCacheValid()).toBe(false);
    advance(5 * MINUTE);
    await license.ensureFreshLicense();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("checks on every request with LICENSE_REFRESH_MS=0, and still reads LICENSE_CACHE_MS", async () => {
    process.env.LICENSE_REFRESH_MS = "0";
    await license.ensureFreshLicense();
    await license.ensureFreshLicense();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    delete process.env.LICENSE_REFRESH_MS;
    process.env.LICENSE_CACHE_MS = String(5 * MINUTE);
    expect(license.getLicenseRefreshMs()).toBe(5 * MINUTE);
    delete process.env.LICENSE_CACHE_MS;
    expect(license.getLicenseRefreshMs()).toBe(15 * MINUTE);
  });

  it("refreshLicenseIfOlderThan only asks past the given age", async () => {
    await license.ensureFreshLicense();
    advance(20_000);
    await license.refreshLicenseIfOlderThan(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    advance(11_000);
    await license.refreshLicenseIfOlderThan(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("shows the pace on Administration › Licence only", async () => {
    await license.ensureFreshLicense();
    // Added to the detail only for the admin summary, so not in the inferred type.
    const admin = license.getLicenseAdminSummary().license as { refreshMs?: number };
    expect(admin.refreshMs).toBe(15 * MINUTE);
    expect(license.getLicensePublicSummary().license).not.toHaveProperty("refreshMs");
  });
});

describe("user limit after a subscription change", () => {
  it("re-reads the license before refusing a user over the subscribed count", async () => {
    const { assertMspAgentLimit } = await import("../utils/platform/communityLimits.js");
    await license.ensureFreshLicense();
    advance(MINUTE);

    // 10 users on a 10-user license: the license server now says 12.
    leaseState.agentCount = 12;
    await expect(assertMspAgentLimit(1)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(license.getLicensedMspAgentLimit()).toBe(12);

    // Still over after the re-read: refused, without asking again within 30 seconds.
    db.users = 12;
    await expect(assertMspAgentLimit(1)).rejects.toMatchObject({ code: "PRO_AGENT_LIMIT" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

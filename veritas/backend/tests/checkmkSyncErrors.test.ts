import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-only-secret";

const fetchMock = vi.fn();
vi.mock("node-fetch", () => ({ default: (...args: unknown[]) => fetchMock(...args) }));
vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));

const { internalCheckMKGet, fetchFailureError } =
  await import("../routes/integrations/checkmk/equipmentMonitoringSync.js");

const req = { headers: {}, __systemCheckmk: true };

/** Cause recorded for one failed GET, turned into the error the sync logs. */
async function causeOf(response: () => unknown) {
  fetchMock.mockImplementationOnce(response);
  const failure = {};
  const data = await internalCheckMKGet(req, "/host/SRV-01", {}, { failure });
  expect(data).toBeNull();
  return fetchFailureError("host", failure);
}

describe("a CheckMK host that fails to sync says why", () => {
  beforeEach(() => fetchMock.mockReset());

  it("host unknown to CheckMK", async () => {
    const err = await causeOf(async () => ({
      ok: false,
      status: 404,
      text: async () => JSON.stringify({ error: "Host not found", details: "No endpoint" }),
    }));
    expect(err.code).toBe("host_not_found");
  });

  it("CheckMK answering with an error", async () => {
    const err = await causeOf(async () => ({
      ok: false,
      status: 500,
      text: async () => JSON.stringify({ error: "Error retrieving services", details: "401" }),
    }));
    expect(err.code).toBe("checkmk_error");
    expect(err.message).toContain("HTTP 500 - Error retrieving services: 401");
  });

  it("CheckMK too slow", async () => {
    const err = await causeOf(async () => {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    expect(err.code).toBe("checkmk_timeout");
  });

  it("CheckMK unreachable", async () => {
    const err = await causeOf(async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:443");
    });
    expect(err.code).toBe("checkmk_unreachable");
    expect(err.message).toContain("ECONNREFUSED");
  });

  it("a successful answer records no failure", async () => {
    fetchMock.mockImplementationOnce(async () => ({ ok: true, json: async () => ({ id: 1 }) }));
    const failure = {};
    expect(await internalCheckMKGet(req, "/host/SRV-01", {}, { failure })).toEqual({ id: 1 });
    expect(failure).toEqual({});
  });
});

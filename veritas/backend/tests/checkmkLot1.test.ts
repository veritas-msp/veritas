import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));

const { buildAnyOfQuery, chunkHostNames, fetchBulkLiveStatus, mergeHostStatus } =
  await import("../routes/integrations/checkmk/bulkLiveStatus.js");
const { suggestCheckmkMappings, rankHostsForEquipment, normalizeIp } =
  await import("../utils/integrations/checkmkMappingSuggestions.js");
const { verifyWebhookSecret, webhookHostName } =
  await import("../routes/integrations/checkmk/webhook.js");

const { computeMonitoringSummary, listLiveFailingServices, isServiceInDowntime } =
  await import("../routes/integrations/checkmk/equipmentMonitoringSync.js");
const { normalizeCheckmkServiceItems } = await import("../routes/integrations/checkmk/utils.js");

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) };
}

function serviceRow(host: string, description: string, state: number | null) {
  return {
    id: `${host}:${description}`,
    extensions: { host_name: host, description, state, state_type: 1, plugin_output: "OK" },
  };
}

describe("bulk live status", () => {
  it("builds one OR filter for several hosts", () => {
    expect(buildAnyOfQuery("name", ["a"])).toEqual({ op: "=", left: "name", right: "a" });
    expect(buildAnyOfQuery("name", ["a", "b"]).op).toBe("or");
  });

  it("splits long host lists so URLs stay short", () => {
    const names = Array.from({ length: 300 }, (_, i) => `srv-${i}.client.example`);
    const chunks = chunkHostNames(names);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.flat()).toEqual(names);
  });

  it("reads every host in two requests and flags incomplete ones", async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      if (url.includes("/host/collections/all")) {
        return jsonResponse({
          value: [
            { id: "SRV-A", extensions: { name: "SRV-A", state: 0 } },
            { id: "srv-b", extensions: { name: "srv-b", state: 1 } },
          ],
        });
      }
      return jsonResponse({
        value: [
          serviceRow("SRV-A", "CPU", 0),
          serviceRow("SRV-A", "Disk", 2),
          serviceRow("srv-b", "CPU", null),
        ],
      });
    };
    const out = await fetchBulkLiveStatus({
      apiUrl: "https://mk/api/1.0",
      authHeader: "Bearer x",
      hostNames: ["srv-a", "srv-b", "srv-gone"],
      fetchImpl: fetchImpl as never,
    });
    expect(calls).toHaveLength(2);
    expect(out.services.get("srv-a")?.map((s: { state: number }) => s.state)).toEqual([0, 2]);
    // srv-b has a service without state, srv-gone is unknown to Checkmk: both go per host.
    expect([...out.missing].sort()).toEqual(["srv-b", "srv-gone"]);
  });

  it("falls back for the whole chunk when Checkmk refuses the query", async () => {
    const out = await fetchBulkLiveStatus({
      apiUrl: "https://mk/api/1.0",
      authHeader: "Bearer x",
      hostNames: ["a", "b"],
      fetchImpl: (async () => jsonResponse({ title: "Bad" }, false, 400)) as never,
    });
    expect([...out.missing].sort()).toEqual(["a", "b"]);
  });

  it("refreshes live fields and keeps configuration from the last full read", () => {
    const previous = { hostName: "a", os: "Windows", state: "UP", tags: { site: "x" } };
    const merged = mergeHostStatus(
      previous,
      { state: 1, plugin_output: "down", scheduled_downtime_depth: 1 },
      "a",
    );
    expect(merged).toMatchObject({
      os: "Windows",
      state: "DOWN",
      pluginOutput: "down",
      inDowntime: true,
    });
    expect(mergeHostStatus(null, { state: 0 }, "a")).toBeNull();
  });
});

describe("Checkmk downtimes", () => {
  const svc = (description: string, state: number, downtime = 0) =>
    normalizeCheckmkServiceItems([
      {
        id: `srv:${description}`,
        extensions: {
          host_name: "srv",
          description,
          state,
          scheduled_downtime_depth: downtime,
          acknowledged: 0,
        },
      },
    ])[0];
  const data = (services: unknown[]) => ({ services: { services } });
  const upHost = { name: "srv", state: "UP", serviceStats: { crit: 1, worstState: 2 } };

  it("reads the downtime flag from normalized and raw rows", () => {
    expect(svc("Disk", 2, 1).inDowntime).toBe(true);
    expect(svc("Disk", 2, 0).inDowntime).toBe(false);
    expect(isServiceInDowntime({ raw: { extensions: { scheduled_downtime_depth: 2 } } })).toBe(
      true,
    );
  });

  it("leaves services in downtime out of the alerts", () => {
    const live = listLiveFailingServices(data([svc("Disk", 2, 1), svc("CPU", 1)]), upHost);
    expect(live.services.map((s: { serviceName: string }) => s.serviceName)).toEqual(["CPU"]);
  });

  it("raises nothing for a host in downtime, even DOWN", () => {
    const host = { name: "srv", state: "DOWN", inDowntime: true };
    const live = listLiveFailingServices(data([svc("Disk", 2)]), host);
    expect(live).toMatchObject({ services: [], hostIsDown: false, hostInDowntime: true });
    const summary = computeMonitoringSummary(data([svc("Disk", 2)]), null, host, {
      liveOnly: true,
      ignoreDowntime: true,
    });
    expect(summary).toMatchObject({ status: "ok", inDowntime: true });
  });

  it("does not fall back on host counters that include downtime services", () => {
    const summary = computeMonitoringSummary(data([svc("Disk", 2, 1)]), null, upHost, {
      liveOnly: true,
      ignoreDowntime: true,
    });
    expect(summary.status).toBe("ok");
    // Display paths still show the real Checkmk state.
    expect(
      computeMonitoringSummary(data([svc("Disk", 2, 1)]), null, upHost, { liveOnly: true }).status,
    ).toBe("critical");
  });
});

describe("mapping suggestions", () => {
  const equipment = [
    {
      equipmentId: "1",
      clientId: 1,
      clientName: "Acme SAS",
      family: "servers",
      name: "SRV-AD01",
      ip: "192.168.1.10",
    },
    {
      equipmentId: "2",
      clientId: 2,
      clientName: "Globex",
      family: "servers",
      name: "Backup",
      ip: "192.168.1.10",
    },
    {
      equipmentId: "3",
      clientId: 2,
      clientName: "Globex",
      family: "firewall",
      name: "FW",
      ip: "10.0.0.1",
      hostName: "globex-fw",
    },
  ];

  it("pairs on name, IP and client folder", () => {
    const out = suggestCheckmkMappings({
      hosts: [{ hostName: "srv-ad01.local", ip: "192.168.001.010", folder: "/clients/acme" }],
      equipment,
    });
    expect(out.suggestions).toHaveLength(1);
    expect(out.suggestions[0]).toMatchObject({ equipmentId: "1", confidence: "high" });
    expect(out.suggestions[0]?.reasons).toEqual(["ip", "name", "client"]);
  });

  it("does not trust a private IP alone across clients", () => {
    const out = suggestCheckmkMappings({
      hosts: [{ hostName: "nas", ip: "192.168.1.10" }],
      equipment,
    });
    expect(out.suggestions).toHaveLength(0);
  });

  it("trusts the IP inside one client", () => {
    const out = suggestCheckmkMappings({
      hosts: [{ hostName: "nas", ip: "192.168.1.10" }],
      equipment,
      clientId: 2,
    });
    expect(out.suggestions.map((s) => s.equipmentId)).toEqual(["2"]);
  });

  it("leaves already mapped hosts out", () => {
    const out = suggestCheckmkMappings({ hosts: [{ hostName: "GLOBEX-FW" }], equipment });
    expect(out.stats.mappedHosts).toBe(1);
    expect(out.unmappedHosts).toHaveLength(0);
  });

  it("ranks hosts for one equipment with the same rules as the assistant", () => {
    const out = rankHostsForEquipment({
      hosts: [
        { hostName: "srv-ad01", folder: "/acme" },
        { hostName: "srv-ad01-old" },
        { hostName: "globex-fw" },
        { hostName: "nas", ip: "192.168.1.10" },
      ],
      equipment,
      target: { family: "servers", equipmentId: "1" },
    });
    expect(out.candidates.map((c) => c.hostName)).toEqual(["srv-ad01"]);
    expect(out.candidates[0]).toMatchObject({ confidence: "high", reasons: ["name", "client"] });
    // A host already used elsewhere is flagged, never suggested.
    expect(out.mappedHosts["globex-fw"]).toMatchObject({ equipmentId: "3", clientName: "Globex" });
  });

  it("normalises IPv4 zero padding", () => {
    expect(normalizeIp("010.000.000.001")).toBe("10.0.0.1");
  });
});

describe("webhook", () => {
  it("accepts the secret as header or bearer token, nothing else", () => {
    expect(
      verifyWebhookSecret({ headers: { "x-veritas-webhook-secret": "s3cret" } }, "s3cret"),
    ).toBe(true);
    expect(verifyWebhookSecret({ headers: { authorization: "Bearer s3cret" } }, "s3cret")).toBe(
      true,
    );
    expect(verifyWebhookSecret({ headers: { authorization: "Bearer nope" } }, "s3cret")).toBe(
      false,
    );
    expect(verifyWebhookSecret({ headers: {} }, "s3cret")).toBe(false);
    expect(verifyWebhookSecret({ headers: { authorization: "x" } }, null)).toBe(false);
  });

  it("reads the host name from Checkmk notification variables", () => {
    expect(webhookHostName({ NOTIFY_HOSTNAME: " srv-01 " })).toBe("srv-01");
    expect(webhookHostName({ host_name: "a" })).toBe("a");
    expect(webhookHostName({})).toBeNull();
  });
});

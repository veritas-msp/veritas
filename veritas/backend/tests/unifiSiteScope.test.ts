import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lecture des appareils UniFi d'un site lié : une entreprise ne doit jamais recevoir les
 * appareils d'une autre console du tenant (cas réel : « Dream Machine Pro sav » hors
 * ligne, rangé sur une autre console, remonté chez toutes les entreprises liées).
 */

type Route = (url: URL) => { status?: number; body: unknown } | null;
const routes: Route[] = [];
const calls: string[] = [];

vi.mock("node-fetch", () => ({
  default: vi.fn(async (input: string) => {
    const url = new URL(input);
    calls.push(`${url.pathname}${url.search}`);
    for (const route of routes) {
      const hit = route(url);
      if (hit) {
        const status = hit.status ?? 200;
        return {
          ok: status >= 200 && status < 300,
          status,
          json: async () => hit.body,
        };
      }
    }
    return { ok: false, status: 404, json: async () => ({ message: "not found" }) };
  }),
}));

/**
 * Modules JS : leurs paramètres par défaut donnent des types trop étroits (never[], null).
 * Les tests passent par une signature libre.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- module JS non typé
type Loose = any;
const utils = (await import("../routes/integrations/unifi/utils.js")) as unknown as Loose;
const { loadUnifiSiteDevices, createUnifiLookupCache, listUnifiConsoles } =
  (await import("../routes/integrations/unifi/siteDevices.js")) as unknown as Loose;
const { buildUnifiAlerts } =
  (await import("../utils/supervision/integrationAlerts/unifi.js")) as unknown as Loose;

const CLOUDKEY = "host-cloudkey-yvrac";
const MSP = "host-msp-stock";

const DEVICES_BY_HOST = [
  {
    hostId: CLOUDKEY,
    hostName: "CloudKey-Yvrac",
    devices: [
      {
        id: "ck",
        mac: "AA:00:00:00:00:01",
        name: "CloudKey-Yvrac",
        model: "UCK G2 Plus",
        shortname: "UCKP",
        status: "online",
        isConsole: true,
      },
      {
        id: "sw1",
        mac: "AA:00:00:00:00:02",
        name: "Switch mairie",
        model: "USW Lite 16 PoE",
        status: "offline",
      },
    ],
  },
  {
    hostId: MSP,
    hostName: "Stock MSP",
    devices: [
      {
        id: "udm",
        mac: "BB:00:00:00:00:01",
        name: "Dream Machine Pro sav",
        model: "UDM Pro",
        shortname: "UDMPRO",
        status: "offline",
      },
    ],
  },
];

function siteManagerTenant({ sitesPerHost = { [CLOUDKEY]: 1, [MSP]: 1 } } = {}) {
  routes.length = 0;
  routes.push((url) => {
    if (url.pathname !== "/v1/devices") return null;
    // L'API ignore un filtre mal nommé et renvoie tout le tenant.
    const wanted = url.searchParams.getAll("hostIds[]");
    const data = wanted.length
      ? DEVICES_BY_HOST.filter((entry) => wanted.includes(entry.hostId))
      : DEVICES_BY_HOST;
    return { body: { data } };
  });
  routes.push((url) => {
    if (url.pathname !== "/v1/sites") return null;
    const data = Object.entries(sitesPerHost).flatMap(([hostId, count]) =>
      Array.from({ length: count }, (_, i) => ({
        siteId: `${hostId}-site-${i}`,
        hostId,
        meta: { desc: i === 0 ? "Default" : `Site ${i}`, name: i === 0 ? "default" : `s${i}` },
      })),
    );
    return { body: { data } };
  });
  routes.push((url) => {
    if (url.pathname !== "/v1/hosts") return null;
    return {
      body: {
        data: [
          {
            id: CLOUDKEY,
            type: "console",
            reportedState: {
              name: "CloudKey-Yvrac",
              state: "connected",
              hardware: { name: "UniFi Cloud Key Gen2 Plus", shortname: "UCKP" },
            },
          },
          {
            id: MSP,
            type: "console",
            reportedState: { name: "Stock MSP", state: "disconnected", hardware: {} },
          },
        ],
      },
    };
  });
}

beforeEach(() => {
  calls.length = 0;
  siteManagerTenant();
});

describe("flattenHostDevices", () => {
  it("keeps only the devices of the requested console", () => {
    const flat = utils.flattenHostDevices(DEVICES_BY_HOST, CLOUDKEY);
    expect(flat.map((d: { id: string }) => d.id)).toEqual(["ck", "sw1"]);
    expect(flat.every((d: { hostId: string }) => d.hostId === CLOUDKEY)).toBe(true);
  });

  it("drops grouped entries that name no console", () => {
    expect(utils.flattenHostDevices([{ devices: [{ id: "x", mac: "1" }] }], CLOUDKEY)).toEqual([]);
  });
});

describe("listDevicesForHost", () => {
  it("sends the documented hostIds[] filter", async () => {
    await utils.listDevicesForHost("key", CLOUDKEY);
    expect(calls.some((c) => c.includes("hostIds%5B%5D=host-cloudkey-yvrac"))).toBe(true);
  });

  it("never returns another console's devices, even when the API ignores the filter", async () => {
    routes.unshift((url) =>
      url.pathname === "/v1/devices" ? { body: { data: DEVICES_BY_HOST } } : null,
    );
    const devices = await utils.listDevicesForHost("key", CLOUDKEY);
    expect(devices.map((d: { name: string }) => d.name)).toEqual([
      "CloudKey-Yvrac",
      "Switch mairie",
    ]);
  });
});

describe("pickNetworkSiteId", () => {
  const sites = [
    { id: "n-1", name: "Default", internalName: "default" },
    { id: "n-2", name: "Annexe", internalName: "abc123" },
  ];
  it("matches by id, then by name, then by internal name", () => {
    expect(utils.pickNetworkSiteId(sites, { siteId: "n-2" })).toBe("n-2");
    expect(utils.pickNetworkSiteId(sites, { siteId: "sm-x", siteNames: ["annexe"] })).toBe("n-2");
    expect(utils.pickNetworkSiteId(sites, { siteId: "sm-x", siteNames: ["abc123"] })).toBe("n-2");
  });
  it("refuses a guess on a multi-site console, accepts a single-site one", () => {
    expect(utils.pickNetworkSiteId(sites, { siteId: "sm-x", siteNames: ["Mairie"] })).toBeNull();
    expect(utils.pickNetworkSiteId([sites[0]], { siteId: "sm-x" })).toBe("n-1");
  });
});

describe("normalizeUnifiDevice", () => {
  it("classifies gateways before switches and keeps consoles apart", () => {
    const udm = utils.normalizeUnifiDevice({
      model: "UDM Pro",
      shortname: "UDMPRO",
      features: ["switching"],
    });
    expect(udm.category).toBe("gateway");
    const ck = utils.normalizeUnifiDevice({ model: "UCK G2 Plus", shortname: "UCKP" });
    expect(ck.category).toBe("console");
    expect(ck.moduleKey).toBeNull();
    const named = utils.normalizeUnifiDevice({ name: "Switch gateway", model: "USW-24" });
    expect(named.category).toBe("switch");
  });

  it("maps the local controller numeric state", () => {
    expect(utils.normalizeUnifiDevice({ state: 0 }).status).toBe("offline");
    expect(utils.normalizeUnifiDevice({ state: 1 }).status).toBe("online");
    expect(utils.normalizeUnifiDevice({ state: "OFFLINE" }).status).toBe("OFFLINE");
  });
});

describe("loadUnifiSiteDevices", () => {
  const keys = { siteManager: "sm-key", network: "sm-key" };

  it("reads only the linked console when the Network connector is unavailable", async () => {
    const result = await loadUnifiSiteDevices({
      keys,
      hostId: CLOUDKEY,
      siteId: `${CLOUDKEY}-site-0`,
      siteName: "Default",
      cache: createUnifiLookupCache(),
    });
    expect(result?.source).toBe("site-manager");
    expect(result?.scope).toBe("site");
    expect(result?.devices.map((d: { name: string }) => d.name)).toEqual([
      "CloudKey-Yvrac",
      "Switch mairie",
    ]);
  });

  it("uses the Network site matched by name when the connector answers", async () => {
    routes.unshift((url) => {
      const base = `/v1/connector/consoles/${CLOUDKEY}/proxy/network/integration/v1/sites`;
      if (url.pathname === base) {
        return {
          body: {
            data: [
              { id: "uuid-default", name: "Default", internalReference: "default" },
              { id: "uuid-other", name: "Autre", internalReference: "x" },
            ],
            totalCount: 2,
          },
        };
      }
      if (url.pathname === `${base}/uuid-default/devices`) {
        return {
          body: {
            data: [{ id: "sw1", macAddress: "aa:00:00:00:00:02", model: "USW", state: "OFFLINE" }],
            totalCount: 1,
          },
        };
      }
      return null;
    });
    const result = await loadUnifiSiteDevices({
      keys,
      hostId: CLOUDKEY,
      siteId: `${CLOUDKEY}-site-0`,
      cache: createUnifiLookupCache(),
    });
    expect(result?.source).toBe("network");
    expect(result?.networkSiteId).toBe("uuid-default");
    expect(result?.devices).toHaveLength(1);
    expect(result?.devices[0].status).toBe("OFFLINE");
  });

  it("flags a multi-site console it cannot split by site", async () => {
    siteManagerTenant({ sitesPerHost: { [CLOUDKEY]: 2, [MSP]: 1 } });
    const result = await loadUnifiSiteDevices({
      keys,
      hostId: CLOUDKEY,
      siteId: `${CLOUDKEY}-site-1`,
      cache: createUnifiLookupCache(),
    });
    expect(result?.scope).toBe("console");
  });
});

describe("listUnifiConsoles", () => {
  it("returns consoles with their sites, model and state", async () => {
    const { consoles, sitesAvailable } = await listUnifiConsoles({ siteManager: "k" });
    expect(sitesAvailable).toBe(true);
    const ck = consoles.find((c: { id: string }) => c.id === CLOUDKEY);
    expect(ck).toMatchObject({
      name: "CloudKey-Yvrac",
      model: "UniFi Cloud Key Gen2 Plus",
      isOnline: true,
      sites: [{ id: `${CLOUDKEY}-site-0`, name: "Default" }],
    });
    expect(consoles.find((c: { id: string }) => c.id === MSP)?.isOnline).toBe(false);
  });
});

describe("buildUnifiAlerts scope", () => {
  const equipmentIndex = {
    byUnifiId: new Map([["sw1", { id: "eq-sw", name: "Switch mairie", family: "switch" }]]),
    byMac: new Map(),
  };
  const devices = [
    { id: "sw1", mac: "AA:00:00:00:00:02", status: "offline", model: "USW" },
    { id: "ap9", mac: "AA:00:00:00:00:09", status: "offline", model: "U6-Lite" },
  ];

  it("keeps every offline device of a site and names the console", () => {
    const alerts = buildUnifiAlerts({
      clientId: 7,
      clientName: "MAIRIE D'YVRAC",
      devices,
      equipmentIndex,
      scope: "site",
      hostName: "CloudKey-Yvrac",
      siteName: "Default",
    });
    expect(alerts).toHaveLength(2);
    expect(alerts[0].meta.pluginOutput).toContain("console CloudKey-Yvrac, site Default");
  });

  it("keeps only the company's own hardware on an unsplit multi-site console", () => {
    const alerts = buildUnifiAlerts({
      clientId: 7,
      devices,
      equipmentIndex,
      scope: "console",
    });
    expect(alerts.map((a: { equipmentId: string | null }) => a.equipmentId)).toEqual(["eq-sw"]);
  });
});

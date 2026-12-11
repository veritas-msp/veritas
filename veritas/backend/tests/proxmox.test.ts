import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock("../routes/integrations/proxmox/store.js", () => ({
  getCluster: vi.fn(),
  getClusterCredentials: vi.fn(),
  saveSyncResult: vi.fn(),
}));

import {
  guestBackupStatus,
  isGuestCoveredByJobs,
  jobIntervalHours,
  normalizeProxmoxUrl,
  parseVzdumpLog,
  configStaticIp,
  guestOsLabel,
  pickGuestIp,
  readProxmoxInventory,
} from "../routes/integrations/proxmox/client.js";
import {
  buildProxmoxAlerts,
  guestRef,
  nodeRef,
  planServerImport,
} from "../routes/integrations/proxmox/sync.js";

const HOUR = 3600_000;
const NOW = Date.parse("2026-12-11T12:00:00Z");

describe("Proxmox client", () => {
  it("normalise l'URL de l'API", () => {
    expect(normalizeProxmoxUrl("192.168.1.10")).toBe("https://192.168.1.10:8006");
    expect(normalizeProxmoxUrl("https://pve.example.com/api2/json/")).toBe(
      "https://pve.example.com",
    );
    expect(normalizeProxmoxUrl("https://10.0.0.2:8006")).toBe("https://10.0.0.2:8006");
  });

  it("trouve l'IPv4 d'un conteneur et d'une VM", () => {
    expect(
      pickGuestIp([
        { name: "lo", inet: "127.0.0.1/8" },
        { name: "eth0", inet: "192.168.1.186/24" },
      ]),
    ).toBe("192.168.1.186");
    expect(
      pickGuestIp({
        result: [
          {
            name: "lo",
            "ip-addresses": [{ "ip-address": "127.0.0.1", "ip-address-type": "ipv4" }],
          },
          {
            name: "ens18",
            "ip-addresses": [
              { "ip-address": "fe80::1", "ip-address-type": "ipv6" },
              { "ip-address": "10.0.0.5", "ip-address-type": "ipv4" },
            ],
          },
        ],
      }),
    ).toBe("10.0.0.5");
    expect(pickGuestIp(null)).toBeNull();
  });

  it("sait si une VM est couverte par un job de sauvegarde", () => {
    const guest = { vmid: 101, node: "pve1", pool: "prod" };
    expect(isGuestCoveredByJobs(guest, [{ all: 1, enabled: 1 }])).toBe(true);
    expect(isGuestCoveredByJobs(guest, [{ all: 1, exclude: "100,101" }])).toBe(false);
    expect(isGuestCoveredByJobs(guest, [{ vmid: "100,101" }])).toBe(true);
    expect(isGuestCoveredByJobs(guest, [{ vmid: "101", enabled: 0 }])).toBe(false);
    expect(isGuestCoveredByJobs(guest, [{ all: 1, node: "pve2" }])).toBe(false);
    expect(isGuestCoveredByJobs(guest, [{ pool: "prod" }])).toBe(true);
  });

  it("lit l'OS et l'IP fixe dans la configuration d'une VM", () => {
    expect(guestOsLabel("lxc", "debian")).toBe("Debian (LXC)");
    expect(guestOsLabel("qemu", "l26")).toBe("Linux");
    expect(guestOsLabel("qemu", null)).toBe("Machine virtuelle");
    expect(
      configStaticIp({ net0: "name=eth0,bridge=vmbr0,ip=192.168.1.25/24,gw=192.168.1.254" }),
    ).toBe("192.168.1.25");
    expect(configStaticIp({ ipconfig0: "ip=10.0.0.9/24" })).toBe("10.0.0.9");
    expect(configStaticIp({ net0: "virtio=AA:BB,bridge=vmbr0,ip=dhcp" })).toBeNull();
  });

  it("déduit la fréquence d'un job de sauvegarde", () => {
    expect(jobIntervalHours("sun01:00")).toBe(168);
    expect(jobIntervalHours("mon..fri 21:00")).toBe(34);
    expect(jobIntervalHours("21:00")).toBe(24);
    expect(jobIntervalHours("sat,sun 02:30")).toBe(84);
    expect(jobIntervalHours("weekly")).toBe(168);
  });

  it("lit le résultat par VM dans le journal d'une tâche de sauvegarde", () => {
    const results = parseVzdumpLog([
      { n: 1, t: "INFO: Starting Backup of VM 203 (lxc)" },
      { n: 2, t: "INFO: Finished Backup of VM 203 (00:01:12)" },
      { n: 3, t: "ERROR: Backup of VM 207 failed - no space left on device" },
    ]);
    expect(results.get(203)).toEqual({ ok: true, error: null });
    expect(results.get(207)).toEqual({ ok: false, error: "no space left on device" });
  });

  it("calcule l'état de sauvegarde d'une VM", () => {
    const recent = new Date(NOW - 5 * HOUR).toISOString();
    const old = new Date(NOW - 72 * HOUR).toISOString();
    const base = { maxAgeHours: 48, now: NOW };
    expect(guestBackupStatus({ ...base, covered: true, lastBackupAt: recent })).toBe("ok");
    expect(guestBackupStatus({ ...base, covered: true, lastBackupAt: old })).toBe("stale");
    expect(guestBackupStatus({ ...base, covered: true, lastBackupAt: null })).toBe("missing");
    expect(guestBackupStatus({ ...base, covered: false, lastBackupAt: null })).toBe("uncovered");
    expect(
      guestBackupStatus({
        ...base,
        covered: true,
        lastBackupAt: old,
        lastTask: { failed: true, endMs: NOW - HOUR },
      }),
    ).toBe("failed");
  });

  it("lit un cluster complet avec un faux client", async () => {
    const ctime = Math.floor((Date.now() - 3 * HOUR) / 1000);
    const routes: Record<string, unknown> = {
      "/version": { version: "8.3.2" },
      "/cluster/status": [{ type: "node", name: "pve", ip: "192.168.1.2" }],
      "/cluster/backup": [{ id: "daily", all: 1, storage: "local", enabled: 1 }],
      "/cluster/resources": [
        { type: "node", node: "pve", status: "online", cpu: 0.1, maxcpu: 8, mem: 4, maxmem: 16 },
        { type: "lxc", vmid: 120, name: "veritas", node: "pve", status: "running", maxmem: 2 },
        { type: "qemu", vmid: 130, name: "win", node: "pve", status: "stopped" },
        { type: "qemu", vmid: 9000, name: "tpl", node: "pve", template: 1 },
        {
          type: "storage",
          storage: "local",
          node: "pve",
          status: "available",
          content: "iso,backup,vztmpl",
          disk: 90,
          maxdisk: 100,
        },
      ],
      "/nodes/pve/storage/local/content": [],
      "/nodes/pve/tasks": [
        { upid: "UPID:pve:1", status: "OK", starttime: ctime - 60, endtime: ctime, id: "" },
      ],
      "/nodes/pve/tasks/UPID%3Apve%3A1/log": [
        { n: 1, t: "INFO: Finished Backup of VM 120 (00:00:30)" },
      ],
      "/nodes/pve/lxc/120/config": { ostype: "debian" },
      "/nodes/pve/qemu/130/config": { ostype: "l26" },
      "/nodes/pve/lxc/120/interfaces": [{ name: "eth0", inet: "192.168.1.186/24" }],
    };
    const client = {
      get: vi.fn(async (path: string) => {
        const key =
          path in routes
            ? path
            : decodeURIComponent(path) in routes
              ? decodeURIComponent(path)
              : path.replace(/:/g, "%3A");
        if (!(key in routes)) throw new Error(`unexpected ${path}`);
        return routes[key];
      }),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inv: any = await readProxmoxInventory(client, { maxAgeHours: 48 });
    expect(inv.version).toBe("8.3.2");
    expect(inv.nodes).toHaveLength(1);
    expect(inv.nodes[0].ip).toBe("192.168.1.2");
    expect(inv.guests.map((g: { vmid: number }) => g.vmid)).toEqual([120, 130]);
    const [ct, vm] = inv.guests;
    expect(ct.ip).toBe("192.168.1.186");
    expect(ct.backupStatus).toBe("ok");
    expect(vm.backupStatus).toBe("missing");
    expect(inv.storages[0].usedPercent).toBe(90);
    expect(inv.warnings).toEqual([]);
  });
});

describe("Proxmox sync", () => {
  const inventory = {
    version: "8.3.2",
    nodes: [{ node: "pve", status: "online", ip: "192.168.1.2", maxmem: 16 * 1024 ** 3 }],
    guests: [
      {
        vmid: 120,
        name: "veritas",
        type: "lxc",
        node: "pve",
        status: "running",
        ip: "192.168.1.186",
      },
      { vmid: 130, name: "win", type: "qemu", node: "pve", status: "stopped", ip: null },
    ],
    storages: [],
  };

  it("relie les serveurs existants par nom et ajoute les autres", () => {
    const existing = [
      {
        id: "a",
        name: "veritas",
        data: { name: "veritas", ip: "192.168.1.186", checkmk_host_name: "veritas" },
      },
      { id: "b", name: "old", data: { proxmox: { ref: guestRef(1, 999) } } },
    ];
    const plan = planServerImport({
      clusterId: 1,
      clusterName: "lab",
      inventory,
      existing,
      now: "t",
    });
    expect(plan.refToId.get(guestRef(1, 120))).toBe("a");
    const linked = plan.updates.find((u) => u.id === "a");
    expect(linked?.data.checkmk_host_name).toBe("veritas");
    expect(linked?.data.proxmox.vmid).toBe(120);
    expect(linked?.data.systeme).toBe("Conteneur LXC");
    expect(plan.inserts.map((i) => i.name)).toEqual(["pve", "win"]);
    expect(plan.inserts[0]?.data.systeme).toBe("Proxmox VE 8.3.2");
    expect(plan.inserts[0]?.data.memoire).toBe("16");
    expect(plan.updates.find((u) => u.id === "b")?.data.proxmox.missing).toBe(true);
  });

  it("rattache par IP un serveur nommé autrement et suit les valeurs écrites par Proxmox", () => {
    const inv = {
      version: "9.2",
      nodes: [],
      guests: [
        {
          vmid: 300,
          name: "ad01",
          type: "qemu",
          node: "pve",
          status: "running",
          ip: "10.0.0.5",
          osLabel: "Windows 11 / Server 2022+",
          maxcpu: 4,
          maxmem: 8 * 1024 ** 3,
          maxdisk: 100 * 1024 ** 3,
        },
      ],
    };
    const existing = [
      { id: "s1", name: "SRV-AD01", data: { name: "SRV-AD01", ip: "10.0.0.5", memoire: "6" } },
    ];
    const first = planServerImport({
      clusterId: 2,
      clusterName: "c",
      inventory: inv,
      existing,
      now: "t",
    });
    expect(first.inserts).toHaveLength(0);
    const row = first.updates[0];
    expect(row?.id).toBe("s1");
    expect(row?.data.proxmox.matchedBy).toBe("ip");
    expect(row?.data.memoire).toBe("6"); // typed by hand: kept
    expect(row?.data.processeur).toBe("4");
    expect(row?.data.stockage).toBe("100");
    expect(row?.data.systeme).toBe("Windows 11 / Server 2022+");

    // The VM gets 8 vCPU: the value Proxmox wrote follows, the hand-typed RAM still wins.
    const inv2 = { ...inv, guests: [{ ...inv.guests[0], maxcpu: 8 }] };
    const second = planServerImport({
      clusterId: 2,
      clusterName: "c",
      inventory: inv2,
      existing: [{ id: "s1", name: "SRV-AD01", data: row?.data }],
      now: "t2",
    });
    expect(second.updates[0]?.data.processeur).toBe("8");
    expect(second.updates[0]?.data.memoire).toBe("6");
  });

  it("produit les alertes nœud, stockage et sauvegarde", () => {
    const cluster = {
      id: 1,
      clientId: 7,
      backupMaxAgeHours: 48,
      storageWarnPercent: 85,
      storageCritPercent: 95,
    };
    const refToId = new Map([
      [nodeRef(1, "pve"), "n1"],
      [guestRef(1, 120), "g1"],
      [guestRef(1, 130), "g2"],
    ]);
    const alerts = buildProxmoxAlerts({
      cluster,
      refToId,
      clientName: "ACME",
      now: NOW,
      inventory: {
        nodes: [{ node: "pve", status: "offline" }],
        storages: [{ storage: "local", node: "pve", usedPercent: 90, shared: false }],
        guests: [
          {
            vmid: 120,
            name: "veritas",
            backupStatus: "stale",
            lastBackupAt: new Date(NOW - 72 * HOUR).toISOString(),
          },
          { vmid: 130, name: "win", backupStatus: "uncovered", lastBackupAt: null },
        ],
      },
    });
    expect(alerts.map((a) => [a.equipmentId, a.severity, a.title])).toEqual([
      ["n1", "critical", "Critical - Proxmox node"],
      ["n1", "warning", "Warning - Storage local"],
      ["g1", "warning", "Warning - Proxmox backup"],
    ]);
    expect(alerts[2]?.meta.pluginOutput).toBe("Last backup 3 days ago (limit 48 h)");
    expect(alerts.every((a) => a.queueItemId.startsWith("pve:1:"))).toBe(true);
  });
});

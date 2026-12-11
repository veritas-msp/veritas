/**
 * Proxmox VE API client (read only, API token) and inventory builder.
 * Token header: "PVEAPIToken=USER@REALM!TOKENID=SECRET".
 */
import https from "https";
import fetch from "node-fetch";

const REQUEST_TIMEOUT_MS = 15_000;
const IP_LOOKUP_CONCURRENCY = 4;
const TASK_LOGS_PER_NODE = 12;

export function normalizeProxmoxUrl(raw) {
  let url = String(raw || "").trim();
  if (!url) return "";
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/+$/, "").replace(/\/api2\/json$/i, "");
  // A bare IP address gets the default API port (a name may sit behind a proxy on 443).
  try {
    const parsed = new URL(url);
    if (!parsed.port && /^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.hostname)) parsed.port = "8006";
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return url;
  }
}

export function proxmoxAuthHeader(tokenId, secret) {
  return `PVEAPIToken=${String(tokenId || "").trim()}=${String(secret || "").trim()}`;
}

export function createProxmoxClient({ apiUrl, tokenId, secret, verifyTls = false }) {
  const base = `${normalizeProxmoxUrl(apiUrl)}/api2/json`;
  const agent = base.startsWith("https:")
    ? new https.Agent({ rejectUnauthorized: Boolean(verifyTls) })
    : undefined;
  const headers = { Accept: "application/json", Authorization: proxmoxAuthHeader(tokenId, secret) };

  async function get(path, params) {
    const url = new URL(`${base}${path}`);
    for (const [key, value] of Object.entries(params || {})) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, value);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await fetch(url.toString(), { headers, agent, signal: controller.signal });
    } catch (error) {
      const err = new Error(
        error?.name === "AbortError"
          ? "Proxmox did not answer in time"
          : `Proxmox unreachable: ${error?.message || error}`,
      );
      err.code = "UNREACHABLE";
      throw err;
    } finally {
      clearTimeout(timer);
    }
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!response.ok) {
      const reason = response.statusText || (text || "").slice(0, 160) || "error";
      const err = new Error(`Proxmox ${path}: HTTP ${response.status} ${reason}`.trim());
      err.status = response.status;
      throw err;
    }
    return body?.data ?? null;
  }

  return { get };
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function percent(used, total) {
  const u = toNumber(used);
  const t = toNumber(total);
  if (u === null || !t) return null;
  return Math.round((u / t) * 1000) / 10;
}

/** First usable IPv4 of a guest, from LXC interfaces or the QEMU guest agent answer. */
export function pickGuestIp(payload) {
  const candidates = [];
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.result)
      ? payload.result
      : [];
  for (const iface of list) {
    const name = String(iface?.name || "");
    if (name === "lo" || /^loopback/i.test(name)) continue;
    if (iface?.inet) candidates.push(String(iface.inet).split("/")[0]);
    for (const addr of iface?.["ip-addresses"] || []) {
      if (addr?.["ip-address-type"] === "ipv4" && addr?.["ip-address"]) {
        candidates.push(String(addr["ip-address"]));
      }
    }
  }
  return (
    candidates.find(
      (ip) =>
        /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && !ip.startsWith("127.") && !ip.startsWith("169.254."),
    ) || null
  );
}

const QEMU_OS = {
  l26: "Linux",
  l24: "Linux 2.4",
  win11: "Windows 11 / Server 2022+",
  win10: "Windows 10 / Server 2016-2019",
  win8: "Windows 8 / Server 2012",
  win7: "Windows 7 / Server 2008 R2",
  wvista: "Windows Vista / Server 2008",
  w2k8: "Windows Server 2008",
  w2k3: "Windows Server 2003",
  w2k: "Windows 2000",
  wxp: "Windows XP",
  solaris: "Solaris",
};

const LXC_OS = {
  debian: "Debian",
  ubuntu: "Ubuntu",
  alpine: "Alpine Linux",
  centos: "CentOS",
  fedora: "Fedora",
  archlinux: "Arch Linux",
  opensuse: "openSUSE",
  devuan: "Devuan",
  gentoo: "Gentoo",
  nixos: "NixOS",
};

/** Operating system label from a guest config's ostype. */
export function guestOsLabel(type, ostype) {
  const key = String(ostype || "").toLowerCase();
  if (type === "lxc") {
    const name = LXC_OS[key] || (key && key !== "unmanaged" ? key : "");
    return name ? `${name} (LXC)` : "Conteneur LXC";
  }
  return QEMU_OS[key] || "Machine virtuelle";
}

/** Static IPv4 written in a guest config (LXC netX "ip=", cloud-init ipconfigX "ip="). */
export function configStaticIp(config) {
  for (const [key, value] of Object.entries(config || {})) {
    if (!/^(net|ipconfig)\d+$/.test(key)) continue;
    const m = String(value).match(/(?:^|,)ip=(\d{1,3}(?:\.\d{1,3}){3})/);
    if (m) return m[1];
  }
  return null;
}

/** Enabled backup jobs that include a guest. */
export function coveringJobs(guest, jobs) {
  const vmid = String(guest.vmid);
  const out = [];
  for (const job of jobs || []) {
    if (job?.enabled === 0 || job?.enabled === "0" || job?.enabled === false) continue;
    if (job.node && guest.node && job.node !== guest.node) continue;
    const excluded = String(job.exclude || "")
      .split(/[\s,]+/)
      .filter(Boolean);
    if (Number(job.all) === 1 || job.all === true) {
      if (!excluded.includes(vmid)) out.push(job);
      continue;
    }
    if (job.pool && guest.pool && job.pool === guest.pool) {
      out.push(job);
      continue;
    }
    const ids = String(job.vmid || "")
      .split(/[\s,]+/)
      .filter(Boolean);
    if (ids.includes(vmid)) out.push(job);
  }
  return out;
}

/** Is a guest covered by an enabled backup job? */
export function isGuestCoveredByJobs(guest, jobs) {
  return coveringJobs(guest, jobs).length > 0;
}

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/**
 * Approximate hours between two runs of a Proxmox calendar event ("sun 01:00",
 * "mon..fri 21:00", "daily", "21:00"…). Unknown shapes count as daily.
 */
export function jobIntervalHours(schedule) {
  const s = String(schedule || "")
    .trim()
    .toLowerCase();
  if (!s) return 24;
  if (s === "hourly") return 1;
  if (s === "weekly") return 168;
  if (s === "monthly") return 24 * 31;
  if (s === "yearly" || s === "annually") return 24 * 366;
  const days = new Set();
  for (const m of s.matchAll(
    /(mon|tue|wed|thu|fri|sat|sun)(?:\.\.(mon|tue|wed|thu|fri|sat|sun))?/g,
  )) {
    const from = WEEKDAYS.indexOf(m[1]);
    const to = m[2] ? WEEKDAYS.indexOf(m[2]) : from;
    for (let i = from; ; i = (i + 1) % 7) {
      days.add(i);
      if (i === to) break;
    }
  }
  if (days.size) return Math.round(168 / days.size);
  return 24;
}

/**
 * Per-guest outcome of a vzdump task log: "Finished Backup of VM 203" is a success,
 * "ERROR: Backup of VM 100 failed - …" a failure.
 */
export function parseVzdumpLog(lines) {
  const results = new Map();
  for (const entry of lines || []) {
    const text = String(entry?.t ?? entry ?? "");
    let m = text.match(/Finished Backup of VM (\d+)/i);
    if (m) {
      results.set(Number(m[1]), { ok: true, error: null });
      continue;
    }
    m = text.match(/Backup of VM (\d+) failed\s*-?\s*(.*)$/i);
    if (m) results.set(Number(m[1]), { ok: false, error: m[2] || null });
  }
  return results;
}

/**
 * Backup status of one guest.
 * @param {{ covered: boolean, lastBackupAt: string|null, lastTask?: { failed: boolean, endMs: number } | null, maxAgeHours: number, now?: number }} input
 * ok: recent backup; stale: last backup older than the limit; missing: covered but never
 * backed up; failed: the last vzdump task for it failed; uncovered: in no backup job.
 */
export function guestBackupStatus({
  covered,
  lastBackupAt,
  lastTask = null,
  maxAgeHours,
  now = Date.now(),
}) {
  const lastMs = lastBackupAt ? new Date(lastBackupAt).getTime() : null;
  if (lastTask && lastTask.failed && (!lastMs || lastTask.endMs > lastMs)) return "failed";
  if (!covered) return lastMs && now - lastMs <= maxAgeHours * 3600_000 ? "ok" : "uncovered";
  if (!lastMs) return "missing";
  return now - lastMs > maxAgeHours * 3600_000 ? "stale" : "ok";
}

function taskFailed(status) {
  const s = String(status || "").trim();
  if (!s) return false; // still running
  return s !== "OK" && !/^WARNINGS?:/i.test(s);
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const i = index++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Read a cluster: nodes, guests (VM and containers), storages, backup jobs, the last
 * backup of each guest and recent failed backup tasks. Partial failures are listed in
 * `warnings` instead of failing the whole read.
 */
export async function readProxmoxInventory(client, { maxAgeHours = 48, lookupIps = true } = {}) {
  const warnings = [];
  const soft = async (label, promise, fallback) => {
    try {
      return await promise;
    } catch (error) {
      warnings.push(`${label}: ${error?.message || error}`);
      return fallback;
    }
  };

  const version = await client.get("/version");
  const [resources, status, jobs] = await Promise.all([
    client.get("/cluster/resources"),
    soft("cluster status", client.get("/cluster/status"), []),
    soft("backup jobs", client.get("/cluster/backup"), []),
  ]);
  const all = Array.isArray(resources) ? resources : [];
  const clusterEntry = (status || []).find((s) => s?.type === "cluster");

  const nodes = all
    .filter((r) => r.type === "node")
    .map((r) => ({
      node: r.node,
      status: r.status || "unknown",
      cpu: toNumber(r.cpu),
      maxcpu: toNumber(r.maxcpu),
      mem: toNumber(r.mem),
      maxmem: toNumber(r.maxmem),
      memPercent: percent(r.mem, r.maxmem),
      disk: toNumber(r.disk),
      maxdisk: toNumber(r.maxdisk),
      uptime: toNumber(r.uptime),
      ip: (status || []).find((s) => s?.type === "node" && s?.name === r.node)?.ip || null,
    }))
    .sort((a, b) => String(a.node).localeCompare(String(b.node)));

  const storages = all
    .filter((r) => r.type === "storage")
    .map((r) => ({
      storage: r.storage,
      node: r.node,
      status: r.status || "unknown",
      shared: Number(r.shared) === 1,
      type: r.plugintype || null,
      content: String(r.content || ""),
      used: toNumber(r.disk),
      total: toNumber(r.maxdisk),
      usedPercent: percent(r.disk, r.maxdisk),
    }));

  const guests = all
    .filter((r) => (r.type === "qemu" || r.type === "lxc") && Number(r.template) !== 1)
    .map((r) => ({
      vmid: Number(r.vmid),
      name: r.name || `${r.type}-${r.vmid}`,
      type: r.type,
      node: r.node,
      status: r.status || "unknown",
      pool: r.pool || null,
      tags: r.tags
        ? String(r.tags)
            .split(/[;,\s]+/)
            .filter(Boolean)
        : [],
      cpu: toNumber(r.cpu),
      maxcpu: toNumber(r.maxcpu),
      mem: toNumber(r.mem),
      maxmem: toNumber(r.maxmem),
      memPercent: percent(r.mem, r.maxmem),
      maxdisk: toNumber(r.maxdisk),
      uptime: toNumber(r.uptime),
      ip: null,
    }))
    .sort((a, b) => a.vmid - b.vmid);

  // Backups: every storage holding backups, read once (shared storages from one node).
  const onlineNodes = new Set(nodes.filter((n) => n.status === "online").map((n) => n.node));
  const backupStorages = [];
  const seenShared = new Set();
  for (const s of storages) {
    if (!/backup/.test(s.content) || s.status !== "available" || !onlineNodes.has(s.node)) continue;
    if (s.shared) {
      if (seenShared.has(s.storage)) continue;
      seenShared.add(s.storage);
    }
    backupStorages.push(s);
  }
  const lastBackup = new Map();
  await mapLimit(backupStorages, IP_LOOKUP_CONCURRENCY, async (s) => {
    const content = await soft(
      `backups on ${s.storage}`,
      client.get(
        `/nodes/${encodeURIComponent(s.node)}/storage/${encodeURIComponent(s.storage)}/content`,
        { content: "backup" },
      ),
      [],
    );
    for (const item of content || []) {
      const vmid = Number(item?.vmid);
      const ctime = toNumber(item?.ctime);
      if (!vmid || !ctime) continue;
      const prev = lastBackup.get(vmid);
      if (!prev || ctime > prev.ctime) {
        lastBackup.set(vmid, { ctime, size: toNumber(item.size), storage: s.storage });
      }
    }
  });

  // Recent vzdump tasks per node. A job backing up several guests is one task: its log
  // says which guest succeeded or failed. Logs are readable with Sys.Audit (PVEAuditor),
  // unlike the backup files themselves, which need VM.Backup.
  const lastResultByVmid = new Map();
  const lastSuccessByVmid = new Map();
  const failedTasks = [];
  await mapLimit([...onlineNodes], IP_LOOKUP_CONCURRENCY, async (node) => {
    const tasks = await soft(
      `backup tasks on ${node}`,
      client.get(`/nodes/${encodeURIComponent(node)}/tasks`, { typefilter: "vzdump", limit: 50 }),
      [],
    );
    const finished = (tasks || [])
      .filter((t) => t?.status && t?.upid)
      .map((t) => ({ ...t, endMs: (toNumber(t.endtime) || toNumber(t.starttime) || 0) * 1000 }))
      .sort((x, y) => y.endMs - x.endMs);
    for (const task of finished) {
      if (taskFailed(task.status)) {
        failedTasks.push({
          node,
          vmid: task.id ? Number(task.id) || null : null,
          status: String(task.status),
          endedAt: task.endMs ? new Date(task.endMs).toISOString() : null,
        });
      }
    }
    const logged = finished.slice(0, TASK_LOGS_PER_NODE);
    await mapLimit(logged, 2, async (task) => {
      const lines = await soft(
        `backup log ${task.upid}`,
        client.get(
          `/nodes/${encodeURIComponent(node)}/tasks/${encodeURIComponent(task.upid)}/log`,
          {
            limit: 5000,
          },
        ),
        [],
      );
      let results = parseVzdumpLog(lines);
      // A single-guest task with an unreadable log still names its guest.
      if (!results.size && Number(task.id)) {
        results = new Map([[Number(task.id), { ok: !taskFailed(task.status), error: null }]]);
      }
      for (const [vmid, result] of results) {
        const prev = lastResultByVmid.get(vmid);
        if (!prev || task.endMs > prev.endMs) {
          lastResultByVmid.set(vmid, {
            endMs: task.endMs,
            failed: !result.ok,
            error: result.error,
          });
        }
        if (result.ok && task.endMs > (lastSuccessByVmid.get(vmid) || 0)) {
          lastSuccessByVmid.set(vmid, task.endMs);
        }
      }
    });
  });
  failedTasks.sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt)));

  for (const guest of guests) {
    const backup = lastBackup.get(guest.vmid);
    const fileMs = backup ? backup.ctime * 1000 : 0;
    const logMs = lastSuccessByVmid.get(guest.vmid) || 0;
    const lastMs = Math.max(fileMs, logMs);
    guest.lastBackupAt = lastMs ? new Date(lastMs).toISOString() : null;
    guest.lastBackupSize = backup?.size ?? null;
    guest.lastBackupStorage = backup?.storage ?? null;
    const jobsForGuest = coveringJobs(guest, jobs);
    guest.backupCovered = jobsForGuest.length > 0;
    // A weekly job leaves a week between backups: the limit follows the job's rhythm.
    const interval = jobsForGuest.length
      ? Math.min(...jobsForGuest.map((j) => jobIntervalHours(j.schedule || j.starttime)))
      : 0;
    guest.backupMaxAgeHours = Math.max(maxAgeHours, interval ? interval + 24 : 0);
    const lastResult = lastResultByVmid.get(guest.vmid) || null;
    guest.lastBackupError = lastResult?.failed ? lastResult.error || "failed" : null;
    guest.backupStatus = guestBackupStatus({
      covered: guest.backupCovered,
      lastBackupAt: guest.lastBackupAt,
      lastTask: lastResult,
      maxAgeHours: guest.backupMaxAgeHours,
    });
  }

  // Guest config: operating system type, and a static IP even when the guest is stopped.
  await mapLimit(
    guests.filter((g) => onlineNodes.has(g.node)),
    IP_LOOKUP_CONCURRENCY,
    async (guest) => {
      try {
        const config = await client.get(
          `/nodes/${encodeURIComponent(guest.node)}/${guest.type}/${guest.vmid}/config`,
        );
        guest.ostype = config?.ostype || null;
        guest.configIp = configStaticIp(config);
      } catch {
        guest.ostype = null;
        guest.configIp = null;
      }
      guest.osLabel = guestOsLabel(guest.type, guest.ostype);
    },
  );
  for (const guest of guests) if (!guest.osLabel) guest.osLabel = guestOsLabel(guest.type, null);

  if (lookupIps) {
    const running = guests.filter((g) => g.status === "running" && onlineNodes.has(g.node));
    await mapLimit(running, IP_LOOKUP_CONCURRENCY, async (guest) => {
      const path =
        guest.type === "lxc"
          ? `/nodes/${encodeURIComponent(guest.node)}/lxc/${guest.vmid}/interfaces`
          : `/nodes/${encodeURIComponent(guest.node)}/qemu/${guest.vmid}/agent/network-get-interfaces`;
      try {
        guest.ip = pickGuestIp(await client.get(path));
      } catch {
        guest.ip = null; // no guest agent, or no permission: not worth a warning per guest
      }
    });
  }
  for (const guest of guests) if (!guest.ip && guest.configIp) guest.ip = guest.configIp;

  return {
    version: version?.version || null,
    clusterName: clusterEntry?.name || null,
    quorate: clusterEntry ? Number(clusterEntry.quorate) === 1 : null,
    nodes,
    guests,
    storages,
    backupJobs: (jobs || []).map((job) => ({
      id: job.id,
      enabled: !(job.enabled === 0 || job.enabled === "0"),
      schedule: job.schedule || job.starttime || null,
      storage: job.storage || null,
      selection: Number(job.all) === 1 ? "all" : job.pool ? `pool:${job.pool}` : job.vmid || "",
      node: job.node || null,
      comment: job.comment || null,
    })),
    failedTasks: failedTasks.slice(0, 20),
    warnings,
    readAt: new Date().toISOString(),
  };
}

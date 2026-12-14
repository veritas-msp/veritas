/**
 * Modèle de la page détail antivirus (GravityZone) : fonctions pures, sans React.
 * Entrées : solution persistée (syncData) + données live (dashboard, statistics, enriched).
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const SCAN_STALE_DAYS = 7;
export const LONG_OFFLINE_DAYS = 30;

function toMs(value) {
  if (!value) return null;
  if (typeof value === "object" && value.date) return toMs(value.date);
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function ageDays(value, now) {
  const ms = toMs(value);
  return ms == null ? null : Math.floor((now - ms) / DAY_MS);
}

function endpointKey(ep) {
  if (ep?.id != null && String(ep.id).trim()) return String(ep.id);
  const fallback = `${ep?.name ?? ""}|${ep?.ip ?? ""}|${ep?.fqdn ?? ""}`;
  return fallback === "||" ? "" : fallback;
}

/** Serveur ou poste de travail, d'après l'OS puis le nom d'hôte. */
export function endpointRole(os, name) {
  const osText = String(os || "").toLowerCase();
  const host = String(name || "").toLowerCase();
  const looksServer =
    /\bserver\b/.test(osText) ||
    /esxi|hyper-v|vcenter|proxmox/.test(osText) ||
    /(^|[-_\s])(srv|server|dc|sql|exch|ad|fs)([-_\s\d]|$)/i.test(host);
  return looksServer ? "server" : "workstation";
}

/** Famille d'OS lisible pour regrouper la distribution. */
export function osFamily(os) {
  const text = String(os || "").trim();
  if (!text) return "";
  const server = text.match(/windows\s+server\s+(\d{4}(?:\s*r2)?)/i);
  if (server) return `Windows Server ${server[1].toUpperCase().replace(/\s+/g, " ")}`;
  const win = text.match(/windows\s+(\d+(?:\.\d+)?)/i);
  if (win) return `Windows ${win[1]}`;
  if (/mac\s?os|os x|darwin/i.test(text)) return "macOS";
  const linux = text.match(/(ubuntu|debian|centos|red hat|rhel|rocky|alma|suse|fedora)/i);
  if (linux) return linux[1].replace(/^\w/, (c) => c.toUpperCase());
  if (/linux/i.test(text)) return "Linux";
  return text.split(/\s+/).slice(0, 2).join(" ");
}

function machineKind(ep) {
  const type = String(ep?.type || "").toLowerCase();
  if (type === "physique" || ep?.machineType === 1) return "physical";
  if (type === "virtuel" || ep?.machineType === 2 || ep?.machineType === 3) return "virtual";
  return "other";
}

function onlineState(ep) {
  if (ep?.endpointState === 1) return "online";
  if (ep?.endpointState === 2) return "offline";
  return "unknown";
}

function scanDate(ep) {
  const raw = ep?.lastSuccessfulScanDate || ep?.lastSuccessfulScan;
  if (!raw) return null;
  if (typeof raw === "object") return raw.date || null;
  return raw;
}

/**
 * Liste unifiée des postes : l'inventaire enrichi (complet) est la source principale,
 * le tableau du dashboard (limité à 50) et l'inventaire persisté servent de repli.
 */
export function buildEndpointRows({ dashboard, enrichedEndpoints, syncData }, now = Date.now()) {
  const enriched = Array.isArray(enrichedEndpoints) ? enrichedEndpoints : [];
  const dashboardItems = dashboard?.sections?.endpoints?.items || [];
  const persisted = syncData?.endpoints?.list || [];
  const base = enriched.length ? enriched : dashboardItems.length ? dashboardItems : persisted;
  const fallbackByKey = new Map();
  for (const ep of [...persisted, ...dashboardItems]) {
    const key = endpointKey(ep);
    if (key) fallbackByKey.set(key, { ...(fallbackByKey.get(key) || {}), ...ep });
  }
  return base.map((raw, index) => {
    const key = endpointKey(raw) || `row-${index}`;
    const ep = { ...(fallbackByKey.get(key) || {}), ...raw };
    const os = ep.operatingSystem || ep.os || "";
    const managed = ep.isManaged !== false;
    const infected = ep.isInfected === true || ep.malwareDetected === true;
    const agent = ep.agent || null;
    const lastScan = scanDate(ep);
    const scanAge = ageDays(lastScan, now);
    const seenAge = ageDays(ep.lastSeen, now);
    const state = onlineState(ep);
    const policy = ep.policy || null;
    const flags = {
      infected,
      unmanaged: !managed,
      offline: state === "offline",
      signatureOutdated: Boolean(managed && agent?.signatureOutdated),
      productOutdated: Boolean(managed && agent?.productOutdated),
      scanStale: Boolean(
        managed && enriched.length && (scanAge == null || scanAge > SCAN_STALE_DAYS),
      ),
      longOffline: seenAge != null && seenAge > LONG_OFFLINE_DAYS,
      policyPending: Boolean(managed && policy && policy.applied === false),
      unlicensed: Boolean(managed && agent && agent.licensed === false),
    };
    const issues = Object.entries(flags)
      .filter(([flag, on]) => on && flag !== "offline")
      .map(([flag]) => flag);
    const status = infected ? "danger" : issues.length ? "warn" : "good";
    return {
      id: key,
      name: ep.name || ep.fqdn || "—",
      fqdn: ep.fqdn || "",
      ip: ep.ip || "",
      os,
      osFamily: osFamily(os),
      kind: machineKind(ep),
      role: endpointRole(os, ep.name || ep.fqdn),
      managed,
      state,
      lastSeen: ep.lastSeen || null,
      seenAge,
      lastScan,
      scanAge,
      agent,
      modules: ep.modules && typeof ep.modules === "object" ? ep.modules : null,
      policy,
      flags,
      issues,
      status,
    };
  });
}

export function summarizeEndpoints(rows) {
  const count = (predicate) => rows.filter(predicate).length;
  const total = rows.length;
  const protectedCount = count(
    (row) => row.managed && !row.flags.infected && !row.flags.signatureOutdated,
  );
  return {
    total,
    managed: count((row) => row.managed),
    unmanaged: count((row) => row.flags.unmanaged),
    infected: count((row) => row.flags.infected),
    online: count((row) => row.state === "online"),
    offline: count((row) => row.state === "offline"),
    signatureOutdated: count((row) => row.flags.signatureOutdated),
    productOutdated: count((row) => row.flags.productOutdated),
    scanStale: count((row) => row.flags.scanStale),
    longOffline: count((row) => row.flags.longOffline),
    policyPending: count((row) => row.flags.policyPending),
    unlicensed: count((row) => row.flags.unlicensed),
    servers: count((row) => row.role === "server"),
    workstations: count((row) => row.role === "workstation"),
    attention: count((row) => row.status !== "good"),
    protectedCount,
    protectionRate: total ? Math.round((protectedCount / total) * 1000) / 10 : null,
  };
}

/** Licence : dashboard live d'abord, puis données persistées, puis saisie manuelle. */
export function resolveLicense(item, dashboard) {
  const live = dashboard?.sections?.license?.data || null;
  const persisted = item?.syncData?.license || null;
  const num = (v) => {
    if (v == null || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const total = num(live?.total) ?? num(persisted?.totalLicenses) ?? num(item?.licencesTotales);
  const used = num(live?.used) ?? num(persisted?.usedLicenses) ?? num(item?.licencesUtilisees);
  const expirationDate =
    live?.expirationDate || persisted?.expirationDate || item?.expiration || null;
  const subscriptionType = persisted?.raw?.subscriptionType ?? null;
  return {
    total,
    used,
    available: total != null && used != null ? Math.max(0, total - used) : null,
    usage: total ? Math.round(((used || 0) / total) * 1000) / 10 : null,
    expirationDate,
    subscriptionType,
  };
}

export function buildPolicyRows(dashboard, rows) {
  const usage = new Map();
  for (const row of rows) {
    if (!row.policy?.id && !row.policy?.name) continue;
    const key = String(row.policy.id ?? row.policy.name);
    const entry = usage.get(key) || {
      id: key,
      name: row.policy.name || key,
      endpoints: 0,
      applied: 0,
      pending: 0,
    };
    entry.endpoints += 1;
    if (row.policy.applied) entry.applied += 1;
    else entry.pending += 1;
    usage.set(key, entry);
  }
  const listed = dashboard?.sections?.policies?.items || [];
  const result = new Map();
  for (const policy of listed) {
    const key = String(policy.id ?? policy.name);
    const used = usage.get(key);
    result.set(key, {
      id: key,
      name: policy.name || key,
      endpoints: used?.endpoints || 0,
      applied: used?.applied || 0,
      pending: used?.pending || 0,
    });
  }
  for (const [key, entry] of usage) {
    if (!result.has(key)) result.set(key, entry);
  }
  return [...result.values()].map((entry) => ({
    ...entry,
    appliedRate: entry.endpoints ? Math.round((entry.applied / entry.endpoints) * 100) : null,
  }));
}

export function buildThreatRows(dashboard) {
  const incidents = (dashboard?.sections?.incidents?.items || []).map((item, index) => ({
    id: `incident:${item.id ?? index}`,
    kind: "incident",
    name: item.name || "—",
    endpoint: item.endpoint || "",
    at: item.detectedAt || null,
    severity: item.severity ?? null,
    status: item.status ?? null,
    path: "",
  }));
  const quarantine = (dashboard?.sections?.quarantine?.items || []).map((item, index) => ({
    id: `quarantine:${item.id ?? index}`,
    kind: "quarantine",
    name: item.threat || item.fileName || "—",
    fileName: item.fileName || "",
    endpoint: item.endpoint || "",
    at: item.quarantinedAt || null,
    severity: null,
    status: null,
    path: item.filePath || "",
  }));
  return {
    rows: [...incidents, ...quarantine],
    incidentTotal: dashboard?.sections?.incidents?.total ?? incidents.length,
    quarantineTotal: dashboard?.sections?.quarantine?.total ?? quarantine.length,
  };
}

function groupCount(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!key) continue;
    map.set(key, (map.get(key) || 0) + 1);
  }
  return [...map.entries()].map(([key, value]) => ({ key, label: key, value }));
}

export function buildDistributions(rows) {
  return {
    os: groupCount(rows, (row) => row.osFamily || null),
    kind: groupCount(rows, (row) => row.kind),
    role: groupCount(rows, (row) => row.role),
    agentVersion: groupCount(rows, (row) => row.agent?.productVersion || null),
  };
}

/**
 * Points d'attention ordonnés par gravité. Chaque entrée porte une cible
 * (onglet + filtre) que la page transforme en action.
 */
export function buildInsights({ summary, license, threats }, now = Date.now()) {
  const list = [];
  const push = (entry) => list.push(entry);
  if (summary.infected) {
    push({
      id: "infected",
      tone: "danger",
      count: summary.infected,
      target: ["endpoints", "infected"],
    });
  }
  if (license.total != null && license.used != null && license.total > 0) {
    if (license.used > license.total) {
      push({
        id: "licenseOver",
        tone: "danger",
        count: license.used - license.total,
        target: ["overview"],
      });
    } else if (license.used / license.total >= 0.9) {
      push({ id: "licenseNearFull", tone: "warn", count: license.available, target: ["overview"] });
    }
  }
  if (license.expirationDate) {
    const days = Math.ceil((new Date(license.expirationDate).getTime() - now) / DAY_MS);
    if (Number.isFinite(days)) {
      if (days < 0)
        push({ id: "licenseExpired", tone: "danger", count: -days, target: ["overview"] });
      else if (days <= 30)
        push({ id: "licenseExpiring", tone: "warn", count: days, target: ["overview"] });
    }
  }
  if (summary.unmanaged) {
    push({
      id: "unmanaged",
      tone: "warn",
      count: summary.unmanaged,
      target: ["endpoints", "unmanaged"],
    });
  }
  if (summary.signatureOutdated) {
    push({
      id: "signatureOutdated",
      tone: "warn",
      count: summary.signatureOutdated,
      target: ["endpoints", "signatureOutdated"],
    });
  }
  if (summary.scanStale) {
    push({
      id: "scanStale",
      tone: "warn",
      count: summary.scanStale,
      target: ["endpoints", "scanStale"],
    });
  }
  if (summary.unlicensed) {
    push({
      id: "unlicensed",
      tone: "warn",
      count: summary.unlicensed,
      target: ["endpoints", "unlicensed"],
    });
  }
  if (threats.incidentTotal) {
    push({
      id: "incidents",
      tone: "warn",
      count: threats.incidentTotal,
      target: ["threats", "incident"],
    });
  }
  if (summary.productOutdated) {
    push({
      id: "productOutdated",
      tone: "info",
      count: summary.productOutdated,
      target: ["endpoints", "productOutdated"],
    });
  }
  if (summary.policyPending) {
    push({
      id: "policyPending",
      tone: "info",
      count: summary.policyPending,
      target: ["endpoints", "policyPending"],
    });
  }
  if (summary.longOffline) {
    push({
      id: "longOffline",
      tone: "info",
      count: summary.longOffline,
      target: ["endpoints", "longOffline"],
    });
  }
  if (threats.quarantineTotal) {
    push({
      id: "quarantine",
      tone: "info",
      count: threats.quarantineTotal,
      target: ["threats", "quarantine"],
    });
  }
  return list;
}

/** Libellés lisibles des modules GravityZone (clés brutes de l'API). */
export function listModules(modules) {
  if (!modules || typeof modules !== "object") return [];
  return Object.entries(modules)
    .filter(([, value]) => typeof value === "boolean")
    .map(([key, enabled]) => ({ key, enabled }))
    .sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.key.localeCompare(b.key));
}

export function humanizeModuleKey(key) {
  return String(key || "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^\w/, (c) => c.toUpperCase());
}

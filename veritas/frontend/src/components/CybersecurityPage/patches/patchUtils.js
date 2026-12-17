import { fmt } from "./patchesI18n";

/** Cybersécurité › Correctifs: filters and labels (pure functions). */

export const DEVICE_STATUSES = ["vulnerable", "unsupported", "unknown", "ok"];

function norm(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function deviceSearchText(device) {
  return norm(
    [
      device.name,
      device.clientName,
      device.os?.name,
      device.os?.displayVersion,
      device.os?.version,
      device.exposure?.latestKb,
      ...(device.pending?.kbs || []),
    ].join(" "),
  );
}

/**
 * @param {Array<object>} devices fleet rows from /patches/overview
 * @param {{ q?: string, clientId?: string | number | null, status?: string | null }} filters
 */
export function filterDevices(devices, { q = "", clientId = null, status = null } = {}) {
  const needle = norm(q).trim();
  return (devices || []).filter((d) => {
    if (clientId != null && clientId !== "" && String(d.clientId) !== String(clientId))
      return false;
    if (status === "exploited") {
      if (!(d.exposure?.exploited > 0)) return false;
    } else if (status && d.exposure?.status !== status) {
      return false;
    }
    return !needle || deviceSearchText(d).includes(needle);
  });
}

/** Machines missing the fix of a CVE: same build and edition, lower revision. */
export function affectedDevicesForCve(cve, devices) {
  const fixes = Array.isArray(cve?.fixes) ? cve.fixes : [];
  return (devices || []).filter((d) => {
    const os = d.os || {};
    if (os.build == null || os.ubr == null) return false;
    return fixes.some(
      (f) => f.build === os.build && f.edition === os.edition && os.ubr < f.fixedUbr,
    );
  });
}

export function filterCves(cves, { q = "", filter = "all" } = {}) {
  const needle = norm(q).trim();
  return (cves || []).filter((c) => {
    if (filter === "exploited" && !(c.exploited || c.kev)) return false;
    if (filter === "critical" && c.severity !== "critical") return false;
    if (!needle) return true;
    return norm([c.cveId, c.title, c.impact, ...(c.kbs || [])].join(" ")).includes(needle);
  });
}

/** "KB5143579, 5135566 kb5135566" → ["KB5143579", "KB5135566"]; null when something is not a KB. */
export function parseKbList(text) {
  const parts = String(text ?? "")
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const out = [];
  for (const part of parts) {
    const m = /^(?:KB)?(\d{6,8})$/i.exec(part);
    if (!m) return null;
    const kb = `KB${m[1]}`;
    if (!out.includes(kb)) out.push(kb);
  }
  return out;
}

export function contentLabel(copy, content) {
  const c = content || {};
  if (Array.isArray(c.kbs) && c.kbs.length)
    return fmt(copy.content.kbs, { list: c.kbs.join(", ") });
  return c.scope === "all" ? copy.content.all : copy.content.security;
}

export function rebootLabel(copy, deployment) {
  if (deployment?.reboot === "scheduled") {
    return fmt(copy.reboot.scheduled, { time: deployment.rebootTime || "—" });
  }
  return copy.reboot[deployment?.reboot] || copy.reboot.never;
}

export function wavesLabel(copy, deployment) {
  const waves = Array.isArray(deployment?.waves) ? deployment.waves : [];
  if (waves.length < 2) return copy.deployments.wavesOne;
  const label = fmt(copy.deployments.wavesTwo, { h: waves[1]?.delayHours ?? 0 });
  return deployment.haltOnFailure ? `${label} · ${copy.deployments.haltOnFailure}` : label;
}

export function targetDetailLabel(copy, detail) {
  if (!detail) return "";
  return copy.targetDetail[detail] || detail;
}

export const STATUS_TONE = {
  ok: "good",
  vulnerable: "bad",
  unsupported: "warn",
  unknown: "neutral",
};

export const DEPLOYMENT_TONE = {
  scheduled: "neutral",
  running: "good",
  paused: "warn",
  completed: "good",
  cancelled: "neutral",
};

export const TARGET_TONE = {
  pending: "neutral",
  queued: "neutral",
  running: "good",
  succeeded: "good",
  partial: "warn",
  failed: "bad",
  offline: "warn",
  skipped: "neutral",
  cancelled: "neutral",
  not_needed: "good",
};

export const SEVERITY_TONE = {
  critical: "bad",
  important: "warn",
  moderate: "neutral",
  low: "neutral",
};

/** Value for <input type="datetime-local"> in the browser's time. */
export function toDateTimeLocal(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Pre-selection when the dialog opens: what the user picked, else nothing. */
export function initialTargetKeys(devices, keys) {
  const known = new Set((devices || []).map((d) => d.key));
  return new Set((keys || []).filter((k) => known.has(k)));
}

/** Body of POST /patches/deployments from the dialog state. */
export function buildDeploymentPayload(draft, { locale, timeZone } = {}) {
  const targets = [...draft.targetKeys].map((key) => {
    const [family, id] = key.split(":");
    return { family, id };
  });
  const payload = {
    name: draft.name?.trim() || "",
    scope: draft.scope === "all" ? "all" : "security",
    targets,
    reboot: draft.reboot,
    jobExpiryHours: Number(draft.jobExpiryHours) || 24,
    timeZone,
    locale,
  };
  if (draft.scope === "kbs") payload.kbs = parseKbList(draft.kbsText) || [];
  if (draft.startMode === "at" && draft.startAt)
    payload.startAt = new Date(draft.startAt).toISOString();
  if (draft.pilot) {
    payload.pilotKeys = [...draft.pilotKeys].filter((k) => draft.targetKeys.has(k));
    payload.waveDelayHours = Number(draft.waveDelayHours) || 0;
    payload.haltOnFailure = draft.haltOnFailure !== false;
  }
  if (draft.reboot === "scheduled") payload.rebootTime = draft.rebootTime;
  return payload;
}

/** First problem of the dialog, as a key of copy.modal.errors (null when it can be sent). */
export function deploymentDraftError(draft, now = Date.now()) {
  if (!draft.targetKeys.size) return "targets";
  if (draft.scope === "kbs") {
    const kbs = parseKbList(draft.kbsText);
    if (!kbs || !kbs.length) return "kbs";
  }
  if (draft.pilot) {
    const pilots = [...draft.pilotKeys].filter((k) => draft.targetKeys.has(k)).length;
    if (!pilots || pilots >= draft.targetKeys.size) return "pilot";
  }
  if (draft.startMode === "at") {
    const t = Date.parse(draft.startAt || "");
    if (!Number.isFinite(t) || t < now - 5 * 60_000) return "startAt";
  }
  if (draft.reboot === "scheduled" && !/^\d{2}:\d{2}$/.test(draft.rebootTime || ""))
    return "rebootTime";
  return null;
}

const STATUS_RANK = { vulnerable: 0, unsupported: 1, unknown: 2, ok: 3 };
const SEVERITY_RANK = { critical: 3, important: 2, moderate: 1, low: 0 };

function compareText(a, b) {
  return String(a ?? "").localeCompare(String(b ?? ""), undefined, {
    sensitivity: "base",
    numeric: true,
  });
}

function compareDefault(a, b) {
  return (
    (STATUS_RANK[a.exposure?.status] ?? 9) - (STATUS_RANK[b.exposure?.status] ?? 9) ||
    (b.exposure?.exploited || 0) - (a.exposure?.exploited || 0) ||
    (b.exposure?.critical || 0) - (a.exposure?.critical || 0) ||
    (b.exposure?.cves || 0) - (a.exposure?.cves || 0) ||
    compareText(a.name, b.name)
  );
}

/** Devices sorted for the table; "exposure" keeps the most exposed first. */
export function sortDevices(devices, sortBy = "exposure", direction = "asc") {
  const sign = direction === "desc" ? -1 : 1;
  const rows = [...(devices || [])];
  const by = {
    name: (a, b) => compareText(a.name, b.name),
    client: (a, b) => compareText(a.clientName, b.clientName) || compareText(a.name, b.name),
    windows: (a, b) =>
      (a.os?.build || 0) - (b.os?.build || 0) || (a.os?.ubr || 0) - (b.os?.ubr || 0),
    cves: (a, b) => (a.exposure?.cves || 0) - (b.exposure?.cves || 0) || compareDefault(b, a),
    pending: (a, b) =>
      (a.pending?.security || 0) - (b.pending?.security || 0) ||
      (a.pending?.total || 0) - (b.pending?.total || 0),
    scan: (a, b) =>
      (Date.parse(a.scan?.lastScanAt || "") || 0) - (Date.parse(b.scan?.lastScanAt || "") || 0),
  }[sortBy];
  rows.sort(by ? (a, b) => sign * by(a, b) || compareText(a.name, b.name) : compareDefault);
  return rows;
}

export function sortCves(cves, sortBy = "risk", direction = "asc") {
  const sign = direction === "desc" ? -1 : 1;
  const rows = [...(cves || [])];
  const by = {
    cve: (a, b) => compareText(a.cveId, b.cveId),
    severity: (a, b) => (SEVERITY_RANK[a.severity] ?? -1) - (SEVERITY_RANK[b.severity] ?? -1),
    cvss: (a, b) => (a.cvss ?? -1) - (b.cvss ?? -1),
    released: (a, b) =>
      (Date.parse(a.releasedAt || "") || 0) - (Date.parse(b.releasedAt || "") || 0),
    devices: (a, b) => (a.devices || 0) - (b.devices || 0),
  }[sortBy];
  if (by) rows.sort((a, b) => sign * by(a, b) || compareText(b.cveId, a.cveId));
  return rows;
}

/** "wave_failed:1:2" → { wave: 1, failures: 2 }. */
export function parsePausedReason(reason) {
  const m = /^wave_failed:(\d+):(\d+)$/.exec(String(reason || ""));
  return m ? { wave: Number(m[1]), failures: Number(m[2]) } : null;
}

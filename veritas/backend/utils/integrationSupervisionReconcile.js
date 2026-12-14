/**
 * Alertes du centre de supervision venant des intégrations : antivirus (Bitdefender),
 * antispam (Mailinblack), sauvegardes (HYCU / Checkmk), Microsoft 365 et UniFi.
 *
 * Chaque type se règle dans Administration › Règles d'alerte (famille = source, critère = type).
 * Les alertes se calculent sur les dernières données synchronisées de chaque entreprise ;
 * des données trop vieilles ne déclenchent rien (elles mentiraient), sauf l'alerte
 * « données pas synchronisées » si elle est active.
 *
 * Une source qui n'a pas pu être lue (API UniFi injoignable, synchro des sauvegardes en
 * échec…) ne ferme pas ses alertes ouvertes : on ne sait pas si le problème a disparu.
 */
import { pool } from "../database/db.js";
import {
  autoResolveSupervisionAlertsByQueueItemIds,
  ensureSupervisionAlertsSeen,
} from "./supervisionAlerts.js";
import {
  getSupervisionAlertRules,
  getSupervisionCriterionParameters,
  getSupervisionCriterionSeverity,
  isSupervisionCriterionEnabled,
} from "./supervisionAlertRules.js";

export const INTEGRATION_ALERT_SOURCE = "integration_reconcile";
export const INTEGRATION_QUEUE_PREFIX = "int:";
const RECONCILE_MIN_INTERVAL_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Domaine du centre par famille (onglets / icônes). */
export const INTEGRATION_DOMAIN_BY_FAMILY = {
  antivirus: "security",
  antispam: "security",
  sauvegardes: "backups",
  microsoft365: "cloud",
  unifi: "network",
};

const SOURCE_LABEL = {
  antivirus: "Antivirus",
  antispam: "Antispam",
  sauvegardes: "Sauvegarde",
  microsoft365: "Microsoft 365",
  unifi: "UniFi",
};

let lastReconcileAt = 0;
let reconcileInFlight = null;

/**
 * Derniers résultats « en direct » (UniFi, synchro des sauvegardes), remplis par le poller.
 * Une réconciliation sans appel externe (après un réglage, à l'ouverture du centre) les réutilise.
 * @type {{ unifi: null | { at: number, clients: Map<number, { ok: boolean, offline: any[] }> }, backups: { checkmk: number, hycu: number } }}
 */
const liveState = { unifi: null, backups: { checkmk: 0, hycu: 0 } };

export function setUnifiLiveSnapshot(clients) {
  liveState.unifi = { at: Date.now(), clients };
}

export function markBackupProviderSynced(provider, at = Date.now()) {
  if (provider === "checkmk" || provider === "hycu") liveState.backups[provider] = at;
}

/** Pour les tests. */
export function resetIntegrationLiveState() {
  liveState.unifi = null;
  liveState.backups = { checkmk: 0, hycu: 0 };
  lastReconcileAt = 0;
}

function slug(value, max = 60) {
  const out = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max);
  return out || "x";
}

export function buildIntegrationQueueItemId(family, clientId, criterionKey, sub = "") {
  const base = `${INTEGRATION_QUEUE_PREFIX}${family}:${slug(clientId, 20)}:${criterionKey}`;
  return sub ? `${base}:${slug(sub)}` : base;
}

/** Priorité de la règle → sévérité du centre. */
export function severityFromRule(ruleSeverity) {
  const s = String(ruleSeverity || "").toLowerCase();
  if (s === "urgent" || s === "high") return "critical";
  if (s === "low") return "info";
  return "warning";
}

function parseJson(value, fallback = {}) {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string" || !value.trim()) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function toMs(value) {
  if (!value) return NaN;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : NaN;
}

function toNumber(value) {
  if (value == null || value === "") return NaN;
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : NaN;
}

function listNames(items, max = 5) {
  const names = items.map((item) => item?.name || item?.fqdn || item?.id).filter(Boolean);
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} +${names.length - max}`;
}

function plural(n, one, many) {
  return `${n} ${n > 1 ? many : one}`;
}

/**
 * Contexte de règles pour une famille : actif, sévérité, paramètres.
 * @param {any} rules
 */
export function ruleReader(rules) {
  return {
    on: (family, key) => isSupervisionCriterionEnabled(family, key, rules),
    severity: (family, key) =>
      severityFromRule(getSupervisionCriterionSeverity(family, key, rules)),
    param: (family, key, name, fallback) => {
      const n = Number(getSupervisionCriterionParameters(family, key, rules)?.[name]);
      return Number.isFinite(n) && n > 0 ? n : fallback;
    },
  };
}

function makeItem({
  family,
  clientId,
  clientName,
  criterionKey,
  sub = "",
  severity,
  title,
  subtitle,
  raisedAt = null,
  equipmentId = null,
  extraMeta = {},
}) {
  const queueItemId = buildIntegrationQueueItemId(family, clientId, criterionKey, sub);
  return {
    id: queueItemId,
    queueItemId,
    domain: INTEGRATION_DOMAIN_BY_FAMILY[family] || "devices",
    severity,
    clientId: clientId ?? null,
    equipmentId,
    title,
    label: title,
    subtitle: [subtitle, SOURCE_LABEL[family]].filter(Boolean).join(" · "),
    raisedAt,
    meta: {
      criterionKey,
      family,
      integration: family,
      clientName: clientName || null,
      fingerprint: `${criterionKey}|${clientId}|${sub}`,
      source: INTEGRATION_ALERT_SOURCE,
      ...extraMeta,
    },
  };
}

/**
 * Données trop vieilles ? Renvoie l'alerte « pas synchronisé » éventuelle, et si le reste
 * peut être évalué.
 */
function freshness({ family, clientId, clientName, lastSync, label, r, now, sub = "" }) {
  const days = r.param(family, "integration_stale", "days", 7);
  const ms = toMs(lastSync);
  const ageDays = Number.isFinite(ms) ? (now - ms) / DAY_MS : Infinity;
  if (ageDays <= days) return { fresh: true, item: null };
  if (!r.on(family, "integration_stale")) return { fresh: false, item: null };
  const since = Number.isFinite(ms) ? `depuis ${Math.floor(ageDays)} j` : "jamais synchronisé";
  return {
    fresh: false,
    item: makeItem({
      family,
      clientId,
      clientName,
      criterionKey: "integration_stale",
      sub,
      severity: r.severity(family, "integration_stale"),
      title: `Données ${SOURCE_LABEL[family]} pas à jour`,
      subtitle: [label, since].filter(Boolean).join(" · "),
      raisedAt: Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    }),
  };
}

function licencesOverItem({ family, clientId, clientName, used, total, label, r, sub = "" }) {
  if (!r.on(family, "licences_over")) return null;
  const u = toNumber(used);
  const t = toNumber(total);
  if (!Number.isFinite(u) || !Number.isFinite(t) || t <= 0 || u <= t) return null;
  return makeItem({
    family,
    clientId,
    clientName,
    criterionKey: "licences_over",
    sub,
    severity: r.severity(family, "licences_over"),
    title: "Plus de licences utilisées qu'achetées",
    subtitle: [label, `${u} / ${t}`].filter(Boolean).join(" · "),
  });
}

// ── Antivirus ───────────────────────────────────────────────────────────────

export function evaluateAntivirusRow(row, r, now = Date.now()) {
  const family = "antivirus";
  const data = parseJson(row.data);
  const sync = parseJson(data.syncData);
  const clientId = row.client_id;
  const clientName = row.client_name;
  const label = data.companyName || data.solution || row.name || "";
  const sub = data.companyId || row.item_key || "";
  const items = [];
  const fresh = freshness({
    family,
    clientId,
    clientName,
    lastSync: sync.lastSync,
    label,
    r,
    now,
    sub,
  });
  if (fresh.item) items.push(fresh.item);
  if (!fresh.fresh) return items;

  const endpoints = Array.isArray(sync.enrichedEndpoints) ? sync.enrichedEndpoints : [];
  const summary = parseJson(sync.enrichedSummary);

  if (r.on(family, "av_threat")) {
    const infected = endpoints.filter((ep) => ep?.isInfected || ep?.malwareDetected);
    const count =
      infected.length || Number(summary.infected || 0) || Number(summary.malwareDetected || 0);
    if (count > 0) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "av_threat",
          sub,
          severity: r.severity(family, "av_threat"),
          title: `Menace détectée sur ${plural(count, "poste", "postes")}`,
          subtitle: [listNames(infected), label].filter(Boolean).join(" · "),
          extraMeta: { endpoints: infected.slice(0, 20).map((ep) => ep?.name || ep?.id) },
        }),
      );
    }
  }

  if (r.on(family, "av_outdated")) {
    const min = r.param(family, "av_outdated", "minEndpoints", 1);
    const outdated = endpoints.filter(
      (ep) =>
        ep?.isManaged !== false && (ep?.agent?.signatureOutdated || ep?.agent?.productOutdated),
    );
    if (outdated.length >= min) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "av_outdated",
          sub,
          severity: r.severity(family, "av_outdated"),
          title: `Antivirus pas à jour sur ${plural(outdated.length, "poste", "postes")}`,
          subtitle: [listNames(outdated), label].filter(Boolean).join(" · "),
        }),
      );
    }
  }

  if (r.on(family, "av_unprotected")) {
    const min = r.param(family, "av_unprotected", "minEndpoints", 1);
    const unmanaged = endpoints.filter((ep) => ep?.isManaged === false);
    if (unmanaged.length >= min) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "av_unprotected",
          sub,
          severity: r.severity(family, "av_unprotected"),
          title: `${plural(unmanaged.length, "poste non protégé", "postes non protégés")}`,
          subtitle: [listNames(unmanaged), label].filter(Boolean).join(" · "),
        }),
      );
    }
  }

  if (r.on(family, "av_policy")) {
    const notApplied = endpoints.filter(
      (ep) => ep?.isManaged !== false && ep?.policy && ep.policy.applied === false,
    );
    if (notApplied.length) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "av_policy",
          sub,
          severity: r.severity(family, "av_policy"),
          title: `Politique non appliquée sur ${plural(notApplied.length, "poste", "postes")}`,
          subtitle: [listNames(notApplied), label].filter(Boolean).join(" · "),
        }),
      );
    }
  }

  const over = licencesOverItem({
    family,
    clientId,
    clientName,
    used: data.licencesUtilisees ?? sync.license?.usedLicenses,
    total: data.licencesTotales ?? sync.license?.totalLicenses,
    label,
    r,
    sub,
  });
  if (over) items.push(over);
  return items;
}

// ── Antispam ────────────────────────────────────────────────────────────────

const ANTISPAM_OK_STATUSES = new Set(["active", "enabled", "installed", "ok", "running", "actif"]);

export function evaluateAntispamRow(row, r, now = Date.now()) {
  const family = "antispam";
  const data = parseJson(row.data);
  const sync = parseJson(data.syncData);
  const clientId = row.client_id;
  const clientName = row.client_name;
  const label = data.domain || data.customerName || data.nom || row.name || "";
  const sub = data.customerId || row.item_key || "";
  const items = [];
  const fresh = freshness({
    family,
    clientId,
    clientName,
    lastSync: sync.lastSync,
    label,
    r,
    now,
    sub,
  });
  if (fresh.item) items.push(fresh.item);
  if (!fresh.fresh) return items;

  if (r.on(family, "antispam_inactive")) {
    const status = String(sync.status || sync.customer?.status || "")
      .trim()
      .toLowerCase();
    if (status && !ANTISPAM_OK_STATUSES.has(status)) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "antispam_inactive",
          sub,
          severity: r.severity(family, "antispam_inactive"),
          title: "Protection antispam inactive",
          subtitle: [label, `statut « ${status} »`].filter(Boolean).join(" · "),
        }),
      );
    }
  }

  const over = licencesOverItem({
    family,
    clientId,
    clientName,
    used: data.licencesUtilisees,
    total: data.licencesTotales,
    label,
    r,
    sub,
  });
  if (over) items.push(over);
  return items;
}

// ── Microsoft 365 ───────────────────────────────────────────────────────────

export function evaluateMicrosoft365Row(row, r, now = Date.now()) {
  const family = "microsoft365";
  const data = parseJson(row.data);
  const clientId = row.client_id;
  const clientName = row.client_name;
  const sub = data.tenantId || row.item_key || "";
  // Les noms de ligne (« Microsoft 365 », « Office365 ») répètent la source : pas de libellé.
  const label = "";
  const items = [];
  const fresh = freshness({
    family,
    clientId,
    clientName,
    lastSync: data.lastUpdate,
    label,
    r,
    now,
    sub,
  });
  if (fresh.item) items.push(fresh.item);
  if (!fresh.fresh) return items;

  if (r.on(family, "licences_over")) {
    const licences = Array.isArray(data.licences) ? data.licences : [];
    const over = licences.filter((l) => {
      const used = toNumber(l?.utilisees);
      const total = toNumber(l?.total);
      return Number.isFinite(used) && Number.isFinite(total) && total > 0 && used > total;
    });
    if (over.length) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "licences_over",
          sub,
          severity: r.severity(family, "licences_over"),
          title: "Plus de licences utilisées qu'achetées",
          subtitle: over.map((l) => `${l.nom} ${l.utilisees}/${l.total}`).join(", "),
        }),
      );
    }
  }

  const security = parseJson(data.securityData);
  if (r.on(family, "m365_admin_mfa")) {
    const without = Number(security.adminStats?.withoutMFA);
    if (Number.isFinite(without) && without > 0) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "m365_admin_mfa",
          sub,
          severity: r.severity(family, "m365_admin_mfa"),
          title: `${plural(without, "administrateur", "administrateurs")} sans MFA`,
          subtitle: label,
        }),
      );
    }
  }

  if (r.on(family, "m365_secure_score")) {
    const threshold = r.param(family, "m365_secure_score", "percent", 40);
    const pct = Number(security.secureScore?.percentage);
    if (Number.isFinite(pct) && pct < threshold) {
      items.push(
        makeItem({
          family,
          clientId,
          clientName,
          criterionKey: "m365_secure_score",
          sub,
          severity: r.severity(family, "m365_secure_score"),
          title: `Secure Score bas (${Math.round(pct)} %)`,
          subtitle: [label, `seuil ${threshold} %`].filter(Boolean).join(" · "),
        }),
      );
    }
  }
  return items;
}

// ── Sauvegardes ────────────────────────────────────────────────────────────

/** Fournisseur d'un job : HYCU (date réelle de sauvegarde) ou Checkmk (date de création lue). */
export function backupProviderOf(row) {
  if (row.hycu_job_uuid) return "hycu";
  if (row.checkmk_service_name) return "checkmk";
  return null;
}

/**
 * Date de la dernière sauvegarde vraiment exécutée. Pour Checkmk, `last_backup_date` est la
 * date du dernier contrôle du service, pas celle de la sauvegarde : on ne garde que l'heure
 * de création lue dans la sortie du plugin (`last_backup_start`).
 */
export function lastBackupAt(row) {
  const provider = backupProviderOf(row);
  if (provider === "hycu") return row.last_backup_start || row.last_backup_date || null;
  if (provider === "checkmk") return row.last_backup_start || null;
  return null;
}

export function evaluateBackupRow(row, r, now = Date.now()) {
  const family = "sauvegardes";
  if (!r.on(family, "backup_late")) return [];
  const data = parseJson(row.data);
  if (data.actif === false || data.actif === "false" || row.is_active === false) return [];
  const at = toMs(lastBackupAt(row));
  if (!Number.isFinite(at)) return [];
  const hours = r.param(family, "backup_late", "hours", 36);
  const ageHours = (now - at) / 3600000;
  if (ageHours <= hours) return [];
  const name = data.nom || row.hycu_job_name || row.name || "Job de sauvegarde";
  const ago = ageHours >= 48 ? `${Math.floor(ageHours / 24)} j` : `${Math.floor(ageHours)} h`;
  return [
    makeItem({
      family,
      clientId: row.client_id,
      clientName: row.client_name,
      criterionKey: "backup_late",
      sub: String(row.id),
      severity: r.severity(family, "backup_late"),
      title: `Sauvegarde en retard (${ago})`,
      subtitle: name,
      raisedAt: new Date(at + hours * 3600000).toISOString(),
      extraMeta: { jobId: String(row.id), lastBackupAt: new Date(at).toISOString() },
    }),
  ];
}

// ── UniFi ──────────────────────────────────────────────────────────────────

export function evaluateUnifiClient(clientId, clientName, snapshot, r) {
  const family = "unifi";
  if (!r.on(family, "unifi_offline") || !snapshot?.ok) return [];
  return (snapshot.offline || []).map((device) =>
    makeItem({
      family,
      clientId,
      clientName,
      criterionKey: "unifi_offline",
      sub: device.mac || device.id || device.name,
      severity: r.severity(family, "unifi_offline"),
      title: `${device.kind === "console" ? "Console" : "Équipement"} UniFi hors ligne`,
      subtitle: [device.name, device.model, device.ip].filter(Boolean).join(" · "),
      extraMeta: { mac: device.mac || null, ip: device.ip || null, model: device.model || null },
    }),
  );
}

// ── Lecture des données ────────────────────────────────────────────────────

async function readModuleRows(table) {
  const result = await pool.query(
    `SELECT m.*, c.name AS client_name
     FROM ${table} m
     LEFT JOIN v_b_clients c ON c.id = m.client_id
     WHERE COALESCE(m.is_active, true) = true`,
  );
  return result.rows;
}

async function safeRows(table) {
  try {
    return { ok: true, rows: await readModuleRows(table) };
  } catch (err) {
    if (err?.code === "42P01") return { ok: true, rows: [] };
    console.warn(`[integration-alerts] ${table}:`, err?.message || err);
    return { ok: false, rows: [] };
  }
}

/** Office 365 : une ligne par tenant (les anciennes clés « Office365-… » font doublon). */
function dedupeO365(rows) {
  const byKey = new Map();
  for (const row of rows) {
    const data = parseJson(row.data);
    const key = `${row.client_id}|${data.tenantId || row.item_key}`;
    const prev = byKey.get(key);
    if (!prev || toMs(parseJson(prev.data).lastUpdate) < toMs(data.lastUpdate)) {
      byKey.set(key, row);
    }
  }
  return [...byKey.values()];
}

/**
 * Alertes voulues pour toutes les intégrations.
 * `keepPrefixes` : préfixes de file dont on ne sait rien cette fois (on ne ferme rien).
 * @param {any} rules
 * @param {{ now?: number }} [options]
 */
export async function buildDesiredIntegrationAlerts(rules, { now = Date.now() } = {}) {
  const r = ruleReader(rules);
  const desired = [];
  const keepPrefixes = [];

  const av = await safeRows("v_b_clients_m_antivirus");
  if (av.ok) for (const row of av.rows) desired.push(...evaluateAntivirusRow(row, r, now));
  else keepPrefixes.push(`${INTEGRATION_QUEUE_PREFIX}antivirus:`);

  const as = await safeRows("v_b_clients_m_antispam");
  if (as.ok) for (const row of as.rows) desired.push(...evaluateAntispamRow(row, r, now));
  else keepPrefixes.push(`${INTEGRATION_QUEUE_PREFIX}antispam:`);

  const o365 = await safeRows("v_b_clients_m_o365");
  if (o365.ok) {
    for (const row of dedupeO365(o365.rows)) desired.push(...evaluateMicrosoft365Row(row, r, now));
  } else keepPrefixes.push(`${INTEGRATION_QUEUE_PREFIX}microsoft365:`);

  // Sauvegardes : seulement les jobs dont le fournisseur a été synchronisé récemment,
  // sinon la date est vieille parce que personne n'a relancé la synchro, pas parce que la
  // sauvegarde a échoué.
  const backupsOn = r.on("sauvegardes", "backup_late");
  const saves = backupsOn ? await safeRows("v_b_clients_m_save") : { ok: true, rows: [] };
  if (saves.ok) {
    const freshWindow = 6 * 3600000;
    for (const row of saves.rows) {
      const isJob =
        String(row.item_key || "").startsWith("job-") || parseJson(row.data).type === "job";
      if (!isJob) continue;
      const provider = backupProviderOf(row);
      if (!provider) continue;
      if (now - (liveState.backups[provider] || 0) > freshWindow) {
        keepPrefixes.push(
          buildIntegrationQueueItemId("sauvegardes", row.client_id, "backup_late", String(row.id)),
        );
        continue;
      }
      desired.push(...evaluateBackupRow(row, r, now));
    }
  } else keepPrefixes.push(`${INTEGRATION_QUEUE_PREFIX}sauvegardes:`);

  // UniFi : dernier relevé du poller (aucun appel externe ici).
  const unifi = liveState.unifi;
  if (!r.on("unifi", "unifi_offline")) {
    // Règle coupée : rien à garder, les alertes UniFi ouvertes se ferment.
  } else if (!unifi) {
    keepPrefixes.push(`${INTEGRATION_QUEUE_PREFIX}unifi:`);
  } else {
    const names = new Map();
    if (unifi.clients.size) {
      const res = await pool
        .query(`SELECT id, name FROM v_b_clients WHERE id = ANY($1::int[])`, [
          [...unifi.clients.keys()].map(Number).filter(Number.isFinite),
        ])
        .catch(() => ({ rows: [] }));
      for (const row of res.rows) names.set(Number(row.id), row.name);
    }
    for (const [clientId, snapshot] of unifi.clients) {
      if (!snapshot.ok) {
        keepPrefixes.push(`${INTEGRATION_QUEUE_PREFIX}unifi:${slug(clientId, 20)}:`);
        continue;
      }
      desired.push(...evaluateUnifiClient(clientId, names.get(Number(clientId)), snapshot, r));
    }
  }

  return { desired, keepPrefixes };
}

/**
 * Le texte suit les données (« 3 postes » → « 1 poste ») : la mise à jour générique ne garde
 * que le texte le plus riche, ce qui convient aux alertes Checkmk mais pas aux compteurs.
 * @param {any[]} items
 */
async function refreshIntegrationAlertTexts(items) {
  await pool.query(
    `UPDATE v_b_supervision_alerts a
     SET title = d.title, label = d.title, subtitle = d.subtitle, updated_at = NOW()
     FROM unnest($1::text[], $2::text[], $3::text[]) AS d(qid, title, subtitle)
     WHERE a.queue_item_id = d.qid
       AND a.status = ANY($4::text[])
       AND a.deleted_at IS NULL
       AND (a.title IS DISTINCT FROM d.title OR a.subtitle IS DISTINCT FROM d.subtitle)`,
    [
      items.map((item) => item.queueItemId),
      items.map((item) => String(item.title || "").slice(0, 255)),
      items.map((item) => item.subtitle || null),
      ["open", "acked", "linked"],
    ],
  );
}

async function listOpenIntegrationQueueItemIds() {
  const result = await pool.query(
    `SELECT queue_item_id
     FROM v_b_supervision_alerts
     WHERE queue_item_id LIKE $1
       AND status = ANY($2::text[])
       AND deleted_at IS NULL`,
    [`${INTEGRATION_QUEUE_PREFIX}%`, ["open", "acked", "linked"]],
  );
  return result.rows.map((row) => String(row.queue_item_id));
}

export async function reconcileIntegrationSupervisionAlerts({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastReconcileAt < RECONCILE_MIN_INTERVAL_MS) {
    return { skipped: true, reason: "throttled" };
  }
  if (reconcileInFlight) return reconcileInFlight;

  reconcileInFlight = (async () => {
    try {
      const rules = await getSupervisionAlertRules();
      const { desired, keepPrefixes } = await buildDesiredIntegrationAlerts(rules, { now });
      const desiredIds = new Set(desired.map((item) => item.queueItemId));
      for (let i = 0; i < desired.length; i += 400) {
        await ensureSupervisionAlertsSeen(desired.slice(i, i + 400));
      }
      if (desired.length) await refreshIntegrationAlertTexts(desired);

      const openIds = await listOpenIntegrationQueueItemIds();
      const toResolve = openIds.filter(
        (id) => !desiredIds.has(id) && !keepPrefixes.some((prefix) => id.startsWith(prefix)),
      );
      let resolved = 0;
      if (toResolve.length) {
        resolved = await autoResolveSupervisionAlertsByQueueItemIds(toResolve, {
          reason: "integration_ok",
          meta: { source: INTEGRATION_ALERT_SOURCE },
        });
      }
      lastReconcileAt = Date.now();
      return { skipped: false, desired: desired.length, resolved };
    } finally {
      reconcileInFlight = null;
    }
  })();
  return reconcileInFlight;
}

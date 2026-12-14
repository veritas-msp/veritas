import { SUPERVISION_FAMILIES } from "./supervisionAlertRulesConfig";
import { alertSourceSearchText } from "./supervisionAlertProvenance";

const SUPERVISION_FAMILY_KEYS = new Set(SUPERVISION_FAMILIES.map((f) => f.key));

function joinMeta(parts, clientName = "") {
  const client = String(clientName || "")
    .trim()
    .toLowerCase();
  return (Array.isArray(parts) ? parts : [])
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .filter((part) => !client || part.toLowerCase() !== client)
    .join(" · ");
}

/** Resolve enterprise label from queue/alert/equipment payloads. */
export function resolveQueueClientName(...sources) {
  for (const source of sources) {
    if (source == null) continue;
    if (typeof source === "string" || typeof source === "number") {
      const text = String(source).trim();
      if (text) return text;
      continue;
    }
    const name = String(
      source.clientName ||
        source.client_name ||
        source.equipment?.clientName ||
        source.equipment?.client_name ||
        source.client?.name ||
        source.client?.nom ||
        source.meta?.clientName ||
        source.meta?.client_name ||
        "",
    ).trim();
    if (name) return name;
  }
  return "";
}

const SEVERITY_RANK = {
  critical: 0,
  warning: 1,
  info: 2,
};

/**
 * Corrige les titres d'alertes historiquement mangled (FR/EN mélangés, fautes d'accord).
 * Ex. « Maintenance license expirede — Since le 26/06/2026 »
 *  → « Licence de maintenance expirée depuis le 26/06/2026 »
 */
function sanitizeSupervisionAlertTitle(raw) {
  let t = String(raw || "").trim();
  if (!t) return t;
  t = t.replace(/\bexpirede\b/gi, "expirée");
  t = t.replace(/\bSince\s+le\b/g, "depuis le");
  t = t.replace(/\bMaintenance license\b/gi, "Licence de maintenance");
  t = t.replace(/\bLicence maintenance\b/gi, "Licence de maintenance");
  t = t.replace(/\bIP not set\b/gi, "IP non renseignée");
  t = t.replace(/\bNot mapped to (?:CheckMK|supervision)\b/gi, "Non mappé à une supervision");
  t = t.replace(/\bNo monitoring data\b/gi, "Sans données supervision");
  t = t.replace(/\bBattery to replace\b/gi, "Batterie à remplacer");
  t = t.replace(/\bBattery to monitor\b/gi, "Batterie à surveiller");
  // « … expirée — depuis le DATE » → « … expirée depuis le DATE »
  t = t.replace(/\s*[—–-]\s*(depuis le)\s+/gi, " $1 ");
  t = t.replace(/\s+[—–-]\s+/g, " - ");
  t = t.replace(/\s{2,}/g, " ").trim();
  if (t) t = t.charAt(0).toUpperCase() + t.slice(1);
  return t;
}

/**
 * File ops du centre = alertes persistées (réconciliées après sync CheckMK).
 */
export function buildQueueItemsFromSupervisionAlerts(alerts = [], labels = {}) {
  const fallbackName = labels.noName || "—";
  const items = (Array.isArray(alerts) ? alerts : [])
    .filter((alert) => {
      const status = String(alert?.status || "open");
      return status === "open" || status === "acked" || status === "linked";
    })
    .map((alert) => {
      const severity = String(alert.severity || "warning").toLowerCase();
      const tone = severity === "critical" ? "bad" : severity === "warning" ? "warn" : "info";
      const clientName = resolveQueueClientName(alert, alert?.meta);
      const equipmentName =
        alert?.meta?.equipmentName ||
        alert?.subtitle?.split(" · ")?.[0] ||
        alert?.meta?.hostName ||
        fallbackName;
      const hostName = alert?.meta?.hostName || null;
      const equipmentId = alert.equipmentId || null;
      const clientId = alert.clientId ?? null;
      const raisedAt = alert?.meta?.checkmkAlertAt || alert?.createdAt || alert?.lastSeenAt || null;
      const raisedMs = raisedAt ? new Date(raisedAt).getTime() : NaN;
      const title = sanitizeSupervisionAlertTitle(alert.title || alert.label || "Alerte");
      const equipment = equipmentId
        ? {
            id: equipmentId,
            dbId: equipmentId,
            clientId,
            clientName,
            name: equipmentName,
            checkmkMapping: hostName ? { checkmk_host_name: hostName, is_active: true } : null,
          }
        : null;
      const ip = alert.ip || alert.meta?.ip || null;
      if (equipment && ip) equipment.ip = ip;
      return {
        id: alert.queueItemId || alert.id,
        queueItemId: alert.queueItemId || alert.id,
        domain: alert.domain || "devices",
        severity: SEVERITY_RANK[severity] != null ? severity : "warning",
        tone,
        title,
        subtitle: alert.subtitle || joinMeta([equipmentName, hostName], clientName),
        label: sanitizeSupervisionAlertTitle(alert.label || title),
        clientId,
        clientName,
        equipmentId,
        equipment,
        ip,
        serial: alert.serial || alert.meta?.serial || null,
        mac: alert.mac || alert.meta?.mac || null,
        model: alert.model || alert.meta?.model || null,
        criterionKey: alert?.meta?.criterionKey || null,
        serviceName: alert?.meta?.serviceName || null,
        pluginOutput: alert?.meta?.pluginOutput || null,
        ticketSubject: [equipmentName, title].filter(Boolean).join(" — "),
        priority: SEVERITY_RANK[severity] ?? 9,
        // Client en période de priorité (vendanges…) : motif, consigne, date de fin.
        clientPriority: alert.clientPriority || null,
        alertAt: raisedAt,
        notifiedAt: raisedAt,
        sortTime: Number.isFinite(raisedMs) ? raisedMs : null,
        // « linked » (ancien ticket lié) = en cours, comme une alerte prise.
        workflowStatus: alert.status === "linked" ? "acked" : alert.status || "open",
        alertState: alert,
        intervention: alert.intervention || null,
        interventionId: alert.interventionId || alert.intervention?.id || null,
        recoveringSince: alert.recoveringSince || null,
        occurrences: Number(alert.occurrences) || 1,
        handledByName: alert.intervention?.assigneeName || alert.ackedByName || null,
        linkedTicketKind: alert.linkedTicketKind || null,
        linkedTicketId: alert.linkedTicketId || null,
        linkedTicketNumber: alert.linkedTicketNumber || alert.meta?.linkedTicketNumber || null,
        linkedEventId: alert.linkedEventId || null,
        lastSyncedAt: alert.lastSyncedAt || null,
        stale: Boolean(alert.stale),
        freshnessMinutes: alert.freshnessMinutes ?? null,
        muted: Boolean(alert.muted),
        muteStatus: alert.muteStatus || "active",
        mutedUntil: alert.mutedUntil || null,
        muteReason: alert.muteReason || null,
        family: alert.family || alert.meta?.family || null,
        hostName: alert.hostName || alert.meta?.hostName || null,
        checkmkSite: alert.checkmkSite || null,
        ruleEnabled: alert.ruleEnabled,
        alertId: alert.id || null,
        parentAlertId: alert.parentAlertId || null,
        parentQueueItemId: alert.parentQueueItemId || null,
        parentTitle: alert.parentTitle || null,
        childCount: Number(alert.childCount) || 0,
        mergedAt: alert.mergedAt || null,
        isMergeChild: Boolean(alert.parentAlertId),
        isMergeParent: Number(alert.childCount) > 0 && !alert.parentAlertId,
      };
    });

  const byAlertId = new Map(items.map((item) => [String(item.alertId || ""), item]));
  const mergeRootKey = (item) => {
    if (item.parentAlertId && byAlertId.has(String(item.parentAlertId))) {
      return `p:${item.parentAlertId}`;
    }
    if (item.alertId) return `p:${item.alertId}`;
    return `q:${item.queueItemId || item.id}`;
  };
  const rootSortMeta = new Map();
  for (const item of items) {
    const key = mergeRootKey(item);
    if (item.isMergeChild) continue;
    const prev = rootSortMeta.get(key);
    const sev = SEVERITY_RANK[item.severity] ?? 9;
    const time = item.sortTime ?? Number.POSITIVE_INFINITY;
    const boost = item.clientPriority ? 0 : 1;
    if (
      !prev ||
      boost < prev.boost ||
      (boost === prev.boost && (sev < prev.sev || (sev === prev.sev && time < prev.time)))
    ) {
      rootSortMeta.set(key, { boost, sev, time, priority: item.priority ?? 9 });
    }
  }
  for (const item of items) {
    const key = mergeRootKey(item);
    if (rootSortMeta.has(key)) continue;
    rootSortMeta.set(key, {
      boost: item.clientPriority ? 0 : 1,
      sev: SEVERITY_RANK[item.severity] ?? 9,
      time: item.sortTime ?? Number.POSITIVE_INFINITY,
      priority: item.priority ?? 9,
    });
  }

  return items.sort((a, b) => {
    const ka = mergeRootKey(a);
    const kb = mergeRootKey(b);
    const fallback = { boost: 1, sev: 9, time: Number.POSITIVE_INFINITY, priority: 9 };
    const ra = rootSortMeta.get(ka) || fallback;
    const rb = rootSortMeta.get(kb) || fallback;
    // Clients en période de priorité d'abord, puis sévérité, puis ancienneté.
    if (ra.boost !== rb.boost) return ra.boost - rb.boost;
    if (ra.sev !== rb.sev) return ra.sev - rb.sev;
    if (ra.time !== rb.time) return ra.time - rb.time;
    if (ka !== kb) return ka.localeCompare(kb);
    // Parent before children within the same merge group
    const aChild = a.isMergeChild ? 1 : 0;
    const bChild = b.isMergeChild ? 1 : 0;
    if (aChild !== bChild) return aChild - bChild;
    const sev = (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9);
    if (sev !== 0) return sev;
    const ta = a.sortTime ?? Number.POSITIVE_INFINITY;
    const tb = b.sortTime ?? Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta - tb;
    return (a.priority ?? 9) - (b.priority ?? 9);
  });
}

/** Texte searchable d’une alerte file / historique (titre, client, IP, hôte…). */
function buildSupervisionAlertSearchHaystack(item = {}) {
  const meta = item?.alertState?.meta || item?.meta || {};
  return [
    item.title,
    item.subtitle,
    item.label,
    item.clientName,
    item.domain,
    item.hostName,
    item.ip,
    item.serial,
    item.mac,
    item.model,
    item.equipment?.name,
    item.equipment?.ip,
    item.equipment?.clientName,
    item.equipmentId,
    item.queueItemId,
    item.alertId,
    item.criterionKey,
    item.serviceName,
    item.pluginOutput,
    item.ticketSubject,
    item.family,
    item.checkmkSite,
    item.handledByName,
    item.linkedTicketId,
    item.linkedTicketNumber,
    item.linkedTicketKind,
    item.workflowStatus,
    item.severity,
    item.note,
    meta.clientName,
    meta.equipmentName,
    meta.hostName,
    meta.serviceName,
    meta.serviceKey,
    meta.pluginOutput,
    meta.fingerprint,
    meta.ip,
    meta.serial,
    meta.mac,
    meta.model,
    // Provenance : « checkmk », « webhook », « synchronisation », « api »…
    alertSourceSearchText(item),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function matchesSupervisionAlertSearch(item, query) {
  const q = String(query || "")
    .trim()
    .toLowerCase();
  if (!q) return true;
  const hay = buildSupervisionAlertSearchHaystack(item);
  const tokens = q.split(/\s+/).filter(Boolean);
  return tokens.every((token) => hay.includes(token));
}

export function filterSupervisionQueue(
  items = [],
  { severity = "all", domain = "all", client = "", query = "", workflowStatus = "all" } = {},
) {
  const clientFilter = String(client || "")
    .trim()
    .toLowerCase();
  return items.filter((item) => {
    if (severity !== "all" && item.severity !== severity) return false;
    if (domain !== "all" && item.domain !== domain) return false;
    if (workflowStatus !== "all") {
      const status = item.workflowStatus || "open";
      if (workflowStatus === "active") {
        if (status === "closed") return false;
      } else if (status !== workflowStatus) {
        return false;
      }
    } else if ((item.workflowStatus || "open") === "closed") {
      return false;
    }
    if (clientFilter) {
      const name = String(item.clientName || "").toLowerCase();
      if (!name.includes(clientFilter) && String(item.clientId || "") !== clientFilter)
        return false;
    }
    if (item.ruleEnabled === false) return false;
    return matchesSupervisionAlertSearch(item, query);
  });
}

/**
 * Garde les alertes fusionnées sous leur alerte principale, dans la vue de cette principale.
 * Les enfants ne forment pas une ligne autonome dans l’autre onglet.
 * Une recherche qui touche un enfant ramène toute la branche.
 */
export function expandMergeBranches(
  pool = [],
  universe = [],
  triageView = "todo",
  { includeFamilyFromChild = false } = {},
) {
  const byAlertId = new Map();
  for (const item of universe) {
    if (item?.alertId) byAlertId.set(String(item.alertId), item);
  }
  const rootInView = (root) => {
    const wf = root?.workflowStatus || "open";
    if (triageView === "todo") return wf === "open";
    if (triageView === "in_progress") return wf === "acked" || wf === "linked";
    return true;
  };
  const rootIds = new Set();
  const mark = (root) => {
    if (!root || !rootInView(root)) return;
    if (root.alertId) rootIds.add(String(root.alertId));
    else rootIds.add(`row:${root.id}`);
  };
  for (const item of pool) {
    if (!item?.isMergeChild) {
      mark(item);
      continue;
    }
    if (!includeFamilyFromChild) continue;
    const parent = byAlertId.get(String(item.parentAlertId || ""));
    if (parent) mark(parent);
    else mark(item);
  }
  const out = [];
  const seen = new Set();
  const push = (item) => {
    const id = String(item?.id || "");
    if (!id || seen.has(id)) return;
    seen.add(id);
    out.push(item);
  };
  for (const item of universe) {
    if (item?.isMergeChild) {
      const parent = byAlertId.get(String(item.parentAlertId || ""));
      if (parent?.alertId && rootIds.has(String(parent.alertId))) push(item);
      else if (!parent && rootIds.has(`row:${item.id}`)) push(item);
      continue;
    }
    const key = item?.alertId ? String(item.alertId) : `row:${item?.id}`;
    if (rootIds.has(key)) push(item);
  }
  return out;
}

export function countQueueBySeverity(items = []) {
  return items.reduce(
    (acc, item) => {
      acc[item.severity] = (acc[item.severity] || 0) + 1;
      acc.total += 1;
      return acc;
    },
    {
      critical: 0,
      warning: 0,
      info: 0,
      total: 0,
    },
  );
}

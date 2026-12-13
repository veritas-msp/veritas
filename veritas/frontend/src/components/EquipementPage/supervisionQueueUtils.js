import { getEquipmentDbId } from "../../utils/equipmentIdentity";
import { fetchContacts } from "../../api/clients";
import { createTicket, fetchSupportForm } from "../../api/tickets";
import { linkSupervisionAlert } from "../../api/supervisionAlerts";
import {
  resolveTicketContentFromSupportForm,
  stringifyFormValue,
} from "../../utils/supportFormTicketContent";
import { resolveMatchingRules } from "../../utils/salesFormTargetRules";
import { serializeEquipmentInfo } from "../TicketPage/ticketEquipmentUtils";
import { SUPERVISION_FAMILIES, resolveEquipmentFamilyKey } from "./supervisionAlertRulesConfig";

function matchingTargetHasTemplate(matchingRules, key) {
  return (Array.isArray(matchingRules) ? matchingRules : []).some((rule) =>
    String(rule?.targets?.[key] || "").trim(),
  );
}

const SUPERVISION_FAMILY_KEYS = new Set(SUPERVISION_FAMILIES.map((f) => f.key));

function resolveSupervisionFamilyKey(item, equipment) {
  const familyFromMeta = String(item?.family || item?.meta?.family || "")
    .trim()
    .toLowerCase();
  if (familyFromMeta === "contrats" || String(item?.domain || "").toLowerCase() === "contracts") {
    return "contrats";
  }
  const fromType = resolveEquipmentFamilyKey(
    equipment?.type === "NAS" ? "Storage" : equipment?.type,
  );
  if (fromType) return fromType;
  if (familyFromMeta && SUPERVISION_FAMILY_KEYS.has(familyFromMeta)) return familyFromMeta;
  return null;
}

function findPrimaryContactForClient(contacts = [], clientId) {
  if (clientId == null || clientId === "") return null;
  const cid = String(clientId);
  const forClient = (Array.isArray(contacts) ? contacts : []).filter((contact) => {
    if (!contact) return false;
    if (String(contact.client_id) === cid) return true;
    const memberships = Array.isArray(contact.clients) ? contact.clients : [];
    return memberships.some((m) => String(m.client_id ?? m.id) === cid);
  });
  if (!forClient.length) return null;
  const byMembershipPrimary = forClient.find((c) =>
    (Array.isArray(c.clients) ? c.clients : []).some(
      (m) => String(m.client_id ?? m.id) === cid && m.is_primary === true,
    ),
  );
  if (byMembershipPrimary) return byMembershipPrimary;
  const byPoste = forClient.find((c) =>
    String(c.poste || "")
      .toLowerCase()
      .includes("principal"),
  );
  if (byPoste) return byPoste;
  return forClient[0];
}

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
export function sanitizeSupervisionAlertTitle(raw) {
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
export function buildSupervisionAlertSearchHaystack(item = {}) {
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

export function countQueueByWorkflow(items = []) {
  return items.reduce(
    (acc, item) => {
      const status = item.workflowStatus || "open";
      acc[status] = (acc[status] || 0) + 1;
      acc.total += 1;
      return acc;
    },
    {
      open: 0,
      acked: 0,
      linked: 0,
      closed: 0,
      total: 0,
    },
  );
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

/**
 * Prefill payload for TicketCreate when opening a Support ticket from the supervision queue.
 */
export function buildSupervisionSupportTicketPrefill(item, rules = null) {
  const equipment = item?.equipment || null;
  const clientId = item?.clientId || equipment?.clientId || null;
  const equipmentId = getEquipmentDbId(equipment) || equipment?.id || item?.equipmentId || null;
  const checkmkHost =
    equipment?.checkmkMapping?.checkmk_host_name ||
    equipment?.checkmkMapping?.checkmkHostName ||
    equipment?.checkmk_host_name ||
    item?.hostName ||
    item?.meta?.hostName ||
    null;
  const deviceName =
    equipment?.name || item?.alertState?.meta?.equipmentName || item?.meta?.equipmentName || null;
  const familyKey = resolveSupervisionFamilyKey(item, equipment);

  const lines = [];
  if (item?.title) lines.push(`Alerte : ${item.title}`);
  if (item?.severity) lines.push(`Sévérité : ${String(item.severity)}`);
  if (item?.clientName) lines.push(`Entreprise : ${item.clientName}`);
  if (deviceName) lines.push(`Périphérique : ${deviceName}`);
  if (equipment?.type) lines.push(`Type : ${equipment.type}`);
  if (item?.family || familyKey)
    lines.push(`Famille : ${equipment?.type || item?.family || familyKey}`);
  if (item?.ip || equipment?.ip) lines.push(`IP : ${item?.ip || equipment?.ip}`);
  if (checkmkHost) lines.push(`Hôte CheckMK : ${checkmkHost}`);
  if (item?.subtitle) lines.push(`Contexte : ${item.subtitle}`);
  if (item?.label && item.label !== item.title) lines.push(`Détail : ${item.label}`);
  lines.push("", "Ticket créé depuis le centre de supervision.");

  const alertSubject =
    item?.ticketSubject || [deviceName, item?.title].filter(Boolean).join(" — ") || "";
  const description = lines
    .filter((line, index, arr) => line !== "" || (index > 0 && arr[index - 1] !== ""))
    .join("\n")
    .slice(0, 5000);

  const criterionKey = String(
    item?.criterionKey || item?.meta?.criterionKey || item?.alertState?.meta?.criterionKey || "",
  ).trim();
  const rule = familyKey && criterionKey && rules ? rules?.[familyKey]?.[criterionKey] : null;
  const supportFormId = rule?.supportFormId ? String(rule.supportFormId) : null;
  const subjectFieldKey = rule?.subjectFieldKey ? String(rule.subjectFieldKey) : null;
  const descriptionFieldKey = rule?.descriptionFieldKey ? String(rule.descriptionFieldKey) : null;
  const supportFormValues = {};

  // Avec un formulaire support lié aux cibles ticket (titre / description / priorité…),
  // on ne force PAS le sujet d’alerte (« host — Critical — Filesystem… ») :
  // le template du formulaire doit primer. Le détail d’alerte reste en description de secours.
  if (!supportFormId) {
    if (subjectFieldKey && alertSubject) supportFormValues[subjectFieldKey] = alertSubject;
    if (descriptionFieldKey && description) supportFormValues[descriptionFieldKey] = description;
  } else if (descriptionFieldKey && description) {
    // Description d’alerte injectée uniquement si le formulaire n’a pas de descriptionTemplate
    // (décidé plus bas une fois le formulaire chargé). Ici on garde le contexte pour le fallback.
    supportFormValues[descriptionFieldKey] = description;
  }

  return {
    clientId,
    equipmentId,
    // Titre vide quand un formulaire est lié : le createTicket / titleTemplate du formulaire prend le relais.
    title: supportFormId ? "" : alertSubject,
    description,
    alertSubject,
    category: "monitoring",
    preferPrimaryContact: true,
    familyKey,
    criterionKey: criterionKey || null,
    rule: rule || null,
    ...(supportFormId
      ? {
          supportFormId,
          lockSupportForm: true,
          subjectFieldKey,
          descriptionFieldKey,
          supportFormValues,
          prefillSource: "supervision",
        }
      : {}),
  };
}

/**
 * One-click support ticket from a supervision alert.
 * @returns {{ ticket, alert, prefill } | { needsManual: true, prefill, reason }}
 */
export async function createSupervisionSupportTicket(item, rules = null, { link = true } = {}) {
  const prefill = buildSupervisionSupportTicketPrefill(item, rules);
  if (!prefill?.supportFormId) {
    return { needsManual: true, prefill, reason: "support_form_required" };
  }

  const form = await fetchSupportForm(prefill.supportFormId);
  if (!form || form.enabled === false) {
    return { needsManual: true, prefill, reason: "support_form_unavailable" };
  }

  const fields = Array.isArray(form.fields)
    ? form.fields.filter((field) => field?.enabled !== false)
    : [];
  const values = { ...(prefill.supportFormValues || {}) };
  const clientId = prefill.clientId;
  const equipmentId = prefill.equipmentId;
  const equipment = item?.equipment || null;
  const deviceName =
    equipment?.name || item?.alertState?.meta?.equipmentName || item?.meta?.equipmentName || null;

  for (const field of fields) {
    const key = field?.fieldKey;
    if (!key || stringifyFormValue(values[key])) continue;
    const type = String(field.fieldType || "").toLowerCase();
    if (type === "client" && clientId != null) values[key] = clientId;
    else if (type === "equipment" && equipmentId) values[key] = equipmentId;
  }

  const matchingRules = resolveMatchingRules(form.ticketTargets || {}, values);
  const hasTitleTemplate = matchingTargetHasTemplate(matchingRules, "titleTemplate");
  const hasDescriptionTemplate = matchingTargetHasTemplate(matchingRules, "descriptionTemplate");

  // Ne pas coller le sujet d’alerte dans le champ objet : le titleTemplate du formulaire s’en charge.
  const subjectKey = prefill.subjectFieldKey ? String(prefill.subjectFieldKey) : null;
  if (subjectKey && (hasTitleTemplate || prefill.supportFormId)) {
    delete values[subjectKey];
  }
  const descriptionKey = prefill.descriptionFieldKey ? String(prefill.descriptionFieldKey) : null;
  if (descriptionKey && hasDescriptionTemplate) {
    delete values[descriptionKey];
  }

  const fallbackTitle = hasTitleTemplate ? "" : String(form.label || "").trim();
  const fallbackDescription = hasDescriptionTemplate ? "" : prefill.description;

  const resolvedPreview = resolveTicketContentFromSupportForm({
    fields,
    values,
    displayValues: values,
    formLabel: form.label,
    fallbackTitle,
    fallbackDescription,
    subjectFieldKey: prefill.subjectFieldKey,
    descriptionFieldKey: prefill.descriptionFieldKey,
  });
  // Remplir description d’alerte seulement si le champ est vide ET aucun template description.
  if (
    !hasDescriptionTemplate &&
    resolvedPreview.descriptionFieldKey &&
    !stringifyFormValue(values[resolvedPreview.descriptionFieldKey]) &&
    fallbackDescription
  ) {
    values[resolvedPreview.descriptionFieldKey] = fallbackDescription;
  }

  const missingRequired = fields.filter((field) => {
    if (!field?.required || !field.fieldKey) return false;
    const type = String(field.fieldType || "").toLowerCase();
    if (type === "section" || type === "file") return false;
    // Objet / description couverts par les templates du formulaire : pas bloquants.
    if (hasTitleTemplate && subjectKey && String(field.fieldKey) === subjectKey) return false;
    if (hasDescriptionTemplate && descriptionKey && String(field.fieldKey) === descriptionKey)
      return false;
    return !stringifyFormValue(values[field.fieldKey]);
  });
  if (missingRequired.length) {
    return {
      needsManual: true,
      prefill: {
        ...prefill,
        title: fallbackTitle,
        supportFormValues: values,
        subjectFieldKey: resolvedPreview.subjectFieldKey || prefill.subjectFieldKey,
        descriptionFieldKey: resolvedPreview.descriptionFieldKey || prefill.descriptionFieldKey,
      },
      reason: "required_fields",
      missingFields: missingRequired.map((f) => f.label || f.fieldKey),
    };
  }

  let requesterContactId = null;
  if (prefill.preferPrimaryContact && clientId != null) {
    try {
      const contacts = await fetchContacts(clientId);
      const primary = findPrimaryContactForClient(contacts, clientId);
      if (primary?.id) requesterContactId = primary.id;
    } catch {
      // optional
    }
  }

  const fieldLabels = Object.fromEntries(
    fields
      .filter((field) => field?.fieldKey)
      .map((field) => [field.fieldKey, String(field.label || "").trim() || field.fieldKey]),
  );
  const displayValues = Object.fromEntries(
    Object.entries(values).map(([key, raw]) => [key, stringifyFormValue(raw)]),
  );
  const resolved = resolveTicketContentFromSupportForm({
    fields,
    values,
    displayValues,
    formLabel: form.label,
    fallbackTitle,
    fallbackDescription,
    subjectFieldKey: prefill.subjectFieldKey,
    descriptionFieldKey: prefill.descriptionFieldKey,
  });

  const supportFormData = {
    formId: form.id,
    formKey: form.key,
    formLabel: form.label,
    kind: form.kind,
    categorySlug: form.categorySlug,
    values,
    displayValues,
    fieldLabels,
  };

  const equipmentInfo = serializeEquipmentInfo({
    concerned: Boolean(equipmentId || deviceName),
    source: equipmentId ? "veritas" : "external",
    equipmentId,
    name: deviceName,
    type: equipment?.type || item?.family || "",
    clientId,
  });

  const primaryTargets = matchingRules[0]?.targets || {};
  const created = await createTicket({
    // Titre volontairement minimal : buildTicketTitle côté API applique titleTemplate.
    title: hasTitleTemplate
      ? fallbackTitle || String(form.label || "").trim() || "Ticket"
      : resolved.title,
    description: hasDescriptionTemplate ? "" : resolved.description,
    priority: primaryTargets.priority || (item?.severity === "critical" ? "high" : "normal"),
    status: primaryTargets.status || "new",
    type: supportFormData.kind || "incident",
    category: "",
    channel: "web",
    clientId: clientId || null,
    requesterUserId: null,
    requesterContactId,
    equipmentInfo,
    supportFormData,
  });

  const ticketId = created?.id || created?.ticketId || null;
  const ticketNumber = created?.ticket_number || created?.ticketNumber || created?.number || null;
  // Depuis une suite « ticket client », c'est la suite qui garde le lien vers le ticket.
  if (!link) return { ticket: created, ticketId, ticketNumber, alert: null, prefill };
  const linkResult = await linkSupervisionAlert(item, {
    linkedTicketKind: "support",
    linkedTicketId: ticketId,
    meta: {
      ...(item.alertState?.meta || item.meta || {}),
      ...(ticketNumber != null ? { linkedTicketNumber: String(ticketNumber) } : {}),
    },
  });
  const linkedAlert = linkResult?.alert || linkResult || null;
  const alertWithNumber =
    linkedAlert && ticketNumber != null && !linkedAlert.linkedTicketNumber
      ? {
          ...linkedAlert,
          linkedTicketNumber: String(ticketNumber),
          meta: {
            ...(linkedAlert.meta && typeof linkedAlert.meta === "object" ? linkedAlert.meta : {}),
            linkedTicketNumber: String(ticketNumber),
          },
        }
      : linkedAlert;

  return { ticket: created, alert: alertWithNumber, prefill };
}

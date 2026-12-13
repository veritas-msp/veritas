/**
 * Playbooks du centre de supervision : pour une alerte, les suites qu'on a le plus souvent
 * envie de lancer (tri, demande de devis, ticket client, surveillance), pré-remplies avec
 * ce que l'outil de supervision a remonté.
 *
 * Une suite suggérée = { key, kind, title, description, dueInHours }.
 * kind : task | quote | client_ticket | watch
 */

const STORAGE_RE =
  /\b(filesystem|file system|disk|disque|volume|datastore|storage|stockage|lun|df|partition|quota|nas|zfs|pool)\b|[a-z]:[\\/]/i;
const BACKUP_RE = /\b(backup|sauvegarde|veeam|hycu|snapshot|replica|réplication|replication)\b/i;
const MEMORY_RE = /\b(memory|mémoire|memoire|ram|swap|pagefile)\b/i;
const CPU_RE = /\b(cpu|processor|processeur|load)\b/i;
const CERT_RE = /\b(cert|certificate|certificat|ssl|tls)\b/i;
const UPDATE_RE = /\b(update|updates|patch|mises? à jour|windows update)\b/i;
const NETWORK_RE = /\b(interface|ping|wan|vpn|link|lien|bgp|latency|latence|packet)\b/i;

function toNumber(raw) {
  const n = Number(String(raw || "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

/**
 * Lit le taux de remplissage et la taille dans une sortie de plugin, par exemple
 * « Used: 92.31% - 461.55 GiB of 500.00 GiB » ou « 97.4% used (195 of 200 GiB) ».
 */
export function parseStorageUsage(text) {
  const out = String(text || "");
  if (!out) return null;
  const pctMatch = out.match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
  const usedPct = pctMatch ? toNumber(pctMatch[1]) : null;
  let used = null;
  let total = null;
  let unit = null;
  const full = out.match(/([\d.,]+)\s*([KMGTP]i?B)\s*(?:of|sur|\/)\s*([\d.,]+)\s*([KMGTP]i?B)/i);
  if (full) {
    used = toNumber(full[1]);
    total = toNumber(full[3]);
    unit = full[4];
  } else {
    const short = out.match(/\(?\s*([\d.,]+)\s*(?:of|sur|\/)\s*([\d.,]+)\s*([KMGTP]i?B)/i);
    if (short) {
      used = toNumber(short[1]);
      total = toNumber(short[2]);
      unit = short[3];
    }
  }
  if (usedPct == null && used == null) return null;
  const pct = usedPct ?? (used != null && total ? Math.round((used / total) * 1000) / 10 : null);
  const free = used != null && total != null ? Math.max(0, total - used) : null;
  return { usedPct: pct, used, total, free, unit };
}

function fmtSize(value, unit) {
  if (value == null) return null;
  const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${unit || ""}`.trim();
}

function contextOf(alert = {}) {
  const meta = alert.meta && typeof alert.meta === "object" ? alert.meta : {};
  const service = String(meta.serviceName || meta.serviceKey || "").trim();
  const equipment =
    String(meta.equipmentName || meta.hostName || alert.subtitle || "").trim() || "l'équipement";
  const client = String(alert.clientName || meta.clientName || "").trim();
  const output = String(meta.pluginOutput || "").trim();
  const criterion = String(meta.criterionKey || "").trim();
  const haystack = [service, alert.title, alert.label].filter(Boolean).join(" ");
  return { meta, service, equipment, client, output, criterion, haystack };
}

function storageSuggestions(ctx) {
  const usage = parseStorageUsage(ctx.output);
  const where = ctx.service ? `${ctx.service} sur ${ctx.equipment}` : ctx.equipment;
  const lines = [
    `Équipement : ${ctx.equipment}`,
    ctx.service ? `Volume : ${ctx.service}` : null,
    usage?.usedPct != null ? `Remplissage actuel : ${usage.usedPct} %` : null,
    usage?.total != null ? `Capacité : ${fmtSize(usage.total, usage.unit)}` : null,
    usage?.free != null ? `Espace libre : ${fmtSize(usage.free, usage.unit)}` : null,
    ctx.output ? `Remontée supervision : ${ctx.output}` : null,
  ].filter(Boolean);
  return [
    {
      key: "storage_cleanup",
      kind: "task",
      title: `Faire du tri sur ${where}`,
      description:
        "Identifier et supprimer les fichiers inutiles (journaux, anciens snapshots, " +
        "corbeille, fichiers temporaires).\n\n" +
        lines.join("\n"),
      dueInHours: 24,
    },
    {
      key: "storage_quote",
      kind: "quote",
      title: `Devis extension de stockage - ${ctx.equipment}`,
      description:
        `Proposer au client${ctx.client ? ` ${ctx.client}` : ""} une extension de stockage ` +
        "(disques supplémentaires ou de plus grande capacité).\n\n" +
        lines.join("\n"),
      dueInHours: 48,
    },
    {
      key: "storage_watch",
      kind: "watch",
      title: `Surveiller le remplissage de ${where}`,
      description: lines.join("\n"),
      dueInHours: 24,
    },
  ];
}

/**
 * Suites suggérées pour une alerte (et son nombre d'apparitions).
 * @param {object} alert alerte mappée (title, subtitle, clientName, meta…)
 */
export function suggestFollowupsForAlert(alert = {}) {
  const ctx = contextOf(alert);
  const out = [];
  const add = (items) => {
    for (const item of items) {
      if (!out.some((existing) => existing.key === item.key)) out.push(item);
    }
  };

  const criterion = ctx.criterion;
  if (criterion === "warranty_expired" || criterion === "warranty_soon") {
    add([
      {
        key: "warranty_quote",
        kind: "quote",
        title: `Devis extension de garantie - ${ctx.equipment}`,
        description: `Proposer le renouvellement de la garantie constructeur de ${ctx.equipment}, ou son remplacement.`,
        dueInHours: 72,
      },
    ]);
  } else if (criterion === "maintenance_expired" || criterion === "maintenance_soon") {
    add([
      {
        key: "maintenance_quote",
        kind: "quote",
        title: `Devis renouvellement de maintenance - ${ctx.equipment}`,
        description: `Proposer le renouvellement de la licence ou du contrat de maintenance de ${ctx.equipment}.`,
        dueInHours: 72,
      },
    ]);
  } else if (criterion === "battery_expired" || criterion === "battery_soon") {
    add([
      {
        key: "battery_quote",
        kind: "quote",
        title: `Devis remplacement batterie - ${ctx.equipment}`,
        description: `Proposer le remplacement des batteries de ${ctx.equipment}.`,
        dueInHours: 72,
      },
    ]);
  } else if (criterion === "no_data") {
    add([
      {
        key: "agent_check",
        kind: "task",
        title: `Vérifier l'agent de supervision - ${ctx.equipment}`,
        description:
          "La supervision ne reçoit plus de données : vérifier que l'équipement est joignable " +
          "et que l'agent tourne.",
        dueInHours: 4,
      },
    ]);
  }

  // Sources tierces (Bitdefender, UniFi, Mailinblack, OVH) : critères posés par
  // utils/integrationAlerts/*.
  if (criterion === "antivirus_threat") {
    add([
      {
        key: "av_isolate_scan",
        kind: "task",
        title: `Isoler et analyser - ${ctx.equipment}`,
        description:
          "Isoler le poste du réseau si besoin, lancer une analyse complète depuis GravityZone, " +
          "vérifier la quarantaine et l'origine de la menace.\n" +
          (ctx.output ? `Remontée : ${ctx.output}` : ""),
        dueInHours: 2,
      },
      {
        key: "av_client",
        kind: "client_ticket",
        title: `Prévenir le client : menace sur ${ctx.equipment}`,
        description: "",
        dueInHours: null,
      },
    ]);
  } else if (criterion === "antivirus_outdated" || criterion === "antivirus_offline") {
    add([
      {
        key: "av_agent_check",
        kind: "task",
        title: `Remettre à jour l'agent Bitdefender - ${ctx.equipment}`,
        description:
          "Vérifier que le poste est allumé et joignable, forcer la mise à jour des signatures " +
          "ou réinstaller l'agent.",
        dueInHours: 24,
      },
      {
        key: "av_watch",
        kind: "watch",
        title: `Vérifier la remontée GravityZone - ${ctx.equipment}`,
        description: "",
        dueInHours: 24,
      },
    ]);
  } else if (criterion === "license_expiring" || criterion === "license_overuse") {
    add([
      {
        key: "license_quote",
        kind: "quote",
        title:
          criterion === "license_overuse"
            ? `Devis licences supplémentaires - ${ctx.equipment}`
            : `Devis renouvellement de licence - ${ctx.equipment}`,
        description:
          `${ctx.client ? `Client : ${ctx.client}\n` : ""}` +
          `${ctx.service}\n${ctx.output}`.trim(),
        dueInHours: 72,
      },
    ]);
  } else if (criterion === "domain_expiring") {
    add([
      {
        key: "domain_renew",
        kind: "task",
        title: `Renouveler le domaine ${ctx.equipment}`,
        description:
          "Renouveler le domaine chez OVH (ou activer le renouvellement automatique) et " +
          `vérifier le moyen de paiement.\n${ctx.output}`,
        dueInHours: 48,
      },
      {
        key: "domain_quote",
        kind: "quote",
        title: `Devis renouvellement du domaine ${ctx.equipment}`,
        description: `${ctx.client ? `Client : ${ctx.client}\n` : ""}${ctx.output}`,
        dueInHours: 72,
      },
    ]);
  } else if (criterion === "antispam_down") {
    add([
      {
        key: "antispam_check",
        kind: "task",
        title: `Rétablir la protection Mailinblack - ${ctx.equipment}`,
        description: `Vérifier le contrat et la configuration MX du client.\n${ctx.output}`,
        dueInHours: 4,
      },
    ]);
  }

  const hostDown =
    ctx.meta.serviceKey === "__host_down__" ||
    criterion === "device_offline" ||
    /host\s*down/i.test(ctx.haystack || "");
  if (hostDown) {
    add([
      {
        key: "host_down_check",
        kind: "task",
        title: `Vérifier alimentation et réseau - ${ctx.equipment}`,
        description: `${ctx.equipment} ne répond plus. Vérifier l'alimentation, le réseau et l'état de l'hôte.`,
        dueInHours: 2,
      },
      {
        key: "host_down_client",
        kind: "client_ticket",
        title: `Prévenir le client : ${ctx.equipment} injoignable`,
        description: "",
        dueInHours: null,
      },
    ]);
  }

  const hay = `${ctx.haystack} ${ctx.output}`;
  if (STORAGE_RE.test(ctx.haystack) || (/\bused\b/i.test(ctx.output) && /%/.test(ctx.output))) {
    if (!MEMORY_RE.test(ctx.haystack)) add(storageSuggestions(ctx));
  }
  if (BACKUP_RE.test(hay)) {
    add([
      {
        key: "backup_rerun",
        kind: "task",
        title: `Relancer la sauvegarde - ${ctx.equipment}`,
        description: ctx.output ? `Remontée supervision : ${ctx.output}` : "",
        dueInHours: 4,
      },
      {
        key: "backup_watch",
        kind: "watch",
        title: `Vérifier la prochaine sauvegarde - ${ctx.equipment}`,
        description: "",
        dueInHours: 24,
      },
    ]);
  }
  if (MEMORY_RE.test(ctx.haystack)) {
    add([
      {
        key: "memory_watch",
        kind: "watch",
        title: `Surveiller la mémoire - ${ctx.equipment}`,
        description: ctx.output ? `Remontée supervision : ${ctx.output}` : "",
        dueInHours: 24,
      },
      {
        key: "memory_quote",
        kind: "quote",
        title: `Devis extension mémoire - ${ctx.equipment}`,
        description: `Proposer au client une extension de mémoire pour ${ctx.equipment}.${ctx.output ? `\n\nRemontée supervision : ${ctx.output}` : ""}`,
        dueInHours: 72,
      },
    ]);
  }
  if (CPU_RE.test(ctx.haystack)) {
    add([
      {
        key: "cpu_watch",
        kind: "watch",
        title: `Surveiller la charge CPU - ${ctx.equipment}`,
        description: ctx.output ? `Remontée supervision : ${ctx.output}` : "",
        dueInHours: 24,
      },
    ]);
  }
  if (CERT_RE.test(ctx.haystack)) {
    add([
      {
        key: "cert_renew",
        kind: "task",
        title: `Renouveler le certificat - ${ctx.service || ctx.equipment}`,
        description: ctx.output ? `Remontée supervision : ${ctx.output}` : "",
        dueInHours: 48,
      },
    ]);
  }
  if (UPDATE_RE.test(ctx.haystack)) {
    add([
      {
        key: "updates_plan",
        kind: "task",
        title: `Planifier les mises à jour - ${ctx.equipment}`,
        description: ctx.output ? `Remontée supervision : ${ctx.output}` : "",
        dueInHours: 72,
      },
    ]);
  }
  if (NETWORK_RE.test(ctx.haystack) && !hostDown) {
    add([
      {
        key: "network_watch",
        kind: "watch",
        title: `Surveiller le lien - ${ctx.service || ctx.equipment}`,
        description: ctx.output ? `Remontée supervision : ${ctx.output}` : "",
        dueInHours: 24,
      },
    ]);
  }

  const occurrences = Number(alert.occurrences) || 1;
  if (occurrences >= 3) {
    add([
      {
        key: "root_cause",
        kind: "task",
        title: `Traiter la cause de fond (alerte revenue ${occurrences} fois)`,
        description: `${alert.title || "Cette alerte"} revient régulièrement sur ${ctx.equipment}.`,
        dueInHours: 72,
      },
    ]);
  }

  // Toujours disponible : prévenir le client.
  add([
    {
      key: "client_ticket",
      kind: "client_ticket",
      title: `Informer le client - ${alert.title || ctx.equipment}`,
      description: "",
      dueInHours: null,
    },
  ]);
  return out;
}

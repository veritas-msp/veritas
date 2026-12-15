/**
 * Provenance d'une alerte du centre de supervision : l'outil qui l'a levée (Checkmk,
 * Proxmox, Bitdefender… ou Veritas lui-même) et le canal par lequel elle est arrivée
 * (webhook, synchronisation, API, règle d'inventaire, agent RMM).
 *
 * L'outil se lit dans le préfixe de `queueItemId` (posé par chaque synchro côté serveur),
 * le canal dans `meta.channel` quand le serveur l'a noté (Checkmk : webhook ou synchro),
 * sinon il découle de l'outil.
 */

/** Outils connus : nom de marque, logo (glyphe Iconify ou image), couleur de la tuile. */
export const ALERT_SOURCE_TOOLS = {
  checkmk: { name: "Checkmk", icon: "simple-icons:checkmk", color: "#15d1a0" },
  proxmox: { name: "Proxmox VE", icon: "simple-icons:proxmox", color: "#e57000" },
  hyperv: { name: "Hyper-V", icon: "mdi:microsoft-windows", color: "#0078d4" },
  aws: { name: "AWS", icon: "simple-icons:amazonwebservices", color: "#232f3e" },
  azure: { name: "Azure", icon: "mdi:microsoft-azure", color: "#0089d6" },
  bitdefender: { name: "Bitdefender", icon: "simple-icons:bitdefender", color: "#ed1c24" },
  hycu: { name: "HYCU", image: "hycu.png", color: "#4f1f8f" },
  unifi: { name: "UniFi", icon: "simple-icons:ubiquiti", color: "#0559c9" },
  mailinblack: { name: "Mailinblack", image: "mailinblack.png", color: "#111111" },
  ovh: { name: "OVHcloud", icon: "simple-icons:ovh", color: "#123f6d" },
  veritas: { name: "Veritas", veritas: true },
};

export const ALERT_SOURCE_CHANNELS = ["webhook", "sync", "api", "inventory", "agent", "test"];

/** Préfixe de `queueItemId` → outil et canal par défaut. */
const PREFIX_SOURCES = [
  ["mk:", "checkmk", "sync"],
  ["pve:", "proxmox", "sync"],
  ["virt:", null, "sync"],
  ["bd:", "bitdefender", "api"],
  ["hycu:", "hycu", "api"],
  ["unifi:", "unifi", "api"],
  ["mib:", "mailinblack", "api"],
  ["ovh:", "ovh", "api"],
  ["life:", "veritas", "inventory"],
  ["rmm-", "veritas", "agent"],
  // « Lancer une alerte test » du centre : elle ne vient d'aucun outil.
  ["test:demo:", "veritas", "test"],
];

const VIRT_TOOLS = new Set(["hyperv", "aws", "azure"]);

/**
 * `{ tool, channel }` d'une alerte (ligne de la file, alerte de l'historique ou du serveur).
 * `channel` vaut `null` quand on ne sait pas par où l'alerte est arrivée.
 */
export function resolveAlertSource(alert) {
  const state = alert?.alertState || alert || {};
  const queueItemId = String(alert?.queueItemId || state.queueItemId || "");
  const meta = (state.meta && typeof state.meta === "object" ? state.meta : null) || {};
  const domain = String(alert?.domain || state.domain || "").toLowerCase();
  const declared = String(meta.channel || "").toLowerCase();
  const channelOverride = ALERT_SOURCE_CHANNELS.includes(declared) ? declared : null;

  const match = PREFIX_SOURCES.find(([prefix]) => queueItemId.startsWith(prefix));
  if (match) {
    const [, tool, channel] = match;
    if (tool) return { tool, channel: channelOverride || channel };
    const provider = String(meta.source || meta.provider || "").toLowerCase();
    return {
      tool: VIRT_TOOLS.has(provider) ? provider : "hyperv",
      channel: channelOverride || channel,
    };
  }
  if (domain === "rmm") return { tool: "veritas", channel: "agent" };
  return { tool: "veritas", channel: channelOverride };
}

/**
 * Provenances réglables dans Règles d'alerte › Par provenance (même liste que le serveur),
 * avec les outils dont elles montrent le logo. Les alertes de Veritas sans outil
 * (échéances, alerte test) n'en dépendent pas.
 */
export const ALERT_SOURCE_RULES = [
  { key: "checkmk", tools: ["checkmk"] },
  { key: "proxmox", tools: ["proxmox"] },
  { key: "virt", tools: ["hyperv", "aws", "azure"] },
  { key: "bitdefender", tools: ["bitdefender"] },
  { key: "unifi", tools: ["unifi"] },
  { key: "hycu", tools: ["hycu"] },
  { key: "mailinblack", tools: ["mailinblack"] },
  { key: "ovh", tools: ["ovh"] },
  { key: "rmm", tools: ["veritas"] },
];

/** Réglage « Par provenance » dont dépend une alerte, ou null (alerte de Veritas). */
export function alertSourceRuleKey(alert) {
  const { tool, channel } = resolveAlertSource(alert);
  if (tool === "veritas") return channel === "agent" ? "rmm" : null;
  if (VIRT_TOOLS.has(tool)) return "virt";
  return ALERT_SOURCE_RULES.some((rule) => rule.key === tool) ? tool : null;
}

const COPY = {
  fr: {
    column: "Provenance",
    channels: {
      webhook: "Webhook",
      sync: "Synchronisation",
      api: "API",
      inventory: "Inventaire",
      agent: "Agent RMM",
      test: "Test",
    },
    hints: {
      webhook: "{tool} a prévenu Veritas par webhook",
      sync: "Relevée par la synchronisation {tool}",
      api: "Relevée par Veritas via l'API {tool}",
      inventory: "Règle d'inventaire Veritas (garantie, maintenance, batterie)",
      agent: "Signalée par l'agent RMM Veritas",
      test: "Alerte de test lancée depuis ce centre de supervision",
      none: "Levée par Veritas",
    },
  },
  en: {
    column: "Source",
    channels: {
      webhook: "Webhook",
      sync: "Sync",
      api: "API",
      inventory: "Inventory",
      agent: "RMM agent",
      test: "Test",
    },
    hints: {
      webhook: "{tool} notified Veritas through a webhook",
      sync: "Picked up by the {tool} sync",
      api: "Read by Veritas through the {tool} API",
      inventory: "Veritas inventory rule (warranty, maintenance, battery)",
      agent: "Reported by the Veritas RMM agent",
      test: "Test alert triggered from this supervision centre",
      none: "Raised by Veritas",
    },
  },
  de: {
    column: "Quelle",
    channels: {
      webhook: "Webhook",
      sync: "Synchronisierung",
      api: "API",
      inventory: "Inventar",
      agent: "RMM-Agent",
      test: "Test",
    },
    hints: {
      webhook: "{tool} hat Veritas per Webhook benachrichtigt",
      sync: "Von der {tool}-Synchronisierung erkannt",
      api: "Von Veritas über die {tool}-API gelesen",
      inventory: "Veritas-Inventarregel (Garantie, Wartung, Batterie)",
      agent: "Vom Veritas-RMM-Agenten gemeldet",
      test: "Testalarm, ausgelöst in dieser Überwachungszentrale",
      none: "Von Veritas ausgelöst",
    },
  },
  it: {
    column: "Origine",
    channels: {
      webhook: "Webhook",
      sync: "Sincronizzazione",
      api: "API",
      inventory: "Inventario",
      agent: "Agente RMM",
      test: "Test",
    },
    hints: {
      webhook: "{tool} ha avvisato Veritas tramite webhook",
      sync: "Rilevato dalla sincronizzazione {tool}",
      api: "Letto da Veritas tramite l'API {tool}",
      inventory: "Regola d'inventario Veritas (garanzia, manutenzione, batteria)",
      agent: "Segnalato dall'agente RMM Veritas",
      test: "Allarme di prova avviato da questo centro di supervisione",
      none: "Generato da Veritas",
    },
  },
  es: {
    column: "Origen",
    channels: {
      webhook: "Webhook",
      sync: "Sincronización",
      api: "API",
      inventory: "Inventario",
      agent: "Agente RMM",
      test: "Prueba",
    },
    hints: {
      webhook: "{tool} avisó a Veritas por webhook",
      sync: "Detectada por la sincronización de {tool}",
      api: "Leída por Veritas mediante la API de {tool}",
      inventory: "Regla de inventario de Veritas (garantía, mantenimiento, batería)",
      agent: "Notificada por el agente RMM de Veritas",
      test: "Alerta de prueba lanzada desde este centro de supervisión",
      none: "Generada por Veritas",
    },
  },
};

export function getAlertSourceCopy(locale) {
  return COPY[locale] || COPY.fr;
}

/** Libellés affichés : nom de l'outil, canal, phrase d'aide (survol, lecteur d'écran). */
export function describeAlertSource(alert, locale) {
  const copy = getAlertSourceCopy(locale);
  const { tool, channel } = resolveAlertSource(alert);
  const meta = ALERT_SOURCE_TOOLS[tool] || ALERT_SOURCE_TOOLS.veritas;
  const channelLabel = channel ? copy.channels[channel] || null : null;
  const hint = String(copy.hints[channel || "none"] || copy.hints.none).replace(
    "{tool}",
    meta.name,
  );
  return { tool, channel, toolName: meta.name, channelLabel, hint, meta };
}

/**
 * Texte cherchable (recherche de la file) : « checkmk webhook », « bitdefender api »…
 * Le canal y figure dans toutes les langues, la recherche ne dépend pas de la langue choisie.
 */
export function alertSourceSearchText(alert) {
  const { tool, channel } = resolveAlertSource(alert);
  const toolName = (ALERT_SOURCE_TOOLS[tool] || ALERT_SOURCE_TOOLS.veritas).name;
  const channelLabels = channel ? Object.values(COPY).map((copy) => copy.channels[channel]) : [];
  return [...new Set([tool, toolName, channel, ...channelLabels].filter(Boolean))].join(" ");
}

/**
 * Familles de matériel qu'on peut relier à un hôte Checkmk, et la table qui stocke
 * le mapping de chacune. Source unique pour la route de mapping, la synchro et
 * l'évaluation des alertes : ajouter une famille ici suffit à la rendre mappable.
 */
export const CHECKMK_MAPPING_TABLES = Object.freeze({
  servers: "v_b_clients_m_servers",
  stockage: "v_b_clients_m_stockage",
  firewall: "v_b_clients_m_firewall",
  switch: "v_b_clients_m_switch",
  wifi: "v_b_clients_m_wifi",
  alimentation: "v_b_clients_m_alimentation",
  routeur: "v_b_clients_m_routeur",
  toip: "v_b_clients_m_toip",
  internet: "v_b_clients_m_internet",
  ordinateurs: "v_b_clients_m_ordinateurs",
  // Familles personnalisées (projecteurs, caméras…) : une seule table, ligne repérée par son id.
  custom: "v_b_clients_m_custom_equipment",
  // Jobs de sauvegarde reliés à un service Checkmk (synchronisés à part, cf. saveJobsSync).
  save: "v_b_clients_m_save",
});

/** Tables parcourues par la synchro de flotte : tout le matériel, sans les jobs de sauvegarde. */
export const CHECKMK_EQUIPMENT_SYNC_TABLES = Object.freeze(
  Object.fromEntries(
    Object.entries(CHECKMK_MAPPING_TABLES).filter(([family]) => family !== "save"),
  ),
);

const FAMILY_ALIASES = Object.freeze({
  server: "servers",
  serveurs: "servers",
  nas: "stockage",
  storage: "stockage",
  firewalls: "firewall",
  "bornes-wifi": "wifi",
  bornewifi: "wifi",
  ordinateur: "ordinateurs",
  computers: "ordinateurs",
  laptop: "ordinateurs",
  portables: "ordinateurs",
  sauvegarde: "save",
  backup: "save",
});

/** Familles du mapping qui ont des colonnes checkmk_* (ajoutées par le patch 20261213). */
export const CHECKMK_COLUMNS_PATCH_TABLES = Object.freeze([
  "v_b_clients_m_ordinateurs",
  "v_b_clients_m_internet",
  "v_b_clients_m_custom_equipment",
]);

/** Clé canonique de la famille (`servers`, `ordinateurs`, `custom`…) ou null si non mappable. */
export function resolveCheckmkMappingFamily(family) {
  const key = String(family || "")
    .trim()
    .toLowerCase();
  if (!key) return null;
  if (CHECKMK_MAPPING_TABLES[key]) return key;
  const alias = FAMILY_ALIASES[key];
  return alias && CHECKMK_MAPPING_TABLES[alias] ? alias : null;
}

export function resolveCheckmkMappingTable(family) {
  const key = resolveCheckmkMappingFamily(family);
  return key ? CHECKMK_MAPPING_TABLES[key] : null;
}

export function isCheckmkMappableFamily(family) {
  return resolveCheckmkMappingFamily(family) !== null;
}

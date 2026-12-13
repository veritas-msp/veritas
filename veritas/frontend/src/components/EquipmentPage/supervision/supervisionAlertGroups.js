/**
 * Regroupement de la file d'alertes par équipement.
 *
 * Un même problème sur une machine déclenche souvent plusieurs alertes (agent, découverte,
 * service…). La file les présente sous une seule ligne d'équipement, dépliable, placée au
 * rang de sa première alerte dans le tri en cours (la plus récente, la plus grave…).
 */

const SEVERITY_RANK = { critical: 0, warning: 1, info: 2 };

/** Clé d'équipement d'une alerte, ou null si elle n'est rattachée à aucune machine. */
export function equipmentGroupKey(item) {
  const id = item?.equipmentId || item?.equipment?.id || item?.alertState?.equipmentId || null;
  if (id != null && String(id).trim()) return `eq:${String(id).trim().toLowerCase()}`;
  const host = item?.hostName || item?.alertState?.meta?.hostName || null;
  if (host && String(host).trim()) return `host:${String(host).trim().toLowerCase()}`;
  return null;
}

/**
 * Blocs de fusion : une alerte principale suivie de ses alertes fusionnées (déjà rangées
 * ainsi par le tri). Un bloc ne se coupe jamais.
 */
function mergeBlocks(items) {
  const blocks = [];
  for (const item of items) {
    const last = blocks[blocks.length - 1];
    const continues =
      item?.isMergeChild &&
      last &&
      String(item.parentAlertId || "") === String(last[0]?.alertId || "");
    if (continues) last.push(item);
    else blocks.push([item]);
  }
  return blocks;
}

/**
 * Entrées de la file, dans l'ordre du tri :
 * - `{ kind: "group", key, items }` quand un équipement a au moins deux alertes ;
 * - `{ kind: "single", key, items }` sinon (une alerte et ses éventuelles fusionnées).
 */
export function buildEquipmentEntries(sortedItems = []) {
  const blocks = mergeBlocks(Array.isArray(sortedItems) ? sortedItems : []);
  const entries = [];
  const byKey = new Map();
  for (const block of blocks) {
    const key = equipmentGroupKey(block[0]);
    const existing = key ? byKey.get(key) : null;
    if (existing) {
      existing.items.push(...block);
      existing.blocks += 1;
      continue;
    }
    const entry = { key, items: [...block], blocks: 1 };
    entries.push(entry);
    if (key) byKey.set(key, entry);
  }
  return entries.map(({ key, items, blocks: count }) => ({
    kind: count >= 2 ? "group" : "single",
    key,
    items,
  }));
}

/** Pages d'entrées : un groupe compte pour une ligne et n'est jamais coupé. */
export function chunkEntries(entries = [], pageSize = 25) {
  const size = Math.max(1, Number(pageSize) || 25);
  const pages = [];
  for (let i = 0; i < entries.length; i += size) pages.push(entries.slice(i, i + size));
  return pages.length ? pages : [[]];
}

/** Résumé d'un groupe pour sa ligne : pire sévérité, nombre, ancienneté, intervenants. */
export function summarizeGroup(items = [], { isMine = () => false } = {}) {
  const list = items.filter((item) => item && !item.__leaving && !item.isMergeChild);
  const worst = list.reduce(
    (best, item) =>
      (SEVERITY_RANK[item.severity] ?? 9) < (SEVERITY_RANK[best?.severity] ?? 9) ? item : best,
    list[0] || null,
  );
  const owners = new Map();
  for (const item of list) {
    const name = item.handledByName || item.alertState?.ackedByName || null;
    if (name && !owners.has(name)) owners.set(name, isMine(item));
  }
  return {
    lead: list[0] || items[0] || null,
    worst,
    count: list.length,
    open: list.filter((item) => (item.workflowStatus || "open") === "open").length,
    owners: [...owners.entries()].map(([name, mine]) => ({ name, mine })),
  };
}

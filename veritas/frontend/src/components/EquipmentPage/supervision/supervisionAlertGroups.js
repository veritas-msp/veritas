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

/**
 * À partir de combien de lignes une entreprise est repliée sur une seule : panne de site,
 * coupure réseau ou électrique, où chaque équipement remonterait sa propre alerte.
 */
export const CLIENT_GROUP_MIN_ROWS = 3;

/** Clé d'entreprise d'une alerte, ou null si elle n'est rattachée à aucune entreprise. */
export function clientGroupKey(item) {
  const id = item?.clientId ?? item?.equipment?.clientId ?? item?.alertState?.clientId ?? null;
  if (id != null && String(id).trim()) return `client:${String(id).trim().toLowerCase()}`;
  const name = item?.clientName || null;
  if (name && String(name).trim()) return `clientname:${String(name).trim().toLowerCase()}`;
  return null;
}

/**
 * Familles réseau, de la plus en amont à la plus en aval : quand l'une d'elles tombe, les
 * équipements derrière elle ne répondent plus non plus.
 */
const UPSTREAM_FAMILIES = ["internet", "routeur", "firewall", "switch", "wifi"];

function familyOf(item) {
  return String(item?.family || item?.alertState?.meta?.family || "")
    .trim()
    .toLowerCase();
}

function raisedMs(item) {
  const raw =
    item?.notifiedAt ||
    item?.alertAt ||
    item?.alertState?.meta?.checkmkAlertAt ||
    item?.alertState?.createdAt;
  if (raw == null || raw === "") return 0;
  const ms = typeof raw === "number" ? raw : new Date(raw).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Hôte injoignable : « down » (il ne répond plus), « unreachable » (Checkmk : un équipement
 * en amont est tombé, celui-ci n'est plus joignable derrière lui), sinon null.
 */
export function hostOutageState(item) {
  const meta = item?.alertState?.meta || {};
  const isHostAlert =
    meta.serviceKey === "__host_down__" ||
    item?.criterionKey === "device_offline" ||
    /^host\s*down$/i.test(String(item?.serviceName || meta.serviceName || "").trim());
  if (!isHostAlert) return null;
  const output = String(item?.pluginOutput || meta.pluginOutput || "").toUpperCase();
  return output.includes("UNREACH") ? "unreachable" : "down";
}

/**
 * Panne d'une entreprise : nombre d'hôtes hors ligne et injoignables, et la cause probable —
 * un équipement réseau (accès Internet, routeur, firewall, switch, borne) hors ligne, le plus
 * en amont ; à défaut, le seul hôte hors ligne quand d'autres sont injoignables derrière lui
 * (un hyperviseur et ses machines virtuelles, par exemple).
 */
export function analyzeOutage(items = []) {
  const live = items.filter((item) => item && !item.__leaving && !item.isMergeChild);
  const down = live.filter((item) => hostOutageState(item) === "down");
  const unreachable = live.filter((item) => hostOutageState(item) === "unreachable").length;
  const rank = (item) => {
    const index = UPSTREAM_FAMILIES.indexOf(familyOf(item));
    return index < 0 ? UPSTREAM_FAMILIES.length : index;
  };
  const upstream = down
    .filter((item) => rank(item) < UPSTREAM_FAMILIES.length)
    .sort((a, b) => rank(a) - rank(b) || raisedMs(a) - raisedMs(b));
  const cause = upstream[0] || (unreachable > 0 && down.length === 1 ? down[0] : null);
  return { cause, down: down.length, unreachable };
}

/**
 * Entrées de la file, dans l'ordre du tri : celles de buildEquipmentEntries, sauf pour une
 * entreprise qui en compte au moins `minRows` — elle passe sur une seule entrée
 * `{ kind: "client", key, items, entries }`, au rang de sa première, la cause probable en
 * tête de ses lignes. Le regroupement ne dure que le temps de la panne : sous le seuil,
 * les lignes de l'entreprise reprennent leur place.
 */
export function buildQueueEntries(
  sortedItems = [],
  { groupClients = true, minRows = CLIENT_GROUP_MIN_ROWS } = {},
) {
  const equipmentEntries = buildEquipmentEntries(sortedItems);
  if (!groupClients) return equipmentEntries;
  const threshold = Math.max(2, Number(minRows) || CLIENT_GROUP_MIN_ROWS);
  const byClient = new Map();
  for (const entry of equipmentEntries) {
    const key = clientGroupKey(entry.items[0]);
    if (!key) continue;
    if (!byClient.has(key)) byClient.set(key, []);
    byClient.get(key).push(entry);
  }
  const out = [];
  const placed = new Set();
  for (const entry of equipmentEntries) {
    const key = clientGroupKey(entry.items[0]);
    const members = key ? byClient.get(key) : null;
    if (!members || members.length < threshold) {
      out.push(entry);
      continue;
    }
    if (placed.has(key)) continue;
    placed.add(key);
    const { cause } = analyzeOutage(members.flatMap((member) => member.items));
    const causeIndex = cause ? members.findIndex((member) => member.items.includes(cause)) : -1;
    const ordered =
      causeIndex > 0
        ? [members[causeIndex], ...members.filter((_, index) => index !== causeIndex)]
        : members;
    out.push({
      kind: "client",
      key,
      entries: ordered,
      items: ordered.flatMap((member) => member.items),
    });
  }
  return out;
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

/** Résumé d'une entreprise repliée : celui d'un groupe, ses équipements et sa panne. */
export function summarizeClient(items = [], options = {}) {
  const summary = summarizeGroup(items, options);
  const live = items.filter((item) => item && !item.__leaving && !item.isMergeChild);
  const devices = new Set(live.map((item) => equipmentGroupKey(item)).filter(Boolean)).size;
  return { ...summary, devices, ...analyzeOutage(live) };
}

/**
 * Pair Checkmk hosts with Veritas equipment that is not mapped yet.
 *
 * Signals (each one is a reason shown to the user):
 * - ip      same address on both sides (weak alone across clients: private ranges repeat)
 * - name    host name or alias equals the equipment name once normalised
 * - partial one name contains the other (4+ characters)
 * - client  the client's name appears in the host's folder path or name
 *
 * Pairs are chosen greedily, best score first, one host per equipment and vice versa.
 * A host whose two best candidates tie is left out: it needs a human.
 */

const WEIGHTS = { ip: 40, name: 45, partial: 20, client: 30 };
export const SUGGESTION_MIN_SCORE = 40;
export const SUGGESTION_HIGH_SCORE = 70;

export function normalizeName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\.(local|lan|corp|intra|internal)$/i, "")
    .replace(/[^a-z0-9]+/g, "");
}

export function normalizeIp(value) {
  const text = String(value || "").trim();
  const match = text.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return text.toLowerCase() || "";
  return match
    .slice(1)
    .map((part) => String(Number(part)))
    .join(".");
}

const CLIENT_STOPWORDS = new Set([
  "sas",
  "sarl",
  "sa",
  "eurl",
  "sci",
  "inc",
  "ltd",
  "gmbh",
  "les",
  "the",
]);

function clientTokens(clientName) {
  return String(clientName || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !CLIENT_STOPWORDS.has(token));
}

/** Score one host against one equipment. */
export function scorePair(host, equipment) {
  const reasons = [];
  let score = 0;
  const hostIp = normalizeIp(host.ip);
  const eqIp = normalizeIp(equipment.ip);
  if (hostIp && eqIp && hostIp === eqIp) {
    score += WEIGHTS.ip;
    reasons.push("ip");
  }
  const eqName = normalizeName(equipment.name);
  const hostNames = [normalizeName(host.hostName), normalizeName(host.alias)].filter(Boolean);
  if (eqName) {
    if (hostNames.includes(eqName)) {
      score += WEIGHTS.name;
      reasons.push("name");
    } else if (
      eqName.length >= 4 &&
      hostNames.some((name) => name.length >= 4 && (name.includes(eqName) || eqName.includes(name)))
    ) {
      score += WEIGHTS.partial;
      reasons.push("partial");
    }
  }
  const tokens = clientTokens(equipment.clientName);
  if (tokens.length) {
    const haystack = normalizeName(
      `${host.folder || ""} ${host.hostName || ""} ${host.alias || ""}`,
    );
    if (tokens.some((token) => haystack.includes(token))) {
      score += WEIGHTS.client;
      reasons.push("client");
    }
  }
  return { score, reasons };
}

/**
 * Same threshold everywhere a suggestion is shown (bulk assistant and equipment card).
 * An IP alone is only trusted inside one client: private ranges repeat between clients.
 */
export function isAcceptedPair(score, reasons, scopedToOneClient = false) {
  if (score < SUGGESTION_MIN_SCORE) return false;
  const ipOnly = reasons.length === 1 && reasons[0] === "ip";
  return scopedToOneClient || !ipOnly;
}

export function confidenceOf(score) {
  return score >= SUGGESTION_HIGH_SCORE ? "high" : "medium";
}

/**
 * Best hosts for one equipment (equipment card), with the same scoring and threshold as the
 * bulk assistant. Hosts already mapped to another equipment are never suggested; they are
 * returned in `mappedHosts` so the full list can show where they are used.
 *
 * @param {{ hosts?: Array<{hostName:string, alias?:string|null, ip?:string|null, folder?:string|null, site?:string|null}>,
 *           equipment?: Array<{equipmentId:string, clientId:number|string, clientName?:string|null, family:string, name:string, ip?:string|null, hostName?:string|null}>,
 *           target: {family:string, equipmentId:string},
 *           limit?: number }} input
 */
export function rankHostsForEquipment({ hosts = [], equipment = [], target, limit = 6 }) {
  const isTarget = (eq) =>
    eq.family === target?.family && String(eq.equipmentId) === String(target?.equipmentId);
  const current = equipment.find(isTarget) || null;
  /** @type {Record<string, {equipmentId:string, equipmentName:string, clientId:number|string, clientName:string|null, family:string}>} */
  const mappedHosts = {};
  for (const eq of equipment) {
    if (!eq.hostName || isTarget(eq)) continue;
    mappedHosts[String(eq.hostName).toLowerCase()] = {
      equipmentId: eq.equipmentId,
      equipmentName: eq.name,
      clientId: eq.clientId,
      clientName: eq.clientName || null,
      family: eq.family,
    };
  }
  if (!current) return { candidates: [], mappedHosts };
  const candidates = hosts
    .filter((host) => !mappedHosts[String(host.hostName).toLowerCase()])
    .map((host) => ({ host, ...scorePair(host, current) }))
    .filter(({ score, reasons }) => isAcceptedPair(score, reasons))
    .sort((a, b) => b.score - a.score || a.host.hostName.localeCompare(b.host.hostName))
    .slice(0, limit)
    .map(({ host, score, reasons }) => ({
      hostName: host.hostName,
      hostAlias: host.alias || null,
      hostIp: host.ip || null,
      folder: host.folder || null,
      site: host.site || null,
      score,
      confidence: confidenceOf(score),
      reasons,
    }));
  return { candidates, mappedHosts };
}

/**
 * @param {{ hosts: Array<{hostName:string, alias?:string, ip?:string, folder?:string, site?:string}>,
 *           equipment: Array<{equipmentId:string, clientId:number|string, clientName?:string, family:string, name:string, ip?:string, hostName?:string|null}>,
 *           clientId?: number|string|null }} input
 */
export function suggestCheckmkMappings({ hosts = [], equipment = [], clientId = null }) {
  const mappedHostKeys = new Set(
    equipment.filter((eq) => eq.hostName).map((eq) => String(eq.hostName).toLowerCase()),
  );
  const freeHosts = hosts.filter(
    (host) => !mappedHostKeys.has(String(host.hostName).toLowerCase()),
  );
  const freeEquipment = equipment.filter(
    (eq) => !eq.hostName && (clientId == null || String(eq.clientId) === String(clientId)),
  );

  const pairs = [];
  const bestByHost = new Map();
  for (const host of freeHosts) {
    for (const eq of freeEquipment) {
      const { score, reasons } = scorePair(host, eq);
      if (!isAcceptedPair(score, reasons, clientId != null)) continue;
      pairs.push({ host, eq, score, reasons });
      const scores = bestByHost.get(host.hostName) || [];
      scores.push(score);
      bestByHost.set(host.hostName, scores);
    }
  }

  const ambiguous = new Set();
  for (const [hostName, scores] of bestByHost) {
    const sorted = [...scores].sort((a, b) => b - a);
    if (sorted.length > 1 && sorted[0] === sorted[1]) ambiguous.add(hostName);
  }

  pairs.sort((a, b) => b.score - a.score || a.host.hostName.localeCompare(b.host.hostName));
  const usedHosts = new Set();
  const usedEquipment = new Set();
  const suggestions = [];
  for (const pair of pairs) {
    const eqKey = `${pair.eq.family}:${pair.eq.equipmentId}`;
    if (ambiguous.has(pair.host.hostName)) continue;
    if (usedHosts.has(pair.host.hostName) || usedEquipment.has(eqKey)) continue;
    usedHosts.add(pair.host.hostName);
    usedEquipment.add(eqKey);
    suggestions.push({
      hostName: pair.host.hostName,
      hostAlias: pair.host.alias || null,
      hostIp: pair.host.ip || null,
      folder: pair.host.folder || null,
      site: pair.host.site || null,
      clientId: pair.eq.clientId,
      clientName: pair.eq.clientName || null,
      family: pair.eq.family,
      equipmentId: pair.eq.equipmentId,
      equipmentName: pair.eq.name,
      equipmentIp: pair.eq.ip || null,
      score: pair.score,
      confidence: confidenceOf(pair.score),
      reasons: pair.reasons,
    });
  }

  const suggestedHosts = new Set(suggestions.map((s) => s.hostName));
  return {
    suggestions,
    unmappedHosts: freeHosts
      .filter((host) => !suggestedHosts.has(host.hostName))
      .map((host) => ({
        hostName: host.hostName,
        alias: host.alias || null,
        ip: host.ip || null,
        folder: host.folder || null,
        ambiguous: ambiguous.has(host.hostName),
      })),
    stats: {
      hosts: hosts.length,
      mappedHosts: hosts.length - freeHosts.length,
      unmappedHosts: freeHosts.length,
      unmappedEquipment: freeEquipment.length,
      suggestions: suggestions.length,
    },
  };
}

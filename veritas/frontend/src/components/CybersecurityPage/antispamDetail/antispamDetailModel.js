/**
 * Modèle de la page détail antispam (Mailinblack) : fonctions pures, sans React.
 * Le backend renvoie des libellés anglais bruts ("Protected", "Waiting"…) ou les valeurs
 * de l'API amont : tout est ramené ici à des clés stables, traduites par la page.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
export const EXPIRING_SOON_DAYS = 30;

function text(value) {
  if (value == null) return "";
  return String(value).trim();
}

function lower(value) {
  return text(value).toLowerCase();
}

function sectionItems(dashboard, key) {
  const items = dashboard?.sections?.[key]?.items;
  return Array.isArray(items) ? items : [];
}

function sectionTotal(dashboard, key) {
  const section = dashboard?.sections?.[key];
  const items = sectionItems(dashboard, key);
  const total = Number(section?.total);
  return Number.isFinite(total) && total >= items.length ? total : items.length;
}

function toNumber(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Date tolérante : ISO, timestamp en secondes ou millisecondes, "AAAA-MM-JJ". */
export function parseLooseDate(value) {
  if (value == null || value === "") return null;
  if (typeof value === "object") {
    return parseLooseDate(value.date || value.value || value.expiration || null);
  }
  if (typeof value === "number" || /^\d+$/.test(String(value).trim())) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    const ms = n < 1e12 ? n * 1000 : n;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const raw = String(value).trim();
  const fr = raw.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const d = fr ? new Date(Number(fr[3]), Number(fr[2]) - 1, Number(fr[1])) : new Date(raw);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export function daysUntilDate(iso, now = Date.now()) {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  return Math.ceil((ms - now) / DAY_MS);
}

function domainOf(email) {
  const value = text(email);
  const at = value.lastIndexOf("@");
  return at > 0 ? value.slice(at + 1).toLowerCase() : "";
}

function flag(value) {
  if (value === true || value === false) return value;
  const key = lower(value);
  if (["yes", "true", "1", "oui", "enabled", "on"].includes(key)) return true;
  if (["no", "false", "0", "non", "disabled", "off"].includes(key)) return false;
  return null;
}

/* ---------- Correspondance des libellés ---------- */

export function mapUserStatus(raw) {
  const key = lower(raw);
  if (!key) return "unknown";
  if (/(disab|inacti|suspend|désact|desact|lock|bloqu|deleted|supprim)/.test(key))
    return "disabled";
  if (/(unprotect|non prot)/.test(key)) return "active";
  if (/(protect|activ|enabled|ok|valid)/.test(key)) return "active";
  return "unknown";
}

/** Protégé : drapeau explicite d'abord, puis libellé "Protected" / "Unprotected". */
export function mapUserProtection(item) {
  if (item?.protected === true) return true;
  if (item?.protected === false) return false;
  const key = lower(item?.status);
  if (/(unprotect|non prot)/.test(key)) return false;
  if (/protect/.test(key)) return true;
  return null;
}

export function mapUserRole(raw) {
  const key = lower(raw);
  if (!key) return "user";
  if (/admin/.test(key)) return "admin";
  if (/(manager|gestionn|supervis)/.test(key)) return "manager";
  if (/(^user$|utilisateur|member|membre|standard|^users?\b)/.test(key)) return "user";
  return "other";
}

export function mapSenderStatus(item) {
  if (item?.authorized === true) return "authorized";
  if (item?.authorized === false) return "banned";
  const key = lower(item?.status);
  if (/(ban|block|bloqu|black|deny|refus|reject)/.test(key)) return "banned";
  if (/(author|allow|white|trust|accept|autoris|approv)/.test(key)) return "authorized";
  return "unknown";
}

export function mapSpoolStatus(raw) {
  const key = lower(raw);
  if (!key) return "unknown";
  if (/(quarant|block|bloqu|spam|virus|reject|refus|ban)/.test(key)) return "quarantined";
  if (/(wait|attente|pending|hold|queue|defer|retenu)/.test(key)) return "waiting";
  if (/(process|deliver|délivr|deliv|sent|envoy|trait|releas|accept|allow|ok)/.test(key)) {
    return "processed";
  }
  return "other";
}

export function mapDomainStatus(raw) {
  const key = lower(raw);
  if (!key) return "unknown";
  if (
    /(invalid|error|erreur|fail|échec|echec|expired|expiré|inactive|inactif|disab|suspend)/.test(
      key,
    )
  ) {
    return "error";
  }
  if (/(pending|attente|wait|progress|cours|verif.*req)/.test(key)) return "pending";
  if (/(valid|ok|active|actif|verified|vérifi|enabled|configured)/.test(key)) return "valid";
  return "other";
}

/** MX : "OK" / "Invalid" (drapeau backend) ou liste brute d'enregistrements. */
export function mapMx(raw) {
  const value = text(raw);
  if (!value) return { state: "unknown", records: "" };
  const key = value.toLowerCase();
  if (key === "ok" || key === "valid" || key === "true") return { state: "ok", records: "" };
  if (key === "invalid" || key === "ko" || key === "false" || key === "error") {
    return { state: "invalid", records: "" };
  }
  return { state: /mailinblack|mib/i.test(value) ? "ok" : "listed", records: value };
}

/** Catégorie de message : clé connue, sinon null (la valeur amont est alors affichée telle quelle). */
export function mapSpoolCategory(raw) {
  const key = lower(raw);
  if (!key) return null;
  if (/(phish|hame)/.test(key)) return "phishing";
  if (/(virus|malware|ransom|trojan|threat|menace)/.test(key)) return "malware";
  if (/(newsletter|marketing|bulk|promo|advert|pub)/.test(key)) return "newsletter";
  if (/(spam|junk|indésir|indesir)/.test(key)) return "spam";
  if (/(legit|clean|sain|ham|safe|valid)/.test(key)) return "clean";
  if (/(unknown|inconnu|unverif|non vérif|non verif)/.test(key)) return "unknown";
  return null;
}

export function mapEmailType(raw) {
  const key = lower(raw);
  if (!key) return null;
  if (/(alias|secondary|secondaire)/.test(key)) return "alias";
  if (/(primary|main|principal)/.test(key)) return "primary";
  if (/(forward|redirect|transfert|redirection)/.test(key)) return "forward";
  if (/(group|distribution|list|liste)/.test(key)) return "group";
  if (/(shared|partag)/.test(key)) return "shared";
  return null;
}

export function mapCustomerStatus(raw) {
  const key = lower(raw);
  if (!key) return "unknown";
  if (/(suspend|expired|expir|inacti|disab|cancel|resil|résil|terminat|closed)/.test(key)) {
    return "inactive";
  }
  if (/(active|actif|valid|ok|enabled|running|protected|trial|essai)/.test(key)) return "active";
  return "other";
}

/* ---------- Lignes ---------- */

export function buildUserRows(dashboard) {
  const aliases = new Map();
  for (const email of sectionItems(dashboard, "emails")) {
    const owner = lower(email.userId) || "";
    if (!owner) continue;
    aliases.set(owner, (aliases.get(owner) || 0) + 1);
  }
  return sectionItems(dashboard, "users").map((item, index) => {
    const email = text(item.email);
    const name =
      text(item.name) ||
      [text(item.firstName), text(item.lastName)].filter(Boolean).join(" ") ||
      email ||
      "—";
    const status = mapUserStatus(item.status);
    const protectedState = mapUserProtection(item);
    const disabled = status === "disabled";
    const isProtected = protectedState === true;
    return {
      id: text(item.id) || email || `user-${index}`,
      name,
      email,
      firstName: text(item.firstName),
      lastName: text(item.lastName),
      role: mapUserRole(item.role),
      roleLabel: text(item.role),
      status,
      protectedState,
      isProtected,
      unprotected: protectedState === false && !disabled,
      disabled,
      disabledProtected: disabled && isProtected,
      lastLogin: parseLooseDate(item.lastLogin),
      aliasCount: aliases.get(lower(item.id)) || aliases.get(email.toLowerCase()) || 0,
    };
  });
}

export function buildDomainRows(dashboard, now = Date.now()) {
  return sectionItems(dashboard, "domains").map((item, index) => {
    const name = text(item.name) || "—";
    const mx = mapMx(item.mx);
    const expiration = parseLooseDate(item.expiration);
    const days = daysUntilDate(expiration, now);
    const status = mapDomainStatus(item.status);
    return {
      id: text(item.id) || name || `domain-${index}`,
      name,
      status,
      statusLabel: text(item.status),
      mx: mx.state,
      mxRecords: mx.records,
      expiration,
      daysLeft: days,
      expired: days != null && days < 0,
      expiringSoon: days != null && days >= 0 && days <= EXPIRING_SOON_DAYS,
      autoRenew: flag(item.autoRenew),
      dnsManaged: flag(item.dnsManaged),
      issue: mx.state === "invalid" || status === "error" || (days != null && days < 0),
    };
  });
}

export function buildSpoolRows(dashboard) {
  return sectionItems(dashboard, "spools").map((item, index) => {
    const status = mapSpoolStatus(item.status);
    return {
      id: text(item.id) || `spool-${index}`,
      subject: text(item.subject) || "—",
      sender: text(item.sender),
      recipient: text(item.recipient),
      status,
      statusLabel: text(item.status),
      category: text(item.category),
      categoryKey: mapSpoolCategory(item.category),
      threat: text(item.threat),
      score: toNumber(item.score),
      size: toNumber(item.size),
      receivedAt: parseLooseDate(item.receivedAt),
    };
  });
}

export function buildSenderRows(dashboard) {
  return sectionItems(dashboard, "senders").map((item, index) => {
    const email = text(item.email);
    return {
      id: text(item.id) || email || `sender-${index}`,
      email: email || text(item.domain) || "—",
      domain: text(item.domain) || domainOf(email),
      status: mapSenderStatus(item),
      statusLabel: text(item.status),
      lastSeen: parseLooseDate(item.lastSeen),
    };
  });
}

export function buildEmailRows(dashboard) {
  return sectionItems(dashboard, "emails").map((item, index) => ({
    id: text(item.id) || text(item.email) || `email-${index}`,
    email: text(item.email) || "—",
    type: text(item.type),
    typeKey: flag(item.primary) === true ? "primary" : mapEmailType(item.type),
    domain: text(item.domain) || domainOf(item.email),
    primary: flag(item.primary) === true,
    userId: lower(item.userId),
    status: text(item.status),
  }));
}

export function buildServerRows(dashboard) {
  return sectionItems(dashboard, "servers").map((item, index) => ({
    id: text(item.id) || text(item.name) || `server-${index}`,
    name: text(item.name) || text(item.ip) || "—",
    ip: text(item.ip),
    type: text(item.type),
    domain: text(item.domain),
    status: mapDomainStatus(item.status),
    statusLabel: text(item.status),
  }));
}

/** Licences : résumé du dashboard, contrat, lignes, puis valeurs de la solution persistée. */
export function resolveLicenses(item, dashboard, now = Date.now()) {
  const section = dashboard?.sections?.licenses || {};
  const summary = section.summary || {};
  const contract = section.contract || {};
  const total =
    toNumber(summary.total) ?? toNumber(contract.total) ?? toNumber(item?.licencesTotales);
  const used =
    toNumber(summary.used) ?? toNumber(contract.used) ?? toNumber(item?.licencesUtilisees);
  const contractExpiration =
    parseLooseDate(contract.expiration) ||
    parseLooseDate(dashboard?.sections?.customer?.data?.expiration) ||
    parseLooseDate(item?.expiration);
  const items = (Array.isArray(section.items) ? section.items : []).map((row, index) => ({
    id: text(row.id) || `license-${index}`,
    product: text(row.product) || "Protect",
    total: toNumber(row.total),
    used: toNumber(row.used),
    expiration: parseLooseDate(row.expiration),
    status: mapCustomerStatus(row.status),
    statusLabel: text(row.status),
  }));
  return {
    total,
    used,
    available: total != null && used != null ? Math.max(0, total - used) : null,
    usage: total ? Math.round(((used || 0) / total) * 1000) / 10 : null,
    contractExpiration,
    contractDays: daysUntilDate(contractExpiration, now),
    contractStatus: mapCustomerStatus(contract.status),
    contractStatusLabel: text(contract.status),
    items,
  };
}

export function resolveCustomer(item, dashboard) {
  const data = dashboard?.sections?.customer?.data || item?.syncData?.customer || null;
  return {
    id: text(data?.id) || text(item?.customerId),
    name: text(data?.name) || text(item?.customerName),
    domain: text(data?.domain) || text(item?.domain),
    status: mapCustomerStatus(data?.status),
    statusLabel: text(data?.status),
    expiration: parseLooseDate(data?.expiration) || parseLooseDate(item?.expiration),
  };
}

export function summarize({ users, domains, spools, senders, dashboard }) {
  const count = (list, predicate) => list.filter(predicate).length;
  const activeUsers = users.filter((u) => !u.disabled);
  const knownProtection = activeUsers.filter((u) => u.protectedState != null);
  const protectedCount = count(activeUsers, (u) => u.isProtected);
  const coverageBase = knownProtection.length ? knownProtection.length : 0;
  return {
    users: users.length,
    usersTotal: sectionTotal(dashboard, "users"),
    activeUsers: activeUsers.length,
    protectedUsers: protectedCount,
    unprotectedUsers: count(users, (u) => u.unprotected),
    disabledUsers: count(users, (u) => u.disabled),
    disabledProtected: count(users, (u) => u.disabledProtected),
    admins: count(users, (u) => u.role === "admin"),
    coverage: coverageBase ? Math.round((protectedCount / coverageBase) * 1000) / 10 : null,
    domains: domains.length,
    domainsMxOk: count(domains, (d) => d.mx === "ok"),
    domainsMxInvalid: count(domains, (d) => d.mx === "invalid"),
    domainsError: count(domains, (d) => d.status === "error"),
    domainsExpired: count(domains, (d) => d.expired),
    domainsExpiring: count(domains, (d) => d.expiringSoon),
    spools: spools.length,
    spoolsTotal: sectionTotal(dashboard, "spools"),
    quarantined: count(spools, (s) => s.status === "quarantined"),
    waiting: count(spools, (s) => s.status === "waiting"),
    processed: count(spools, (s) => s.status === "processed"),
    senders: senders.length,
    authorized: count(senders, (s) => s.status === "authorized"),
    banned: count(senders, (s) => s.status === "banned"),
  };
}

function groupCount(rows, keyFn) {
  const map = new Map();
  for (const row of rows) {
    const key = keyFn(row);
    if (!key) continue;
    map.set(key, (map.get(key) || 0) + 1);
  }
  return [...map.entries()].map(([key, value]) => ({ key, label: key, value }));
}

export function buildDistributions({ users, spools }) {
  return {
    spoolStatus: groupCount(spools, (s) => s.status),
    spoolCategory: groupCount(spools, (s) => s.categoryKey || s.category || null),
    userRole: groupCount(users, (u) => u.role),
  };
}

/**
 * Points d'attention ordonnés par gravité ; chaque entrée porte une cible [onglet, filtre].
 */
export function buildInsights({ summary, licenses, customer }, now = Date.now()) {
  const list = [];
  const push = (entry) => list.push(entry);
  const contractDays = licenses.contractDays ?? daysUntilDate(customer?.expiration, now);
  if (contractDays != null && contractDays < 0) {
    push({ id: "contractExpired", tone: "danger", count: -contractDays, target: ["config"] });
  }
  if (summary.domainsMxInvalid) {
    push({
      id: "mxInvalid",
      tone: "danger",
      count: summary.domainsMxInvalid,
      target: ["domains", "mxInvalid"],
    });
  }
  if (summary.domainsExpired) {
    push({
      id: "domainsExpired",
      tone: "danger",
      count: summary.domainsExpired,
      target: ["domains", "expired"],
    });
  }
  if (licenses.total != null && licenses.used != null && licenses.total > 0) {
    if (licenses.used > licenses.total) {
      push({
        id: "licenseOver",
        tone: "danger",
        count: licenses.used - licenses.total,
        target: ["config"],
      });
    } else if (licenses.used / licenses.total >= 0.9) {
      push({ id: "licenseNearFull", tone: "warn", count: licenses.available, target: ["config"] });
    }
  }
  if (summary.unprotectedUsers) {
    push({
      id: "unprotected",
      tone: "warn",
      count: summary.unprotectedUsers,
      target: ["users", "unprotected"],
    });
  }
  if (contractDays != null && contractDays >= 0 && contractDays <= EXPIRING_SOON_DAYS) {
    push({ id: "contractExpiring", tone: "warn", count: contractDays, target: ["config"] });
  }
  if (summary.domainsExpiring) {
    push({
      id: "domainsExpiring",
      tone: "warn",
      count: summary.domainsExpiring,
      target: ["domains", "expiring"],
    });
  }
  if (summary.domainsError) {
    push({
      id: "domainsError",
      tone: "warn",
      count: summary.domainsError,
      target: ["domains", "error"],
    });
  }
  if (summary.waiting) {
    push({ id: "waiting", tone: "warn", count: summary.waiting, target: ["spools", "waiting"] });
  }
  if (summary.disabledProtected) {
    push({
      id: "disabledProtected",
      tone: "info",
      count: summary.disabledProtected,
      target: ["users", "disabledProtected"],
    });
  }
  if (summary.quarantined) {
    push({
      id: "quarantined",
      tone: "info",
      count: summary.quarantined,
      target: ["spools", "quarantined"],
    });
  }
  if (summary.banned) {
    push({ id: "banned", tone: "info", count: summary.banned, target: ["senders", "banned"] });
  }
  return list;
}

export function formatBytes(value, locale = "fr") {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return "";
  const units = locale === "en" ? ["B", "KB", "MB", "GB"] : ["o", "Ko", "Mo", "Go"];
  let size = n;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

function eventFamily(type) {
  return String(type || "").split("_")[0];
}

/**
 * Le journal est diffé contre le dernier dashboard *enregistré* : après un rechargement de page,
 * les mêmes changements seraient détectés à nouveau. On écarte un événement si le dernier
 * événement connu pour le même sujet est déjà du même type (et, pour les licences, du même message).
 */
export function dropRepeatedEvents(previousLog, nextLog) {
  const previous = Array.isArray(previousLog) ? previousLog : [];
  const known = new Set(previous.map((event) => event.id));
  const latest = new Map();
  for (const event of previous) {
    const key = `${eventFamily(event.type)}:${event.subjectId}`;
    const current = latest.get(key);
    if (!current || String(event.at).localeCompare(String(current.at)) > 0) latest.set(key, event);
  }
  let addedCount = 0;
  const eventLog = (Array.isArray(nextLog) ? nextLog : []).filter((event) => {
    if (known.has(event.id)) return true;
    const last = latest.get(`${eventFamily(event.type)}:${event.subjectId}`);
    const repeated =
      last &&
      last.type === event.type &&
      (event.type !== "license_changed" || last.message === event.message);
    if (repeated) return false;
    addedCount += 1;
    return true;
  });
  return { eventLog, addedCount };
}

/** "Licences mises à jour : 12 / 20" → "12 / 20" (le message backend est en français). */
export function licenseChangeDetail(message) {
  const match = String(message || "").match(/(\S+\s*\/\s*\S+)\s*$/);
  return match ? match[1] : "";
}

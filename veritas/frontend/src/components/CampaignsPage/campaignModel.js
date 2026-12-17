/**
 * Campagnes MFA côté interface : métadonnées d'affichage et calculs de présentation.
 * Les règles métier (périmètre, niveaux, comparaison) sont calculées par l'API.
 */

export const STATUS_ORDER = ["active", "suspendue", "en_preparation", "inactive"];

export const STATUS_META = {
  en_preparation: { tone: "accent", icon: "mdi:clipboard-text-clock-outline" },
  active: { tone: "good", icon: "mdi:play-circle-outline" },
  suspendue: { tone: "warn", icon: "mdi:pause-circle-outline" },
  inactive: { tone: null, icon: "mdi:flag-checkered" },
};

export const LEVEL_ORDER = ["phishingResistant", "app", "phone", "other", "none"];

export const LEVEL_META = {
  phishingResistant: { tone: "good", icon: "mdi:shield-key-outline" },
  app: { tone: "good", icon: "mdi:cellphone-key" },
  phone: { tone: "warn", icon: "mdi:message-processing-outline" },
  other: { tone: "warn", icon: "mdi:shield-half-full" },
  none: { tone: "danger", icon: "mdi:shield-off-outline" },
};

export const METHOD_ORDER = [
  "authenticator",
  "authenticatorPasswordless",
  "fido2",
  "windowsHello",
  "platformCredential",
  "softwareOath",
  "hardwareOath",
  "external",
  "phone",
  "email",
  "temporaryAccessPass",
];

export const METHOD_META = {
  authenticator: { icon: "mdi:cellphone-check", level: "app" },
  authenticatorPasswordless: { icon: "mdi:cellphone-lock", level: "app" },
  softwareOath: { icon: "mdi:numeric", level: "app" },
  hardwareOath: { icon: "mdi:key-chain", level: "app" },
  fido2: { icon: "mdi:usb-flash-drive-outline", level: "phishingResistant" },
  windowsHello: { icon: "mdi:face-recognition", level: "phishingResistant" },
  platformCredential: { icon: "mdi:apple", level: "phishingResistant" },
  external: { icon: "mdi:puzzle-outline", level: "app" },
  phone: { icon: "mdi:message-text-outline", level: "phone" },
  email: { icon: "mdi:email-outline", level: null },
  temporaryAccessPass: { icon: "mdi:timer-sand", level: null },
};

/** Méthodes proposées dans le cadrage (ordre d'affichage). */
export const ALLOWED_METHOD_CHOICES = [
  "authenticator",
  "fido2",
  "windowsHello",
  "softwareOath",
  "hardwareOath",
  "phone",
];

export const OUTCOME_ORDER = [
  "pending",
  "regressed",
  "enrolled",
  "upgraded",
  "alreadyCovered",
  "outOfScope",
  "left",
];

export const OUTCOME_META = {
  enrolled: { tone: "good", icon: "mdi:account-check-outline" },
  upgraded: { tone: "good", icon: "mdi:arrow-up-bold-circle-outline" },
  alreadyCovered: { tone: null, icon: "mdi:shield-check-outline" },
  regressed: { tone: "danger", icon: "mdi:arrow-down-bold-circle-outline" },
  pending: { tone: "warn", icon: "mdi:account-clock-outline" },
  outOfScope: { tone: null, icon: "mdi:account-cancel-outline" },
  left: { tone: null, icon: "mdi:account-remove-outline" },
};

export const ENFORCEMENT_MODES = ["securityDefaults", "conditionalAccess", "perUser", "undecided"];
export const ENFORCEMENT_ICONS = {
  securityDefaults: "mdi:shield-star-outline",
  conditionalAccess: "mdi:shield-lock-outline",
  perUser: "mdi:account-key-outline",
  undecided: "mdi:help-circle-outline",
};
export const STRENGTHS = ["mfa", "passwordless", "phishingResistant"];
export const EXCLUSION_REASONS = [
  "breakGlass",
  "service",
  "shared",
  "leaving",
  "external",
  "other",
];

export const EVENT_META = {
  created: { icon: "mdi:plus-circle-outline", tone: null },
  updated: { icon: "mdi:tune-variant", tone: null },
  diagnostic: { icon: "mdi:stethoscope", tone: "accent" },
  launched: { icon: "mdi:rocket-launch-outline", tone: "good" },
  synced: { icon: "mdi:sync", tone: null },
  sync_failed: { icon: "mdi:sync-alert", tone: "danger" },
  paused: { icon: "mdi:pause-circle-outline", tone: "warn" },
  resumed: { icon: "mdi:play-circle-outline", tone: "good" },
  finished: { icon: "mdi:flag-checkered", tone: "good" },
  reopened: { icon: "mdi:restore", tone: "warn" },
  reset: { icon: "mdi:backup-restore", tone: "warn" },
  excluded: { icon: "mdi:account-cancel-outline", tone: "warn" },
  included: { icon: "mdi:account-check-outline", tone: null },
  communication: { icon: "mdi:email-fast-outline", tone: "accent" },
  step_completed: { icon: "mdi:check-circle-outline", tone: "good" },
  note: { icon: "mdi:note-text-outline", tone: null },
  report_published: { icon: "mdi:file-document-check-outline", tone: "good" },
  report_sent: { icon: "mdi:email-check-outline", tone: "good" },
};

/** Canaux d'une communication faite hors de Veritas (même liste que le serveur). */
export const COMMUNICATION_CHANNELS = ["email", "teams", "meeting", "phone", "letter", "other"];

/** Communication consignée à la main : faite hors de Veritas, datée par l'intervenant. */
export function isExternalCommunication(event) {
  return event?.type === "communication" && event.payload?.external === true;
}

/**
 * Date d'un événement sur les frises : le jour indiqué pour une communication hors Veritas
 * (à midi UTC : le même jour affiché quel que soit le fuseau de l'application), sinon
 * l'enregistrement.
 */
export function eventDate(event) {
  if (isExternalCommunication(event)) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(event.payload.occurredAt || ""));
    if (match) {
      const [, year, month, day] = match.map(Number);
      return new Date(Date.UTC(year, month - 1, day, 12)).toISOString();
    }
  }
  return event?.created_at || null;
}

/** Du plus ancien au plus récent, selon `eventDate`. */
export function byEventDate(a, b) {
  const diff = new Date(eventDate(a) || 0).getTime() - new Date(eventDate(b) || 0).getTime();
  return diff || (Number(a?.id) || 0) - (Number(b?.id) || 0);
}

/** Jour local au format AAAA-MM-JJ (valeur d'un champ date). */
export function localDayKey(date = new Date()) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const STEP_KIND_ICONS = {
  diagnostic: "mdi:stethoscope",
  breakGlass: "mdi:key-alert-outline",
  communication: "mdi:bullhorn-outline",
  enrollment: "mdi:account-key-outline",
  reminder: "mdi:bell-ring-outline",
  enforcement: "mdi:shield-lock-outline",
  report: "mdi:file-chart-outline",
  custom: "mdi:checkbox-blank-circle-outline",
};

const DAY_MS = 86400000;

function toTime(value) {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

function startOfDay(time) {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Jours restants avant la date de fin (négatif si dépassée, null sans échéance). */
export function daysUntilEnd(endDate, now = Date.now()) {
  const end = toTime(endDate);
  if (end == null) return null;
  return Math.round((startOfDay(end) - startOfDay(now)) / DAY_MS);
}

/** Avancement du calendrier entre start_date et end_date (0–100, null si non daté). */
export function calendarProgress(campaign, now = Date.now()) {
  const start = toTime(campaign?.launched_at || campaign?.start_date);
  const end = toTime(campaign?.end_date);
  if (start == null || end == null || end <= start) return null;
  return Math.min(100, Math.max(0, Math.round(((now - start) / (end - start)) * 100)));
}

/**
 * Taux attendu à une date donnée si la progression était linéaire entre le taux de
 * départ (lancement) et l'objectif (date de fin).
 */
export function plannedRate(campaign, startRate, target, at) {
  const start = toTime(campaign?.launched_at || campaign?.start_date);
  const end = toTime(campaign?.end_date);
  if (start == null || end == null || end <= start || startRate == null) return null;
  const ratio = Math.min(1, Math.max(0, (at - start) / (end - start)));
  return Math.round((startRate + (target - startRate) * ratio) * 10) / 10;
}

/**
 * Série de la courbe de progression : un point par relevé (le dernier du jour gagne),
 * plus le taux prévu (droite départ → objectif à l'échéance).
 */
export function buildProgressSeries(points, campaign, target) {
  const byDay = new Map();
  for (const point of points || []) {
    const t = toTime(point.at);
    if (t == null) continue;
    byDay.set(startOfDay(t), { ...point, t });
  }
  const series = [...byDay.values()].sort((a, b) => a.t - b.t);
  const startRate = series[0]?.rate ?? null;
  return series.map((point) => ({
    t: point.t,
    rate: point.rate,
    adminRate: point.adminRate,
    covered: point.covered,
    population: point.population,
    admins: point.admins,
    adminsCovered: point.adminsCovered,
    planned: plannedRate(campaign, startRate, target, point.t),
  }));
}

/** Variation en points entre deux taux (null si l'un manque). */
export function rateDelta(from, to) {
  if (from == null || to == null) return null;
  return Math.round((to - from) * 10) / 10;
}

export function formatRate(value, digits = 0) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  const n = Number(value);
  return `${digits ? n.toFixed(digits) : Math.round(n)} %`;
}

export function formatDelta(value) {
  if (value == null) return "—";
  const rounded = Math.round(value * 10) / 10;
  if (rounded === 0) return "±0";
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded)}`;
}

/** Ton d'un taux par rapport à l'objectif. */
export function rateToneForTarget(rate, target) {
  if (rate == null) return null;
  // Même arrondi que l'affichage : « 80 % » ne doit pas changer de teinte selon la décimale.
  const shown = Math.round(rate);
  if (shown >= target) return "good";
  if (shown >= target - 15) return "warn";
  return "danger";
}

/** Résumé de référence d'une campagne : fin si clôturée, sinon dernier relevé. */
export function latestSummary(detail) {
  const summaries = detail?.summaries || {};
  return summaries.end || summaries.current || summaries.start || null;
}

export function stepKind(step) {
  return step?.kind && STEP_KIND_ICONS[step.kind] ? step.kind : "custom";
}

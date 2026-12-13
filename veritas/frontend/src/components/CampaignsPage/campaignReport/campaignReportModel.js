/**
 * Rapport de campagne MFA : calculs de présentation (aucun appel réseau).
 */
import { EXCLUSION_REASONS, formatDelta, formatRate, rateDelta } from "../campaignModel";
import { interpolate } from "./campaignReportI18n";

export const REPORT_PAGE_WIDTH_PX = 794;
export const REPORT_PAGE_HEIGHT_PX = Math.round((REPORT_PAGE_WIDTH_PX * 297) / 210);
const PAGE_TOP_GAP = 28;
const DAY_MS = 86400000;
const STALE_DAYS = 90;
const EXCLUSION_REASON_ORDER = EXCLUSION_REASONS;

/** Types d'événements qui racontent la campagne au client (les notes internes restent dehors). */
export const CLIENT_EVENT_TYPES = new Set([
  "created",
  "diagnostic",
  "launched",
  "paused",
  "resumed",
  "communication",
  "excluded",
  "included",
  "step_completed",
  "finished",
  "reopened",
]);

/**
 * Instantanés à comparer : départ = `start`, arrivée = `end` (clôturée) ou dernier relevé.
 * mode : final (clôturée), provisional (en cours), diagnostic (pas encore lancée).
 */
export function resolveReportSnapshots(detail) {
  const summaries = detail?.summaries || {};
  const before = summaries.start || null;
  const after = summaries.end || summaries.current || summaries.start || null;
  let mode = "diagnostic";
  if (detail?.campaign?.status === "inactive" && summaries.end) mode = "final";
  else if (before) mode = "provisional";
  return { before, after, mode };
}

/** ok | empty (aucun relevé) | legacy (ancien format sans détail des comptes). */
export function reportAvailability(detail) {
  const { after } = resolveReportSnapshots(detail);
  if (!after) return "empty";
  if (after.legacy) return "legacy";
  return "ok";
}

export function daysBetween(from, to) {
  const a = new Date(from || 0).getTime();
  const b = new Date(to || 0).getTime();
  if (!from || !to || Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return Math.max(1, Math.round((b - a) / DAY_MS));
}

export function campaignDurationDays(campaign) {
  const start = campaign?.launched_at || campaign?.start_date;
  const end = campaign?.finished_at || campaign?.end_date || new Date().toISOString();
  return daysBetween(start, end);
}

export function splitLines(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function joinLines(list) {
  return (Array.isArray(list) ? list : []).join("\n");
}

/** Bilan normalisé tel que l'API l'attend. */
export function normalizeClosingDraft(draft) {
  return {
    summary: String(draft?.summary || ""),
    decisions: Array.isArray(draft?.decisions) ? draft.decisions : splitLines(draft?.decisions),
    nextSteps: Array.isArray(draft?.nextSteps) ? draft.nextSteps : splitLines(draft?.nextSteps),
    enforcementApplied: Boolean(draft?.enforcementApplied),
    enforcementDate: draft?.enforcementDate || null,
  };
}

/** Synthèse rédigée à partir des chiffres (point de départ que l'utilisateur retouche). */
export function buildDraftSummary({ detail, closing, reportCopy, sharedCopy, formatDate }) {
  const draft = reportCopy.draft;
  const campaign = detail?.campaign || {};
  const config = campaign.config || {};
  const target = config.objectives?.usersRate ?? 95;
  const { before, after, mode } = resolveReportSnapshots(detail);
  if (!after) return "";
  const parts = [];
  if (mode === "diagnostic" || !before) {
    parts.push(
      interpolate(draft.diagnostic, {
        date: formatDate(after.capturedAt),
        rate: formatRate(after.rate),
        covered: after.covered,
        population: after.population,
        target: formatRate(target),
      }),
    );
  } else {
    parts.push(
      interpolate(draft.result, {
        name: campaign.name || "",
        start: formatRate(before.rate),
        end: formatRate(after.rate),
        delta: formatDelta(rateDelta(before.rate, after.rate)),
        target: formatRate(target),
      }),
    );
    const totals = detail?.comparison?.totals;
    if (totals) {
      parts.push(
        interpolate(draft.enrolled, {
          enrolled: totals.enrolled || 0,
          upgraded: totals.upgraded || 0,
        }),
      );
    }
  }
  const objectives = detail?.objectives;
  if (objectives?.users) {
    parts.push(
      objectives.users.met
        ? draft.objectiveMet
        : interpolate(draft.objectiveMissed, { missing: objectives.users.missing }),
    );
  }
  if (after.admins > 0) {
    parts.push(
      after.adminsCovered >= after.admins
        ? interpolate(draft.adminsAll, { admins: after.admins })
        : interpolate(draft.adminsPartial, { covered: after.adminsCovered, admins: after.admins }),
    );
  }
  const enforcementMode = config.enforcement?.mode;
  if (enforcementMode && enforcementMode !== "undecided") {
    let sentence = interpolate(draft.enforcement, {
      mode: sharedCopy.enforcementModes[enforcementMode]?.label || enforcementMode,
    });
    if (closing?.enforcementApplied && closing?.enforcementDate) {
      sentence += ` ${interpolate(draft.enforcementActive, { date: formatDate(closing.enforcementDate) })}`;
    }
    parts.push(sentence);
  }
  parts.push(
    after.pending > 0 ? interpolate(draft.remaining, { pending: after.pending }) : draft.complete,
  );
  return parts.join(" ");
}

/** Méthodes au départ et à l'arrivée, triées par adoption finale. */
export function methodRows(before, after, order) {
  const keys = order.filter(
    (key) => (after?.methods?.[key] || 0) > 0 || (before?.methods?.[key] || 0) > 0,
  );
  return keys
    .map((key) => {
      const start = before?.methods?.[key] ?? null;
      const end = after?.methods?.[key] || 0;
      return {
        key,
        start,
        end,
        delta: start == null ? null : end - start,
        share: after?.population ? Math.round((end / after.population) * 1000) / 10 : null,
      };
    })
    .sort((a, b) => b.end - a.end || order.indexOf(a.key) - order.indexOf(b.key));
}

function byName(a, b) {
  return String(a.name || a.upn).localeCompare(String(b.name || b.upn), undefined, {
    sensitivity: "base",
  });
}

export function isStaleSignIn(row, now = Date.now()) {
  if (!row?.lastSignIn) return false;
  const t = new Date(row.lastSignIn).getTime();
  return !Number.isNaN(t) && now - t > STALE_DAYS * DAY_MS;
}

/** Comptes du périmètre encore sans second facteur (régressions d'abord, puis admins). */
export function remainingRows(usersData) {
  const rows = Array.isArray(usersData?.rows) ? usersData.rows : [];
  return rows
    .filter((row) => row.outcome === "pending" || row.outcome === "regressed")
    .sort((a, b) => {
      if (a.outcome !== b.outcome) return a.outcome === "regressed" ? -1 : 1;
      if (a.admin !== b.admin) return a.admin ? -1 : 1;
      return byName(a, b);
    });
}

/** Administrateurs du périmètre (et ceux exclus nominativement, pour transparence). */
export function adminRows(usersData) {
  const rows = Array.isArray(usersData?.rows) ? usersData.rows : [];
  const rank = { none: 0, other: 1, phone: 2, app: 3, phishingResistant: 4 };
  return rows
    .filter(
      (row) =>
        row.admin &&
        row.outcome !== "left" &&
        (row.scopeReason == null || row.scopeReason === "excluded"),
    )
    .sort((a, b) => (rank[a.level] ?? 0) - (rank[b.level] ?? 0) || byName(a, b));
}

/** Exclusions nominatives du cadrage, complétées par les comptes relevés. */
export function exclusionRows(detail, usersData) {
  const exclusions = detail?.campaign?.config?.scope?.exclusions || {};
  const byId = new Map((usersData?.rows || []).map((row) => [String(row.id), row]));
  return Object.entries(exclusions)
    .map(([id, entry]) => {
      const row = byId.get(String(id));
      return {
        id,
        name: entry?.name || row?.name || entry?.upn || id,
        upn: entry?.upn || row?.upn || "",
        reason: entry?.reason || "other",
        note: entry?.note || "",
        admin: Boolean(row?.admin),
      };
    })
    .sort(
      (a, b) =>
        EXCLUSION_REASON_ORDER.indexOf(a.reason) - EXCLUSION_REASON_ORDER.indexOf(b.reason) ||
        byName(a, b),
    );
}

/** Événements à montrer au client, du plus ancien au plus récent. */
export function clientTimeline(events) {
  return (Array.isArray(events) ? events : [])
    .filter((event) => CLIENT_EVENT_TYPES.has(event.type))
    .slice()
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

export function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export function sanitizeFileName(value) {
  return (
    String(value || "rapport")
      .replace(/[\\/:*?"<>|\r\n]+/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140) || "rapport"
  );
}

/**
 * Repousse en haut de page les blocs qui traverseraient une fin de page A4 (mesures à
 * 794 px de large, comme la capture PDF). Un titre de section trop bas passe aussi.
 */
export function paginateCampaignReport(root) {
  if (!root) return 0;
  const blocks = [...root.querySelectorAll("[data-report-block]")];
  blocks.forEach((block) => {
    block.style.marginTop = "";
  });
  let breaks = 0;
  for (const block of blocks) {
    const rootTop = root.getBoundingClientRect().top;
    const rect = block.getBoundingClientRect();
    const top = rect.top - rootTop;
    const bottom = top + rect.height;
    if (rect.height >= REPORT_PAGE_HEIGHT_PX * 0.92) continue;
    const page = Math.floor(top / REPORT_PAGE_HEIGHT_PX);
    const endPage = Math.floor((bottom - 1) / REPORT_PAGE_HEIGHT_PX);
    const keepWithNext =
      block.getAttribute("data-report-block") === "section" &&
      top % REPORT_PAGE_HEIGHT_PX > REPORT_PAGE_HEIGHT_PX * 0.8;
    if (endPage > page || keepWithNext) {
      const nextStart = (page + 1) * REPORT_PAGE_HEIGHT_PX;
      const current = parseFloat(getComputedStyle(block).marginTop) || 0;
      block.style.marginTop = `${current + (nextStart - top) + PAGE_TOP_GAP}px`;
      breaks += 1;
    }
  }
  return breaks;
}

/**
 * Indicateurs du tableau de bord KPI pour les domaines que le service d'analytique historique
 * ne couvre pas : prestations, cybersécurité, supervision, rapports.
 *
 * Chaque domaine renvoie des valeurs sur la période, la même mesure sur la période
 * précédente de même durée (pour les évolutions), des répartitions et des tendances.
 * Une table absente (édition, migration pas encore passée) donne un domaine vide, jamais
 * une erreur : le tableau de bord doit toujours s'afficher.
 */
import { pool } from "../database/db.js";
import {
  parseDashboardEntityFilters,
  resolveDashboardDateRange,
} from "./dashboardAnalyticsService.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const tableCache = new Map();

async function tableExists(name) {
  const hit = tableCache.get(name);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.value;
  const { rows } = await pool.query("SELECT to_regclass($1) IS NOT NULL AS ok", [`public.${name}`]);
  const value = Boolean(rows[0]?.ok);
  tableCache.set(name, { at: Date.now(), value });
  return value;
}

/** Exécute une requête ; en cas d'erreur (colonne absente…), renvoie `fallback`. */
async function safeRows(sql, params, label) {
  try {
    const { rows } = await pool.query(sql, params);
    return rows;
  } catch (err) {
    console.warn(`[kpi-hub] ${label}:`, err?.message || err);
    return null;
  }
}

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const round1 = (value) => (value == null ? null : Math.round(Number(value) * 10) / 10);

/** Période courante et période précédente de même durée. */
export function resolveKpiRanges(options = {}) {
  const range = resolveDashboardDateRange(options);
  const untilIso = range.untilIso || new Date().toISOString();
  const sinceIso = range.sinceIso || null;
  let previous = null;
  if (sinceIso) {
    const span = new Date(untilIso).getTime() - new Date(sinceIso).getTime();
    if (span > 0) {
      previous = {
        sinceIso: new Date(new Date(sinceIso).getTime() - span).toISOString(),
        untilIso: sinceIso,
      };
    }
  }
  return { period: range.period, sinceIso, untilIso, previous };
}

/** Pas de regroupement des tendances selon la durée : jour, semaine ou mois. */
export function trendBucket(sinceIso, untilIso) {
  if (!sinceIso) return "month";
  const days = (new Date(untilIso).getTime() - new Date(sinceIso).getTime()) / DAY_MS;
  if (days <= 31) return "day";
  if (days <= 120) return "week";
  return "month";
}

function rangeSql(params, column, from, to) {
  let sql = "";
  if (from) {
    params.push(from);
    sql += ` AND ${column} >= $${params.length}`;
  }
  if (to) {
    params.push(to);
    sql += ` AND ${column} < $${params.length}`;
  }
  return sql;
}

function clientSql(params, column, clientId, cast = "") {
  if (clientId == null) return "";
  params.push(cast === "text" ? String(clientId) : clientId);
  return ` AND ${column} = $${params.length}${cast ? `::${cast}` : ""}`;
}

function delta(current, previous) {
  if (previous == null) return null;
  const c = num(current);
  const p = num(previous);
  if (p === 0) return c === 0 ? 0 : null;
  return Math.round(((c - p) / p) * 1000) / 10;
}

// ---------------------------------------------------------------- Prestations

const SALES_TICKET_SQL = `(
  LOWER(COALESCE(t.type, '')) IN ('prestation', 'installation')
  OR LOWER(COALESCE(t.category, '')) LIKE 'prestation-%'
  OR LOWER(COALESCE(t.category, '')) LIKE 'installation-%'
)`;
const TICKET_ALIVE_SQL = `t.deleted_at IS NULL AND COALESCE(t.is_deleted, FALSE) = FALSE`;
const TICKET_DONE_SQL = `LOWER(COALESCE(t.status, '')) IN ('resolved', 'closed')`;

async function prestationsCounts(range, clientId) {
  const params = [];
  const scope = clientSql(params, "t.client_id", clientId);
  const created = rangeSql(params, "t.created_at", range.sinceIso, range.untilIso);
  const p2 = [];
  const scope2 = clientSql(p2, "t.client_id", clientId);
  const closed = rangeSql(
    p2,
    "COALESCE(t.closed_at, t.resolved_at)",
    range.sinceIso,
    range.untilIso,
  );
  const [a, b] = await Promise.all([
    safeRows(
      `SELECT COUNT(*)::int AS n FROM v_b_tickets t
        WHERE ${TICKET_ALIVE_SQL} AND ${SALES_TICKET_SQL}${scope}${created}`,
      params,
      "prestations created",
    ),
    safeRows(
      `SELECT COUNT(*)::int AS n,
              AVG(EXTRACT(EPOCH FROM (COALESCE(t.closed_at, t.resolved_at) - t.created_at)) / 86400) AS avg_days,
              PERCENTILE_CONT(0.5) WITHIN GROUP (
                ORDER BY EXTRACT(EPOCH FROM (COALESCE(t.closed_at, t.resolved_at) - t.created_at)) / 86400
              ) AS median_days
         FROM v_b_tickets t
        WHERE ${TICKET_ALIVE_SQL} AND ${SALES_TICKET_SQL} AND ${TICKET_DONE_SQL}${scope2}${closed}`,
      p2,
      "prestations closed",
    ),
  ]);
  return {
    created: num(a?.[0]?.n),
    closed: num(b?.[0]?.n),
    avgLeadDays: round1(b?.[0]?.avg_days),
    medianLeadDays: round1(b?.[0]?.median_days),
  };
}

async function fetchPrestations(ranges, filters) {
  if (!(await tableExists("v_b_tickets"))) return { available: false };
  const { clientId } = filters;
  const [current, previous] = await Promise.all([
    prestationsCounts(ranges, clientId),
    ranges.previous ? prestationsCounts(ranges.previous, clientId) : null,
  ]);

  const pOpen = [];
  const openScope = clientSql(pOpen, "t.client_id", clientId);
  const openRows = await safeRows(
    `SELECT t.id, t.ticket_number, t.title, t.status, t.category, t.created_at, c.name AS client_name,
            COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof(t.sales_form_data->'pmTasks') = 'array'
                                             THEN t.sales_form_data->'pmTasks' END), 0) AS tasks_total,
            (SELECT COUNT(*) FROM jsonb_array_elements(
                CASE WHEN jsonb_typeof(t.sales_form_data->'pmTasks') = 'array'
                     THEN t.sales_form_data->'pmTasks' ELSE '[]'::jsonb END) task
              WHERE (task->>'done')::boolean IS TRUE)::int AS tasks_done
       FROM v_b_tickets t
       LEFT JOIN v_b_clients c ON c.id = t.client_id
      WHERE ${TICKET_ALIVE_SQL} AND ${SALES_TICKET_SQL} AND NOT ${TICKET_DONE_SQL}${openScope}
      ORDER BY t.created_at ASC`,
    pOpen,
    "prestations open",
  );
  const open = openRows || [];
  const now = Date.now();
  const tasksTotal = open.reduce((s, r) => s + num(r.tasks_total), 0);
  const tasksDone = open.reduce((s, r) => s + num(r.tasks_done), 0);
  const ageDays = (r) => (now - new Date(r.created_at).getTime()) / DAY_MS;
  const aging = { under7: 0, under30: 0, under90: 0, over90: 0 };
  open.forEach((r) => {
    const d = ageDays(r);
    if (d < 7) aging.under7 += 1;
    else if (d < 30) aging.under30 += 1;
    else if (d < 90) aging.under90 += 1;
    else aging.over90 += 1;
  });
  const oldest = open.slice(0, 8).map((r) => ({
    id: r.id,
    number: r.ticket_number,
    title: r.title,
    client: r.client_name || "",
    status: r.status,
    ageDays: Math.round(ageDays(r)),
    progress: num(r.tasks_total)
      ? Math.round((num(r.tasks_done) / num(r.tasks_total)) * 100)
      : null,
  }));

  const pCat = [];
  const catScope = clientSql(pCat, "t.client_id", clientId);
  const catRange = rangeSql(pCat, "t.created_at", ranges.sinceIso, ranges.untilIso);
  const byCategory = await safeRows(
    `SELECT COALESCE(NULLIF(t.category, ''), NULLIF(t.type, ''), 'autre') AS key, COUNT(*)::int AS value
       FROM v_b_tickets t
      WHERE ${TICKET_ALIVE_SQL} AND ${SALES_TICKET_SQL}${catScope}${catRange}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
    pCat,
    "prestations by category",
  );

  const pCli = [];
  const cliScope = clientSql(pCli, "t.client_id", clientId);
  const cliRange = rangeSql(pCli, "t.created_at", ranges.sinceIso, ranges.untilIso);
  const byClient = await safeRows(
    `SELECT COALESCE(c.name, 'Sans entreprise') AS key, COUNT(*)::int AS value
       FROM v_b_tickets t LEFT JOIN v_b_clients c ON c.id = t.client_id
      WHERE ${TICKET_ALIVE_SQL} AND ${SALES_TICKET_SQL}${cliScope}${cliRange}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
    pCli,
    "prestations by client",
  );

  const bucket = trendBucket(ranges.sinceIso, ranges.untilIso);
  const pTr = [];
  const trScope = clientSql(pTr, "t.client_id", clientId);
  const trA = rangeSql(pTr, "t.created_at", ranges.sinceIso, ranges.untilIso);
  const pTr2 = [];
  const trScope2 = clientSql(pTr2, "t.client_id", clientId);
  const trB = rangeSql(
    pTr2,
    "COALESCE(t.closed_at, t.resolved_at)",
    ranges.sinceIso,
    ranges.untilIso,
  );
  const [trendCreated, trendClosed] = await Promise.all([
    safeRows(
      `SELECT date_trunc('${bucket}', t.created_at) AS bucket, COUNT(*)::int AS value
         FROM v_b_tickets t WHERE ${TICKET_ALIVE_SQL} AND ${SALES_TICKET_SQL}${trScope}${trA}
        GROUP BY 1 ORDER BY 1`,
      pTr,
      "prestations trend created",
    ),
    safeRows(
      `SELECT date_trunc('${bucket}', COALESCE(t.closed_at, t.resolved_at)) AS bucket, COUNT(*)::int AS value
         FROM v_b_tickets t WHERE ${TICKET_ALIVE_SQL} AND ${SALES_TICKET_SQL} AND ${TICKET_DONE_SQL}${trScope2}${trB}
        GROUP BY 1 ORDER BY 1`,
      pTr2,
      "prestations trend closed",
    ),
  ]);

  // Crédits de support consommés et restants.
  let credits = null;
  if (await tableExists("v_b_client_support_credit_ledger")) {
    const pc = [];
    const cs = clientSql(pc, "l.client_id", clientId);
    const cr = rangeSql(pc, "l.created_at", ranges.sinceIso, ranges.untilIso);
    const used = await safeRows(
      `SELECT COALESCE(SUM(ABS(l.delta)), 0)::int AS used, COUNT(DISTINCT l.ticket_id)::int AS tickets
         FROM v_b_client_support_credit_ledger l
        WHERE l.kind = 'debit'${cs}${cr}`,
      pc,
      "credits used",
    );
    let remaining = null;
    if (await tableExists("v_b_client_support_credit_packs")) {
      const pr = [];
      const rs = clientSql(pr, "p.client_id", clientId);
      const rem = await safeRows(
        `SELECT COALESCE(SUM(p.remaining_amount), 0)::int AS remaining,
                COALESCE(SUM(p.initial_amount), 0)::int AS initial,
                COUNT(*) FILTER (WHERE p.remaining_amount > 0 AND p.remaining_amount <= p.initial_amount * 0.2)::int AS low_packs
           FROM v_b_client_support_credit_packs p
          WHERE (p.valid_until IS NULL OR p.valid_until >= NOW())${rs}`,
        pr,
        "credits remaining",
      );
      remaining = rem?.[0] || null;
    }
    credits = {
      used: num(used?.[0]?.used),
      ticketsCharged: num(used?.[0]?.tickets),
      remaining: remaining ? num(remaining.remaining) : null,
      initial: remaining ? num(remaining.initial) : null,
      lowPacks: remaining ? num(remaining.low_packs) : 0,
    };
  }

  // Interventions planifiées sur la période.
  let planning = null;
  if (await tableExists("v_b_events")) {
    const pe = [];
    const es = clientSql(pe, "e.client_id", clientId);
    const er = rangeSql(pe, "e.start", ranges.sinceIso, ranges.untilIso);
    const rows = await safeRows(
      `SELECT COALESCE(NULLIF(e.type, ''), 'autre') AS key, COUNT(*)::int AS value,
              COALESCE(SUM(GREATEST(EXTRACT(EPOCH FROM (e."end" - e.start)) / 3600, 0)), 0) AS hours
         FROM v_b_events e WHERE TRUE${es}${er}
        GROUP BY 1 ORDER BY 2 DESC`,
      pe,
      "planning",
    );
    planning = {
      events: (rows || []).reduce((s, r) => s + num(r.value), 0),
      hours: round1((rows || []).reduce((s, r) => s + num(r.hours), 0)),
      byType: (rows || []).map((r) => ({ key: r.key, value: num(r.value) })),
    };
  }

  return {
    available: true,
    current: { ...current, open: open.length },
    previous,
    deltas: {
      created: delta(current.created, previous?.created),
      closed: delta(current.closed, previous?.closed),
      avgLeadDays: delta(current.avgLeadDays, previous?.avgLeadDays),
    },
    tasks: {
      total: tasksTotal,
      done: tasksDone,
      percent: tasksTotal ? Math.round((tasksDone / tasksTotal) * 100) : null,
    },
    aging,
    oldest,
    byCategory: byCategory || [],
    byClient: byClient || [],
    trend: { bucket, created: trendCreated || [], closed: trendClosed || [] },
    credits,
    planning,
  };
}

// ---------------------------------------------------------------- Cybersécurité

const EXPIRY_SQL = (alias) => `(
  CASE WHEN COALESCE(${alias}.data->>'expiration', ${alias}.data->>'expirationDate',
                     ${alias}.data->>'dateExpiration', ${alias}.data->>'dateFin') ~ '^\\d{4}-\\d{2}-\\d{2}'
       THEN LEFT(COALESCE(${alias}.data->>'expiration', ${alias}.data->>'expirationDate',
                          ${alias}.data->>'dateExpiration', ${alias}.data->>'dateFin'), 10)::date
  END)`;

async function expiringItems(table, clientId, label) {
  if (!(await tableExists(table))) return null;
  const params = [];
  const scope = clientSql(params, "x.client_id", clientId);
  const rows = await safeRows(
    `SELECT x.name, c.name AS client_name, ${EXPIRY_SQL("x")} AS expires_on
       FROM ${table} x LEFT JOIN v_b_clients c ON c.id = x.client_id
      WHERE COALESCE(x.is_active, TRUE)${scope}`,
    params,
    label,
  );
  const list = rows || [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = (d) => Math.round((new Date(d).getTime() - today.getTime()) / DAY_MS);
  const dated = list.filter((r) => r.expires_on);
  return {
    total: list.length,
    expired: dated.filter((r) => days(r.expires_on) < 0).length,
    within30: dated.filter((r) => days(r.expires_on) >= 0 && days(r.expires_on) <= 30).length,
    within90: dated.filter((r) => days(r.expires_on) > 30 && days(r.expires_on) <= 90).length,
    soonest: dated
      .filter((r) => days(r.expires_on) <= 90)
      .sort((a, b) => new Date(a.expires_on) - new Date(b.expires_on))
      .slice(0, 6)
      .map((r) => ({ name: r.name, client: r.client_name || "", days: days(r.expires_on) })),
  };
}

async function fetchCyber(ranges, filters) {
  const { clientId } = filters;
  const out = { available: true };

  // Sauvegardes : état du dernier passage de chaque job.
  if (await tableExists("v_b_clients_m_save")) {
    const params = [];
    const scope = clientSql(params, "s.client_id", clientId);
    const rows = await safeRows(
      `SELECT s.name, s.last_backup_date, c.name AS client_name
         FROM v_b_clients_m_save s LEFT JOIN v_b_clients c ON c.id = s.client_id
        WHERE COALESCE(s.is_active, TRUE)${scope}`,
      params,
      "backups",
    );
    const list = rows || [];
    const now = Date.now();
    const age = (r) => (r.last_backup_date ? (now - new Date(r.last_backup_date)) / 3600000 : null);
    const ok = list.filter((r) => age(r) != null && age(r) <= 26).length;
    const late = list.filter((r) => age(r) != null && age(r) > 26 && age(r) <= 72).length;
    const stale = list.filter((r) => age(r) != null && age(r) > 72).length;
    const never = list.filter((r) => age(r) == null).length;
    out.backups = {
      total: list.length,
      ok,
      late,
      stale,
      never,
      successRate: list.length ? Math.round((ok / list.length) * 100) : null,
      worst: list
        .filter((r) => age(r) == null || age(r) > 26)
        .sort((a, b) => (age(b) ?? 1e9) - (age(a) ?? 1e9))
        .slice(0, 8)
        .map((r) => ({
          name: r.name,
          client: r.client_name || "",
          hours: age(r) == null ? null : Math.round(age(r)),
        })),
    };
  }

  // Sauvegardes en échec remontées par la supervision sur la période.
  if (await tableExists("v_b_supervision_alerts")) {
    const params = [];
    const scope = clientSql(params, "a.client_id", clientId);
    const r = rangeSql(params, "a.created_at", ranges.sinceIso, ranges.untilIso);
    const rows = await safeRows(
      `SELECT COUNT(*)::int AS n FROM v_b_supervision_alerts a
        WHERE a.deleted_at IS NULL
          AND (LOWER(a.title) LIKE '%backup%' OR LOWER(a.title) LIKE '%sauvegarde%'
               OR LOWER(COALESCE(a.meta->>'family', '')) = 'backup')${scope}${r}`,
      params,
      "backup alerts",
    );
    out.backupAlerts = num(rows?.[0]?.n);
  }

  // Couverture des solutions de sécurité par entreprise active.
  const solutions = [
    { key: "antivirus", table: "v_b_clients_m_antivirus" },
    { key: "antispam", table: "v_b_clients_m_antispam" },
    { key: "backup", table: "v_b_clients_m_save" },
    { key: "o365", table: "v_b_clients_m_o365" },
  ];
  const clientParams = [];
  const clientScope = clientId != null ? clientSql(clientParams, "c.id", clientId) : "";
  const clients = await safeRows(
    `SELECT c.id, c.name FROM v_b_clients c
      WHERE COALESCE((c.contrat->>'suspendu')::boolean, FALSE) = FALSE${clientScope}`,
    clientParams,
    "clients",
  );
  const clientList = clients || [];
  const coverage = [];
  const holders = {};
  for (const sol of solutions) {
    if (!(await tableExists(sol.table))) continue;
    const params = [];
    const scope = clientSql(params, "x.client_id", clientId);
    const rows = await safeRows(
      `SELECT DISTINCT x.client_id FROM ${sol.table} x WHERE COALESCE(x.is_active, TRUE)${scope}`,
      params,
      `coverage ${sol.key}`,
    );
    holders[sol.key] = new Set((rows || []).map((r) => String(r.client_id)));
    coverage.push({
      key: sol.key,
      covered: clientList.filter((c) => holders[sol.key].has(String(c.id))).length,
      total: clientList.length,
    });
  }
  // Entreprises auxquelles il manque une protection de base (antivirus ou sauvegarde).
  const gaps = clientList
    .map((c) => ({
      client: c.name,
      missing: ["antivirus", "backup", "antispam"].filter(
        (k) => holders[k] && !holders[k].has(String(c.id)),
      ),
    }))
    .filter((g) => g.missing.length)
    .sort((a, b) => b.missing.length - a.missing.length);
  out.coverage = coverage;
  out.gaps = { count: gaps.length, list: gaps.slice(0, 10) };

  // Noms de domaine et certificats.
  const [domains, certificates] = await Promise.all([
    expiringItems("v_b_clients_m_ndd", clientId, "domains"),
    expiringItems("v_b_clients_m_ssl", clientId, "ssl"),
  ]);
  out.domains = domains;
  out.certificates = certificates;

  // Campagnes de sensibilisation.
  if (await tableExists("v_b_clients_c_campaign")) {
    const params = [];
    const scope = clientSql(params, "k.client_id", clientId, "text");
    const rows = await safeRows(
      `SELECT k.name, k.status, k.start_date, k.end_date, k.global_progress, k.objectif_adoption
         FROM v_b_clients_c_campaign k WHERE TRUE${scope}`,
      params,
      "campaigns",
    );
    const list = rows || [];
    const today = new Date().toISOString().slice(0, 10);
    const active = list.filter((k) => {
      const s = k.start_date ? new Date(k.start_date).toISOString().slice(0, 10) : null;
      const e = k.end_date ? new Date(k.end_date).toISOString().slice(0, 10) : null;
      return (!s || s <= today) && (!e || e >= today);
    });
    const progress = active.map((k) => num(k.global_progress)).filter((v) => v >= 0);
    out.campaigns = {
      total: list.length,
      active: active.length,
      avgProgress: progress.length
        ? Math.round(progress.reduce((s, v) => s + v, 0) / progress.length)
        : null,
    };
  }
  return out;
}

// ---------------------------------------------------------------- Supervision

const ALERT_SCOPE_SQL = `a.deleted_at IS NULL AND a.parent_alert_id IS NULL AND a.domain <> 'contracts'`;

async function supervisionCounts(range, clientId) {
  const params = [];
  const scope = clientSql(params, "a.client_id", clientId);
  const r = rangeSql(params, "a.created_at", range.sinceIso, range.untilIso);
  const created = await safeRows(
    `SELECT COUNT(*)::int AS n,
            COUNT(*) FILTER (WHERE a.severity = 'critical')::int AS critical,
            COUNT(*) FILTER (WHERE a.linked_ticket_id IS NOT NULL)::int AS with_ticket,
            AVG(EXTRACT(EPOCH FROM (a.acked_at - a.created_at)) / 60)
              FILTER (WHERE a.acked_at IS NOT NULL AND a.acked_at >= a.created_at) AS mtta_min
       FROM v_b_supervision_alerts a WHERE ${ALERT_SCOPE_SQL}${scope}${r}`,
    params,
    "supervision created",
  );
  const p2 = [];
  const scope2 = clientSql(p2, "a.client_id", clientId);
  const r2 = rangeSql(p2, "a.closed_at", range.sinceIso, range.untilIso);
  const closed = await safeRows(
    `SELECT COUNT(*)::int AS n,
            AVG(EXTRACT(EPOCH FROM (a.closed_at - a.created_at)) / 60) AS mttr_min,
            PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (a.closed_at - a.created_at)) / 60) AS mttr_median_min
       FROM v_b_supervision_alerts a
      WHERE ${ALERT_SCOPE_SQL} AND a.status = 'closed' AND a.closed_at >= a.created_at${scope2}${r2}`,
    p2,
    "supervision closed",
  );
  const c = created?.[0] || {};
  const d = closed?.[0] || {};
  return {
    created: num(c.n),
    critical: num(c.critical),
    withTicket: num(c.with_ticket),
    ticketRate: num(c.n) ? Math.round((num(c.with_ticket) / num(c.n)) * 100) : null,
    mttaMinutes: round1(c.mtta_min),
    resolved: num(d.n),
    mttrMinutes: round1(d.mttr_min),
    mttrMedianMinutes: round1(d.mttr_median_min),
  };
}

async function fetchSupervision(ranges, filters) {
  if (!(await tableExists("v_b_supervision_alerts"))) return { available: false };
  const { clientId } = filters;
  const [current, previous] = await Promise.all([
    supervisionCounts(ranges, clientId),
    ranges.previous ? supervisionCounts(ranges.previous, clientId) : null,
  ]);

  const po = [];
  const os = clientSql(po, "a.client_id", clientId);
  const openRows = await safeRows(
    `SELECT a.status, a.severity, COUNT(*)::int AS n,
            MAX(EXTRACT(EPOCH FROM (NOW() - a.created_at)) / 3600) AS oldest_hours
       FROM v_b_supervision_alerts a
      WHERE ${ALERT_SCOPE_SQL} AND a.status IN ('open', 'acked', 'linked')${os}
      GROUP BY 1, 2`,
    po,
    "supervision open",
  );
  const active = {
    total: 0,
    open: 0,
    acked: 0,
    linked: 0,
    critical: 0,
    warning: 0,
    oldestHours: 0,
  };
  (openRows || []).forEach((r) => {
    active.total += num(r.n);
    active[r.status] = (active[r.status] || 0) + num(r.n);
    if (r.severity === "critical") active.critical += num(r.n);
    else active.warning += num(r.n);
    active.oldestHours = Math.max(active.oldestHours, Math.round(num(r.oldest_hours)));
  });

  const group = async (expr, label, limit = 8) => {
    const params = [];
    const scope = clientSql(params, "a.client_id", clientId);
    const r = rangeSql(params, "a.created_at", ranges.sinceIso, ranges.untilIso);
    return (
      (await safeRows(
        `SELECT ${expr} AS key, COUNT(*)::int AS value,
                COUNT(*) FILTER (WHERE a.severity = 'critical')::int AS critical
           FROM v_b_supervision_alerts a LEFT JOIN v_b_clients c ON c.id = a.client_id
          WHERE ${ALERT_SCOPE_SQL}${scope}${r}
          GROUP BY 1 ORDER BY 2 DESC LIMIT ${limit}`,
        params,
        label,
      )) || []
    );
  };
  const [byHost, byClient, bySource, byService] = await Promise.all([
    group(
      `COALESCE(NULLIF(a.meta->>'hostName', ''), NULLIF(a.meta->>'equipmentName', ''), NULLIF(a.label, ''), a.title)`,
      "by host",
      10,
    ),
    group(`COALESCE(c.name, 'Sans entreprise')`, "by client"),
    group(
      `CASE WHEN a.queue_item_id LIKE 'mk:%' THEN 'checkmk'
            WHEN a.queue_item_id LIKE 'pve:%' THEN 'proxmox'
            WHEN a.queue_item_id LIKE 'virt:%' THEN 'virtualisation'
            ELSE COALESCE(NULLIF(a.domain, ''), 'autre') END`,
      "by source",
    ),
    group(
      `COALESCE(NULLIF(a.meta->>'serviceName', ''), regexp_replace(a.title, '^(Critical|Warning|Unknown|Down) - ', ''))`,
      "by service",
      10,
    ),
  ]);

  const bucket = trendBucket(ranges.sinceIso, ranges.untilIso);
  const pt = [];
  const ts = clientSql(pt, "a.client_id", clientId);
  const tr = rangeSql(pt, "a.created_at", ranges.sinceIso, ranges.untilIso);
  const trend = await safeRows(
    `SELECT date_trunc('${bucket}', a.created_at) AS bucket,
            COUNT(*) FILTER (WHERE a.severity = 'critical')::int AS critical,
            COUNT(*) FILTER (WHERE a.severity <> 'critical')::int AS warning
       FROM v_b_supervision_alerts a WHERE ${ALERT_SCOPE_SQL}${ts}${tr}
      GROUP BY 1 ORDER BY 1`,
    pt,
    "supervision trend",
  );

  // Heure de la journée : quand les incidents arrivent.
  const ph = [];
  const hs = clientSql(ph, "a.client_id", clientId);
  const hr = rangeSql(ph, "a.created_at", ranges.sinceIso, ranges.untilIso);
  const byHour = await safeRows(
    `SELECT EXTRACT(HOUR FROM a.created_at AT TIME ZONE 'Europe/Paris')::int AS hour, COUNT(*)::int AS value
       FROM v_b_supervision_alerts a WHERE ${ALERT_SCOPE_SQL}${hs}${hr}
      GROUP BY 1 ORDER BY 1`,
    ph,
    "supervision by hour",
  );

  // Alertes revenues (réapparues après fermeture) sur la période.
  let recurring = null;
  if (await tableExists("v_b_supervision_alert_events")) {
    const pr = [];
    const rs = clientSql(pr, "a.client_id", clientId);
    const rr = rangeSql(pr, "e.created_at", ranges.sinceIso, ranges.untilIso);
    const rows = await safeRows(
      `SELECT COUNT(*)::int AS n, COUNT(DISTINCT e.alert_id)::int AS alerts
         FROM v_b_supervision_alert_events e JOIN v_b_supervision_alerts a ON a.id = e.alert_id
        WHERE e.action = 'reopened'${rs}${rr}`,
      pr,
      "recurring",
    );
    recurring = { events: num(rows?.[0]?.n), alerts: num(rows?.[0]?.alerts) };
  }

  // Disponibilité hebdomadaire du parc (instantanés).
  let availability = null;
  if (await tableExists("v_b_supervision_park_snapshots")) {
    const pa = [];
    const scope =
      clientId != null ? clientSql(pa, "s.client_id", clientId) : " AND s.client_id IS NULL";
    const ar = rangeSql(
      pa,
      "s.week_start",
      ranges.sinceIso ? ranges.sinceIso.slice(0, 10) : null,
      null,
    );
    const rows = await safeRows(
      `SELECT s.week_start, SUM(s.total)::int AS total, SUM(s.online)::int AS online,
              SUM(s.in_alert)::int AS in_alert, SUM(s.down)::int AS down,
              SUM(s.maintenance)::int AS maintenance,
              ROUND(AVG(s.availability_pct)::numeric, 1) AS availability
         FROM v_b_supervision_park_snapshots s WHERE TRUE${scope}${ar}
        GROUP BY 1 ORDER BY 1`,
      pa,
      "availability",
    );
    const list = (rows || []).map((r) => ({
      week: r.week_start,
      total: num(r.total),
      online: num(r.online),
      inAlert: num(r.in_alert),
      down: num(r.down),
      maintenance: num(r.maintenance),
      availability: r.availability == null ? null : Number(r.availability),
    }));
    const values = list.map((r) => r.availability).filter((v) => v != null);
    availability = {
      weeks: list,
      latest: values.length ? values[values.length - 1] : null,
      average: values.length
        ? Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10
        : null,
    };
  }

  // Maintenances (pauses de supervision).
  let maintenance = null;
  if (await tableExists("v_b_equipment_monitoring_exclusions")) {
    const pm = [];
    const ms = clientSql(pm, "x.client_id", clientId);
    const rows = await safeRows(
      `SELECT COUNT(*) FILTER (WHERE x.ended_at IS NULL AND (x.excluded_until IS NULL OR x.excluded_until > NOW()))::int AS active,
              COUNT(*) FILTER (WHERE x.ended_at IS NULL AND x.excluded_until IS NULL)::int AS indefinite
         FROM v_b_equipment_monitoring_exclusions x WHERE TRUE${ms}`,
      pm,
      "maintenance",
    );
    const pm2 = [];
    const ms2 = clientSql(pm2, "x.client_id", clientId);
    const mr2 = rangeSql(pm2, "x.created_at", ranges.sinceIso, ranges.untilIso);
    const created = await safeRows(
      `SELECT COUNT(*)::int AS n FROM v_b_equipment_monitoring_exclusions x WHERE TRUE${ms2}${mr2}`,
      pm2,
      "maintenance created",
    );
    maintenance = {
      active: num(rows?.[0]?.active),
      indefinite: num(rows?.[0]?.indefinite),
      createdInPeriod: num(created?.[0]?.n),
    };
  }

  return {
    available: true,
    current,
    previous,
    deltas: {
      created: delta(current.created, previous?.created),
      critical: delta(current.critical, previous?.critical),
      mttrMinutes: delta(current.mttrMinutes, previous?.mttrMinutes),
      mttaMinutes: delta(current.mttaMinutes, previous?.mttaMinutes),
    },
    active,
    byHost,
    byClient,
    bySource,
    byService,
    byHour: byHour || [],
    trend: { bucket, rows: trend || [] },
    recurring,
    availability,
    maintenance,
  };
}

// ---------------------------------------------------------------- Rapports

async function fetchReports(ranges, filters) {
  if (!(await tableExists("v_b_d_monitoring"))) return { available: false };
  let clientName = null;
  if (filters.clientId != null) {
    const rows = await safeRows(
      `SELECT name FROM v_b_clients WHERE id = $1`,
      [filters.clientId],
      "client name",
    );
    clientName = rows?.[0]?.name || null;
  }
  const typeExpr = `COALESCE(NULLIF(d.config->>'reportType', ''), NULLIF(d.data->>'reportType', ''), 'supervision-etat')`;
  const count = async (range) => {
    const params = [];
    const scope = clientName
      ? (params.push(clientName), ` AND d.client_name = $${params.length}`)
      : "";
    const r = rangeSql(params, "d.created_at", range.sinceIso, range.untilIso);
    const rows = await safeRows(
      `SELECT COUNT(*)::int AS n FROM v_b_d_monitoring d WHERE COALESCE(d.is_trashed, FALSE) = FALSE${scope}${r}`,
      params,
      "reports count",
    );
    return num(rows?.[0]?.n);
  };
  const [created, previous] = await Promise.all([
    count(ranges),
    ranges.previous ? count(ranges.previous) : null,
  ]);
  const group = async (expr, join, label) => {
    const params = [];
    const scope = clientName
      ? (params.push(clientName), ` AND d.client_name = $${params.length}`)
      : "";
    const r = rangeSql(params, "d.created_at", ranges.sinceIso, ranges.untilIso);
    return (
      (await safeRows(
        `SELECT ${expr} AS key, COUNT(*)::int AS value FROM v_b_d_monitoring d ${join}
          WHERE COALESCE(d.is_trashed, FALSE) = FALSE${scope}${r}
          GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
        params,
        label,
      )) || []
    );
  };
  const [byType, byClient, byAuthor] = await Promise.all([
    group(typeExpr, "", "reports by type"),
    group(`COALESCE(NULLIF(d.client_name, ''), '—')`, "", "reports by client"),
    group(
      `COALESCE(u.username, '—')`,
      "LEFT JOIN v_b_users u ON u.id = d.user_id",
      "reports by author",
    ),
  ]);
  const totalParams = [];
  const totalScope = clientName
    ? (totalParams.push(clientName), ` AND d.client_name = $${totalParams.length}`)
    : "";
  const total = await safeRows(
    `SELECT COUNT(*)::int AS n,
            COUNT(*) FILTER (WHERE (d.config->>'visibleToClient')::boolean IS TRUE)::int AS shared,
            MAX(d.created_at) AS last_at
       FROM v_b_d_monitoring d WHERE COALESCE(d.is_trashed, FALSE) = FALSE${totalScope}`,
    totalParams,
    "reports total",
  );
  // Entreprises actives sans aucun rapport sur la période.
  let clientsWithout = null;
  if (filters.clientId == null) {
    const params = [];
    const r = rangeSql(params, "d.created_at", ranges.sinceIso, ranges.untilIso);
    const rows = await safeRows(
      `SELECT c.name FROM v_b_clients c
        WHERE COALESCE((c.contrat->>'suspendu')::boolean, FALSE) = FALSE
          AND NOT EXISTS (SELECT 1 FROM v_b_d_monitoring d
                           WHERE COALESCE(d.is_trashed, FALSE) = FALSE AND d.client_name = c.name${r})
        ORDER BY c.name`,
      params,
      "clients without report",
    );
    clientsWithout = {
      count: (rows || []).length,
      list: (rows || []).slice(0, 12).map((x) => x.name),
    };
  }
  const bucket = trendBucket(ranges.sinceIso, ranges.untilIso);
  const tp = [];
  const tsScope = clientName ? (tp.push(clientName), ` AND d.client_name = $${tp.length}`) : "";
  const tr = rangeSql(tp, "d.created_at", ranges.sinceIso, ranges.untilIso);
  const trend = await safeRows(
    `SELECT date_trunc('${bucket}', d.created_at) AS bucket, COUNT(*)::int AS value
       FROM v_b_d_monitoring d WHERE COALESCE(d.is_trashed, FALSE) = FALSE${tsScope}${tr}
      GROUP BY 1 ORDER BY 1`,
    tp,
    "reports trend",
  );
  return {
    available: true,
    current: {
      created,
      total: num(total?.[0]?.n),
      sharedWithClient: num(total?.[0]?.shared),
      lastAt: total?.[0]?.last_at || null,
    },
    previous: previous == null ? null : { created: previous },
    deltas: { created: delta(created, previous) },
    byType,
    byClient,
    byAuthor,
    clientsWithout,
    trend: { bucket, rows: trend || [] },
  };
}

// ---------------------------------------------------------------- Entrée

export async function fetchKpiHub(options = {}) {
  const ranges = resolveKpiRanges(options);
  const filters = parseDashboardEntityFilters(options);
  const settle = (promise) =>
    promise.catch((err) => {
      console.warn("[kpi-hub]", err?.message || err);
      return { available: false, error: true };
    });
  let clientName = null;
  if (filters.clientId != null) {
    const rows = await safeRows(
      "SELECT name FROM v_b_clients WHERE id = $1",
      [filters.clientId],
      "client name",
    );
    clientName = rows?.[0]?.name || null;
  }
  const [prestations, cyber, supervision, reports] = await Promise.all([
    settle(fetchPrestations(ranges, filters)),
    settle(fetchCyber(ranges, filters)),
    settle(fetchSupervision(ranges, filters)),
    settle(fetchReports(ranges, filters)),
  ]);
  return {
    period: ranges.period,
    since: ranges.sinceIso,
    until: ranges.untilIso,
    previous: ranges.previous,
    filters: { clientId: filters.clientId, clientName },
    generatedAt: new Date().toISOString(),
    prestations,
    cyber,
    supervision,
    reports,
  };
}

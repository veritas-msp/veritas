/**
 * Période de priorité d'un client (ex. vendanges) : du `startsOn` au `endsOn` inclus, ses
 * alertes passent devant dans le centre de supervision et l'équipe est prévenue à chaque
 * nouvelle alerte, avec la consigne à suivre.
 */
import { pool } from "../database/db.js";

export const PRIORITY_REASON_MAX = 120;
export const PRIORITY_INSTRUCTIONS_MAX = 1000;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** « AAAA-MM-JJ » d'une date Postgres (DATE arrive en objet Date à minuit local). */
function toIsoDate(value) {
  if (value == null || value === "") return null;
  if (typeof value === "string")
    return ISO_DATE.test(value.slice(0, 10)) ? value.slice(0, 10) : null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Date du jour (heure du serveur), au même format. */
export function todayIsoDate(now = new Date()) {
  return toIsoDate(now);
}

/** Vrai si la période couvre la date du jour. */
export function isPriorityActive(priority, today = todayIsoDate()) {
  if (!priority?.startsOn || !priority?.endsOn) return false;
  return priority.startsOn <= today && today <= priority.endsOn;
}

export function mapClientPriorityRow(row) {
  if (!row) return null;
  const startsOn = toIsoDate(row.priority_starts_on);
  const endsOn = toIsoDate(row.priority_ends_on);
  const base = {
    clientId: row.id != null ? String(row.id) : null,
    clientName: row.name || null,
    startsOn,
    endsOn,
    reason: row.priority_reason || null,
    instructions: row.priority_instructions || null,
    updatedAt: row.priority_updated_at || null,
    updatedBy: row.priority_updated_by || null,
  };
  if (!startsOn || !endsOn) return { ...base, configured: false, active: false };
  return { ...base, configured: true, active: isPriorityActive(base) };
}

/**
 * Valide une saisie : dates au format AAAA-MM-JJ, fin après début, motif obligatoire.
 * Renvoie `{ value }` ou `{ error }` (clé de message stable, lisible côté client).
 */
export function parsePriorityInput(body = {}) {
  const startsOn = String(body.startsOn || "").trim();
  const endsOn = String(body.endsOn || "").trim();
  const reason = String(body.reason || "").trim();
  const instructions = String(body.instructions || "").trim();
  if (!ISO_DATE.test(startsOn) || !ISO_DATE.test(endsOn)) return { error: "invalid_dates" };
  if (endsOn < startsOn) return { error: "end_before_start" };
  if (!reason) return { error: "reason_required" };
  if (reason.length > PRIORITY_REASON_MAX) return { error: "reason_too_long" };
  if (instructions.length > PRIORITY_INSTRUCTIONS_MAX) return { error: "instructions_too_long" };
  return { value: { startsOn, endsOn, reason, instructions: instructions || null } };
}

const PRIORITY_COLUMNS = `id, name, priority_starts_on, priority_ends_on, priority_reason,
       priority_instructions, priority_updated_at, priority_updated_by`;

export async function getClientPriority(clientId) {
  const id = Number(clientId);
  if (!id) return null;
  const result = await pool.query(
    `SELECT ${PRIORITY_COLUMNS} FROM v_b_clients WHERE id = $1 LIMIT 1`,
    [id],
  );
  return mapClientPriorityRow(result.rows[0]);
}

export async function setClientPriority(
  clientId,
  { startsOn, endsOn, reason, instructions },
  userId,
) {
  const id = Number(clientId);
  if (!id) return null;
  const result = await pool.query(
    `UPDATE v_b_clients
        SET priority_starts_on = $2::date,
            priority_ends_on = $3::date,
            priority_reason = $4,
            priority_instructions = $5,
            priority_updated_at = NOW(),
            priority_updated_by = $6
      WHERE id = $1
      RETURNING ${PRIORITY_COLUMNS}`,
    [id, startsOn, endsOn, reason, instructions || null, userId || null],
  );
  return mapClientPriorityRow(result.rows[0]);
}

export async function clearClientPriority(clientId, userId) {
  const id = Number(clientId);
  if (!id) return null;
  const result = await pool.query(
    `UPDATE v_b_clients
        SET priority_starts_on = NULL,
            priority_ends_on = NULL,
            priority_reason = NULL,
            priority_instructions = NULL,
            priority_updated_at = NOW(),
            priority_updated_by = $2
      WHERE id = $1
      RETURNING ${PRIORITY_COLUMNS}`,
    [id, userId || null],
  );
  return mapClientPriorityRow(result.rows[0]);
}

/** Colonnes absentes (correctif pas encore passé) : on fait comme si aucune priorité. */
async function queryPriorities(sql, params) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err?.code === "42703" || err?.code === "42P01") return { rows: [] };
    throw err;
  }
}

/** Clients en période de priorité aujourd'hui, fin la plus proche d'abord. */
export async function listActiveClientPriorities() {
  const result = await queryPriorities(
    `SELECT ${PRIORITY_COLUMNS}
       FROM v_b_clients
      WHERE priority_starts_on <= CURRENT_DATE
        AND priority_ends_on >= CURRENT_DATE
      ORDER BY priority_ends_on ASC, name ASC`,
    [],
  );
  return result.rows.map(mapClientPriorityRow).filter((p) => p?.active);
}

/** Priorités actives des clients donnés, par identifiant (texte). */
export async function loadActivePrioritiesByClientIds(clientIds = []) {
  const ids = [...new Set(clientIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))];
  const byId = new Map();
  if (!ids.length) return byId;
  const result = await queryPriorities(
    `SELECT ${PRIORITY_COLUMNS}
       FROM v_b_clients
      WHERE id = ANY($1::bigint[])
        AND priority_starts_on <= CURRENT_DATE
        AND priority_ends_on >= CURRENT_DATE`,
    [ids],
  );
  for (const row of result.rows) {
    const priority = mapClientPriorityRow(row);
    if (priority?.active) byId.set(priority.clientId, priority);
  }
  return byId;
}

/** Ce que le centre de supervision affiche sur une alerte du client. */
export function toAlertPriority(priority) {
  if (!priority?.active) return null;
  return {
    reason: priority.reason,
    instructions: priority.instructions,
    endsOn: priority.endsOn,
  };
}

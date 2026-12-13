/**
 * Campagnes MFA : persistance des relevés, de la courbe de progression et du journal.
 *
 * Types d'instantané : `start` (lancement), `end` (clôture), `current` (dernier relevé,
 * remplacé à chaque synchronisation ; sert aussi de diagnostic en préparation).
 */
import { pool } from "../../database/db.js";
import { captureTenantMfaState } from "./mfaCampaignCapture.js";
import {
  normalizeConfig,
  parseSnapshotData,
  pointFromSummary,
  summarizeUsers,
} from "./mfaCampaignModel.js";

export const CAMPAIGN_STATUSES = ["en_preparation", "active", "suspendue", "inactive"];
export const SNAPSHOT_TYPES = ["start", "current", "end"];

export async function loadCampaign(campaignId, db = pool) {
  if (!/^\d+$/.test(String(campaignId || ""))) return null;
  const result = await db.query(
    `SELECT c.*, cl.name AS client_name
       FROM v_b_clients_c_campaign c
       LEFT JOIN v_b_clients cl ON c.client_id::text = cl.id::text
      WHERE c.id = $1`,
    [campaignId],
  );
  return result.rows[0] || null;
}

export function campaignConfig(campaign) {
  return normalizeConfig(campaign?.config, { legacyObjective: campaign?.objectif_adoption });
}

export async function loadSnapshots(campaignId, types = SNAPSHOT_TYPES, db = pool) {
  const result = await db.query(
    `SELECT DISTINCT ON (snapshot_type) *
       FROM v_b_clients_c_campaign_snapshot
      WHERE campaign_id = $1 AND snapshot_type = ANY($2::text[])
      ORDER BY snapshot_type, created_at DESC, id DESC`,
    [campaignId, types],
  );
  return Object.fromEntries(result.rows.map((row) => [row.snapshot_type, row]));
}

async function storeSnapshot(db, campaignId, type, data, summary) {
  await db.query(
    `DELETE FROM v_b_clients_c_campaign_snapshot WHERE campaign_id = $1 AND snapshot_type = $2`,
    [campaignId, type],
  );
  const result = await db.query(
    `INSERT INTO v_b_clients_c_campaign_snapshot
       (campaign_id, snapshot_type, admin_count, user_count, mfa_percentage, admin_mfa_percentage,
        user_mfa_percentage, mfa_enabled_count, mfa_disabled_count, snapshot_data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
     RETURNING id, snapshot_type, created_at`,
    [
      campaignId,
      type,
      summary.admins,
      summary.population,
      summary.rate ?? 0,
      summary.adminRate ?? 0,
      summary.rate ?? 0,
      summary.covered,
      summary.pending,
      JSON.stringify(data),
    ],
  );
  return result.rows[0];
}

async function insertPoint(db, campaignId, source, summary, capturedAt) {
  const point = pointFromSummary(summary);
  await db.query(
    `INSERT INTO v_b_clients_c_campaign_points
       (campaign_id, captured_at, source, population, covered, admins, admins_covered,
        phishing_resistant, excluded)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      campaignId,
      capturedAt,
      source,
      point.population,
      point.covered,
      point.admins,
      point.admins_covered,
      point.phishing_resistant,
      point.excluded,
    ],
  );
}

export function actorFromRequest(req) {
  const user = req?.user || {};
  return {
    id: user.id || user.user_id || null,
    name: user.name || user.username || user.email || null,
  };
}

export async function logCampaignEvent(campaignId, type, actor = null, payload = {}, db = pool) {
  try {
    await db.query(
      `INSERT INTO v_b_clients_c_campaign_events (campaign_id, type, actor_id, actor_name, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        campaignId,
        type,
        actor?.id ? String(actor.id) : null,
        actor?.name || null,
        JSON.stringify(payload || {}),
      ],
    );
  } catch (err) {
    console.warn("[mfa-campaign] event log failed:", err?.message || err);
  }
}

/**
 * Relève l'état du tenant et l'enregistre.
 * - `as` : instantané supplémentaire à figer (`start` ou `end`), en plus de `current` ;
 * - `point` : ajoute un point à la courbe (campagne lancée).
 */
export async function recordCampaignCapture(
  campaign,
  { as = null, point = true, source = "manual" } = {},
) {
  const data = await captureTenantMfaState({
    clientId: campaign.client_id,
    credentialId: campaign.azure_credential_id,
    tenantId: campaign.tenant_id,
  });
  const config = campaignConfig(campaign);
  const summary = summarizeUsers(data, config);
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await storeSnapshot(db, campaign.id, "current", data, summary);
    if (as) await storeSnapshot(db, campaign.id, as, data, summary);
    if (point) await insertPoint(db, campaign.id, source, summary, data.capturedAt);
    await db.query(
      `UPDATE v_b_clients_c_campaign
          SET last_capture_at = $2,
              tenant_id = COALESCE(tenant_id, $3),
              azure_credential_id = COALESCE(azure_credential_id, $4),
              global_progress = $5,
              updated_at = NOW()
        WHERE id = $1`,
      [
        campaign.id,
        data.capturedAt,
        data.tenant?.id || null,
        data.credentialId || null,
        Math.round(summary.rate ?? 0),
      ],
    );
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    db.release();
  }
  return { data, summary };
}

/** Fige le dernier relevé `current` comme instantané `start`/`end` (repli sans Graph). */
export async function promoteCurrentSnapshot(campaign, as) {
  const { current } = await loadSnapshots(campaign.id, ["current"]);
  if (!current) return null;
  const data = parseSnapshotData(current);
  const summary = summarizeUsers(data, campaignConfig(campaign));
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await storeSnapshot(db, campaign.id, as, data, summary);
    await db.query("COMMIT");
  } catch (err) {
    await db.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    db.release();
  }
  return { data, summary };
}

export async function loadPoints(campaignId) {
  const result = await pool.query(
    `SELECT captured_at, source, population, covered, admins, admins_covered, phishing_resistant, excluded
       FROM v_b_clients_c_campaign_points
      WHERE campaign_id = $1
      ORDER BY captured_at ASC, id ASC`,
    [campaignId],
  );
  return result.rows.map((row) => ({
    at: row.captured_at,
    source: row.source,
    population: row.population,
    covered: row.covered,
    admins: row.admins,
    adminsCovered: row.admins_covered,
    phishingResistant: row.phishing_resistant,
    excluded: row.excluded,
    rate: row.population ? Math.round((row.covered / row.population) * 1000) / 10 : null,
    adminRate: row.admins ? Math.round((row.admins_covered / row.admins) * 1000) / 10 : null,
  }));
}

export async function loadEvents(campaignId, limit = 300) {
  const result = await pool.query(
    `SELECT id, created_at, type, actor_id, actor_name, payload
       FROM v_b_clients_c_campaign_events
      WHERE campaign_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT $2`,
    [campaignId, limit],
  );
  return result.rows;
}

/** Taux de début / courant / fin pour les listes (sans charger les comptes). */
export async function loadListSummaries(campaignIds) {
  if (!campaignIds.length) return new Map();
  const result = await pool.query(
    `SELECT DISTINCT ON (campaign_id, snapshot_type)
            campaign_id, snapshot_type, user_count, mfa_enabled_count, admin_count,
            admin_mfa_percentage, created_at
       FROM v_b_clients_c_campaign_snapshot
      WHERE campaign_id = ANY($1::int[])
      ORDER BY campaign_id, snapshot_type, created_at DESC, id DESC`,
    [campaignIds],
  );
  const map = new Map();
  for (const row of result.rows) {
    const entry = map.get(row.campaign_id) || {};
    const population = Number(row.user_count) || 0;
    const covered = Number(row.mfa_enabled_count) || 0;
    entry[row.snapshot_type] = {
      population,
      covered,
      rate: population ? Math.round((covered / population) * 1000) / 10 : null,
      admins: Number(row.admin_count) || 0,
      adminRate: row.admin_mfa_percentage != null ? Number(row.admin_mfa_percentage) : null,
      at: row.created_at,
    };
    map.set(row.campaign_id, entry);
  }
  return map;
}

/**
 * Relevé quotidien des campagnes MFA en cours : un point par jour sur la courbe de
 * progression, sans action de l'utilisateur. Une campagne à la fois, jamais en parallèle ;
 * un tenant en erreur est retenté au tour suivant.
 */
import { pool } from "../../database/db.js";
import { canRunAutoSchemaMigrations } from "../../utils/platform/setupState.js";
import { isCommunity } from "../../utils/platform/edition.js";
import { loadCampaign, logCampaignEvent, recordCampaignCapture } from "./mfaCampaignService.js";

const TICK_MS = 60 * 60 * 1000;
const FIRST_RUN_DELAY_MS = 3 * 60 * 1000;
const CAPTURE_INTERVAL_HOURS = 20;

let timer = null;
let firstRunTimer = null;
let tickInFlight = false;

async function dueCampaignIds() {
  const result = await pool.query(
    `SELECT id FROM v_b_clients_c_campaign
      WHERE status = 'active'
        AND launched_at IS NOT NULL
        AND (last_capture_at IS NULL OR last_capture_at < NOW() - ($1 || ' hours')::interval)
      ORDER BY last_capture_at ASC NULLS FIRST
      LIMIT 50`,
    [String(CAPTURE_INTERVAL_HOURS)],
  );
  return result.rows.map((row) => row.id);
}

export async function runMfaCampaignCaptures() {
  const ids = await dueCampaignIds();
  const summary = { captured: 0, failed: 0 };
  for (const id of ids) {
    const campaign = await loadCampaign(id);
    if (!campaign || campaign.status !== "active") continue;
    try {
      await recordCampaignCapture(campaign, { source: "auto" });
      summary.captured += 1;
    } catch (err) {
      summary.failed += 1;
      // On note l'échec pour ne pas retenter ce tenant à chaque tour de l'heure.
      await pool
        .query(`UPDATE v_b_clients_c_campaign SET last_capture_at = NOW() WHERE id = $1`, [id])
        .catch(() => {});
      await logCampaignEvent(id, "sync_failed", null, {
        code: err?.code || "error",
        message: String(err?.message || err).slice(0, 200),
      });
    }
  }
  return summary;
}

async function runTick() {
  if (tickInFlight) return;
  tickInFlight = true;
  try {
    // MFA campaigns read Microsoft 365 (Graph), a Pro integration.
    if (isCommunity()) return;
    if (!(await canRunAutoSchemaMigrations())) return;
    const summary = await runMfaCampaignCaptures();
    if (summary.failed) {
      console.warn(`[mfa-campaign-poller] ${summary.failed} relevé(s) en échec`);
    }
  } catch (err) {
    if (err?.code !== "42P01" && err?.code !== "42703") {
      console.error("[mfa-campaign-poller]", err?.message || err);
    }
  } finally {
    tickInFlight = false;
  }
}

export function startMfaCampaignPoller() {
  if (timer) return;
  firstRunTimer = setTimeout(() => {
    firstRunTimer = null;
    runTick();
  }, FIRST_RUN_DELAY_MS);
  timer = setInterval(runTick, TICK_MS);
}

export function stopMfaCampaignPoller() {
  if (firstRunTimer) clearTimeout(firstRunTimer);
  if (timer) clearInterval(timer);
  firstRunTimer = null;
  timer = null;
}

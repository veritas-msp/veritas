/**
 * HYCU → centre de supervision.
 *
 * Budget : 1 authentification + 1 lecture de la liste des jobs par relevé, pour tous les
 * clients (identifiants HYCU globaux). Les jobs sont rattachés aux sauvegardes Veritas
 * par `v_b_clients_m_save.hycu_job_uuid` (mapping déjà fait dans la fiche client).
 */
import { pool } from "../../../database/db.js";
import { isHycuIntegrationEnabled } from "../../integrations/hycuIntegrationStatus.js";
import {
  authenticateHycu,
  getHycuSettingsFromStore,
  listHycuJobs,
} from "../../../routes/integrations/hycu/utils.js";
import { buildIntegrationAlert, reconcileIntegrationAlerts } from "./reconcile.js";

const HYCU_PREFIX = "hycu:";
const SOURCE = "hycu";
const FAMILY = "save";
const MAX_AGE_HOURS = Math.max(
  6,
  Number.parseInt(process.env.HYCU_BACKUP_MAX_AGE_HOURS || "48", 10) || 48,
);

/** Classe un statut HYCU libre : "critical", "warning" ou null (OK / inconnu). */
export function classifyHycuStatus(status) {
  const s = String(status || "")
    .trim()
    .toLowerCase();
  if (!s) return null;
  if (/(fail|error|abort|cancel|expired|not_?protected|unprotected|missed)/.test(s)) {
    return "critical";
  }
  if (/(warn|partial|degraded|skipped)/.test(s)) return "warning";
  return null;
}

/** Alertes d'un client à partir de ses sauvegardes mappées et des jobs HYCU (pure). */
export function buildHycuAlerts({
  clientId,
  clientName,
  saves = [],
  jobsByUuid,
  now = Date.now(),
}) {
  const alerts = [];
  for (const save of saves) {
    const job = jobsByUuid.get(String(save.jobUuid).toLowerCase());
    if (!job) continue;
    const name = save.name || job.name || "Sauvegarde HYCU";
    const common = {
      prefix: HYCU_PREFIX,
      source: SOURCE,
      clientId,
      clientName,
      family: FAMILY,
      scope: `job-${save.jobUuid}`,
      equipmentId: save.id,
      equipmentName: name,
      meta: {
        hycuJobUuid: save.jobUuid,
        hycuJobName: job.name || null,
        hycuStatus: job.status || null,
      },
    };
    const severity = classifyHycuStatus(job.status);
    if (severity) {
      alerts.push(
        buildIntegrationAlert({
          ...common,
          key: "job-status",
          severity,
          service: "Sauvegarde HYCU",
          output: `Job ${job.name || save.jobUuid} : statut ${job.status}`,
          criterionKey: "backup_failed",
        }),
      );
      continue;
    }
    const last = job.lastBackupAt ? new Date(job.lastBackupAt).getTime() : NaN;
    const ageHours = Number.isFinite(last) ? Math.floor((now - last) / 3600000) : null;
    if (ageHours != null && ageHours > MAX_AGE_HOURS) {
      alerts.push(
        buildIntegrationAlert({
          ...common,
          key: "job-age",
          severity: ageHours > MAX_AGE_HOURS * 2 ? "critical" : "warning",
          service: "Sauvegarde HYCU",
          output: `Dernière sauvegarde il y a ${ageHours} h (limite ${MAX_AGE_HOURS} h)`,
          criterionKey: "backup_age",
        }),
      );
    }
  }
  return alerts;
}

let runCache = null;

async function jobsForThisRun() {
  // Les clients d'un même relevé partagent une seule lecture HYCU (cache de 5 min).
  if (runCache && Date.now() - runCache.at < 5 * 60 * 1000) return runCache.jobs;
  const auth = await authenticateHycu(await getHycuSettingsFromStore());
  const jobs = await listHycuJobs(auth, { limit: 2000 });
  const map = new Map();
  for (const job of Array.isArray(jobs) ? jobs : jobs?.items || []) {
    if (job?.uuid) map.set(String(job.uuid).toLowerCase(), job);
  }
  runCache = { at: Date.now(), jobs: map };
  return map;
}

async function listHycuTargets() {
  if (!(await isHycuIntegrationEnabled().catch(() => false))) return [];
  runCache = null;
  const { rows } = await pool.query(
    `SELECT s.id, s.client_id, s.name, c.name AS client_name,
            COALESCE(NULLIF(s.hycu_job_uuid, ''), s.data->>'hycu_job_uuid',
                     s.data->'hycuMapping'->>'hycu_job_uuid', s.data->'hycuMapping'->>'uuid') AS job_uuid
       FROM v_b_clients_m_save s
       JOIN v_b_clients c ON c.id = s.client_id
      WHERE COALESCE(s.is_active, TRUE) = TRUE`,
  );
  const byClient = new Map();
  for (const row of rows) {
    if (!row.job_uuid) continue;
    const target = byClient.get(row.client_id) || {
      clientId: row.client_id,
      clientName: row.client_name,
      saves: [],
    };
    target.saves.push({ id: row.id, name: row.name, jobUuid: String(row.job_uuid) });
    byClient.set(row.client_id, target);
  }
  return [...byClient.values()];
}

async function reconcileHycuTarget(target) {
  const jobsByUuid = await jobsForThisRun();
  const desired = buildHycuAlerts({ ...target, jobsByUuid });
  return reconcileIntegrationAlerts({
    prefix: HYCU_PREFIX,
    clientId: target.clientId,
    desired,
    reason: "hycu_ok",
  });
}

export const hycuAlertSource = {
  id: "hycu",
  proOnly: true,
  defaultMinutes: 30,
  listTargets: listHycuTargets,
  reconcileTarget: reconcileHycuTarget,
};

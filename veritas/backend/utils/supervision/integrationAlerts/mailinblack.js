/**
 * Mailinblack → centre de supervision : service suspendu / inactif, contrat qui expire.
 *
 * Budget : 1 lecture « client » Mailinblack par organisation mappée et par relevé
 * (cadence quotidienne par défaut : ce sont des états lents).
 */
import { pool } from "../../../database/db.js";
import { resolveMailinblackCredentials } from "../../integrations/mailinblackCredentials.js";
import { mailinblackGetCustomer } from "../../integrations/mailinblackApi.js";
import {
  buildIntegrationAlert,
  daysUntil,
  expirySeverity,
  isIntegrationConfigured,
  reconcileIntegrationAlerts,
} from "./reconcile.js";

const MAILINBLACK_PREFIX = "mib:";
const SOURCE = "mailinblack";
const FAMILY = "antispam";
const STALE_MINUTES = 3 * 24 * 60;

/** Statut Mailinblack qui mérite une alerte (critique). */
export function isMailinblackStatusDown(status) {
  const s = String(status || "")
    .trim()
    .toLowerCase();
  if (!s) return false;
  return /(suspend|inactive|disabled|blocked|expired|terminated|resili|cancel)/.test(s);
}

/** Alertes d'une organisation Mailinblack (pure). */
export function buildMailinblackAlerts({
  clientId,
  clientName,
  rowId = null,
  customerId,
  customer,
  now = Date.now(),
}) {
  if (!customer) return [];
  const alerts = [];
  const label = customer.name || customer.domain || "Mailinblack";
  const common = {
    prefix: MAILINBLACK_PREFIX,
    source: SOURCE,
    clientId,
    clientName,
    family: FAMILY,
    scope: `cust-${customerId}`,
    equipmentId: rowId,
    equipmentName: label,
    domain: "devices",
    staleAfterMinutes: STALE_MINUTES,
    meta: { mailinblackCustomerId: customerId, expiration: customer.expiration || null },
  };
  if (isMailinblackStatusDown(customer.status)) {
    alerts.push(
      buildIntegrationAlert({
        ...common,
        key: "service-status",
        severity: "critical",
        service: "Mailinblack : service inactif",
        output: `Protection Mailinblack « ${label} » : statut ${customer.status}`,
        criterionKey: "antispam_down",
      }),
    );
  }
  const days = daysUntil(customer.expiration, now);
  const severity = expirySeverity(days, { warnDays: 30, criticalDays: 7 });
  if (severity) {
    alerts.push(
      buildIntegrationAlert({
        ...common,
        key: "contract-expiry",
        severity,
        service: "Mailinblack : contrat",
        output:
          days < 0
            ? `Contrat Mailinblack expiré depuis ${-days} j`
            : `Contrat Mailinblack expire dans ${days} j (${String(customer.expiration).slice(0, 10)})`,
        criterionKey: "license_expiring",
      }),
    );
  }
  return alerts;
}

function solutionsOf(row) {
  const data = row.data && typeof row.data === "object" ? row.data : {};
  const list = Array.isArray(data.solutions) && data.solutions.length ? data.solutions : [data];
  return list.filter(
    (s) =>
      s &&
      s.customerId &&
      (String(s.providerId || "").toLowerCase() === "mailinblack" ||
        /mailinblack/i.test(String(s.logiciel || s.solution || ""))),
  );
}

async function listMailinblackTargets() {
  const configured =
    (await isIntegrationConfigured("INTEGRATION_MAILINBLACK_ENABLED", ["MAILINBLACK_API_KEY"])) ||
    (await pool
      .query("SELECT 1 FROM v_b_clients_mailinblack LIMIT 1")
      .then((r) => r.rowCount > 0)
      .catch(() => false));
  if (!configured) return [];
  const { rows } = await pool.query(
    `SELECT a.id, a.client_id, a.data, c.name AS client_name
       FROM v_b_clients_m_antispam a
       JOIN v_b_clients c ON c.id = a.client_id
      WHERE COALESCE(a.is_active, TRUE) = TRUE AND a.data IS NOT NULL`,
  );
  const byClient = new Map();
  for (const row of rows) {
    for (const s of solutionsOf(row)) {
      const target = byClient.get(row.client_id) || {
        clientId: row.client_id,
        clientName: row.client_name,
        customers: [],
      };
      target.customers.push({
        rowId: row.id,
        customerId: String(s.customerId),
        tenantId: s.mappingMode === "dedicated" ? s.mailinblackTenantId || null : null,
      });
      byClient.set(row.client_id, target);
    }
  }
  return [...byClient.values()];
}

async function reconcileMailinblackTarget(target) {
  const desired = [];
  const scopes = [];
  for (const c of target.customers) {
    const creds = await resolveMailinblackCredentials({
      clientId: target.clientId,
      mailinblackTenantId: c.tenantId,
    }).catch(() => null);
    if (!creds?.apiUrl) continue;
    const customer = await mailinblackGetCustomer(creds.apiUrl, creds, c.customerId).catch(
      () => null,
    );
    if (!customer) continue; // non relu : ses alertes restent en place
    scopes.push(`cust-${c.customerId}`);
    desired.push(
      ...buildMailinblackAlerts({
        clientId: target.clientId,
        clientName: target.clientName,
        rowId: c.rowId,
        customerId: c.customerId,
        customer,
      }),
    );
  }
  if (!scopes.length) return { open: 0, resolved: 0 };
  return reconcileIntegrationAlerts({
    prefix: MAILINBLACK_PREFIX,
    clientId: target.clientId,
    desired,
    reason: "mailinblack_ok",
    scopes,
  });
}

export const mailinblackAlertSource = {
  id: "mailinblack",
  defaultMinutes: 24 * 60,
  listTargets: listMailinblackTargets,
  reconcileTarget: reconcileMailinblackTarget,
};

/**
 * OVH → centre de supervision : noms de domaine qui expirent ou dont le service est
 * suspendu.
 *
 * Budget : 2 appels par domaine (`/domain/{d}` + `/serviceInfos`), une fois par jour par
 * défaut. Pas de relecture de la liste des domaines ni des zones DNS.
 * Avec renouvellement automatique, on n'alerte qu'à l'approche immédiate de l'échéance
 * (le renouvellement a probablement échoué) ; sinon dès 30 jours.
 */
import { pool } from "../../database/db.js";
import { fetchOvhDomainDetails } from "../../routes/integrations/ovh.js";
import {
  buildIntegrationAlert,
  daysUntil,
  expirySeverity,
  isIntegrationConfigured,
  reconcileIntegrationAlerts,
} from "./reconcile.js";

export const OVH_PREFIX = "ovh:";
const SOURCE = "ovh";
const FAMILY = "ndd";
const STALE_MINUTES = 3 * 24 * 60;

/** Alertes d'un domaine OVH (pure). */
export function buildOvhDomainAlerts({
  clientId,
  clientName,
  rowId = null,
  details,
  now = Date.now(),
}) {
  if (!details?.domain) return [];
  const alerts = [];
  const domain = details.domain;
  const common = {
    prefix: OVH_PREFIX,
    source: SOURCE,
    clientId,
    clientName,
    family: FAMILY,
    scope: `dom-${domain}`,
    equipmentId: rowId,
    equipmentName: domain,
    staleAfterMinutes: STALE_MINUTES,
    meta: {
      domainName: domain,
      expiration: details.expiration || null,
      autoRenew: Boolean(details.autoRenew),
      renewalMode: details.renewalMode || null,
    },
  };
  const status = String(details.serviceStatus || "").toLowerCase();
  if (/(expired|suspended|unpaid|pendingdebt)/.test(status)) {
    alerts.push(
      buildIntegrationAlert({
        ...common,
        key: "service-status",
        severity: "critical",
        service: `Domaine ${domain}`,
        output: `Service OVH du domaine ${domain} : ${details.serviceStatus}`,
        criterionKey: "domain_expiring",
      }),
    );
  }
  const days = daysUntil(details.expiration, now);
  const severity =
    details.autoRenew && !details.deleteAtExpiration
      ? expirySeverity(days, { warnDays: 3, criticalDays: 0 })
      : expirySeverity(days, { warnDays: 30, criticalDays: 7 });
  if (severity) {
    const when = String(details.expiration).slice(0, 10);
    alerts.push(
      buildIntegrationAlert({
        ...common,
        key: "expiry",
        severity,
        service: `Domaine ${domain}`,
        output:
          days < 0
            ? `Le domaine ${domain} a expiré le ${when}`
            : `Le domaine ${domain} expire dans ${days} j (${when})` +
              (details.autoRenew
                ? " malgré le renouvellement automatique"
                : ", sans renouvellement automatique") +
              (details.deleteAtExpiration ? " — suppression prévue à l'échéance" : ""),
        criterionKey: "domain_expiring",
      }),
    );
  }
  return alerts;
}

function domainNameOf(row) {
  const data = row.data && typeof row.data === "object" ? row.data : {};
  return String(data.nom || data.name || data.domain || data.domaine || row.name || "")
    .trim()
    .toLowerCase();
}

export async function listOvhTargets() {
  const configured = await isIntegrationConfigured("INTEGRATION_OVH_ENABLED", [
    "OVH_APPLICATION_KEY",
    "OVH_APPLICATION_SECRET",
    "OVH_CONSUMER_KEY",
  ]);
  if (!configured) return [];
  const { rows } = await pool.query(
    `SELECT n.id, n.client_id, n.name, n.data, c.name AS client_name
       FROM v_b_clients_m_ndd n
       JOIN v_b_clients c ON c.id = n.client_id
      WHERE COALESCE(n.is_active, TRUE) = TRUE
        AND (LOWER(COALESCE(n.data->>'providerId', '')) = 'ovh'
             OR LOWER(COALESCE(n.data->>'registrar', '')) = 'ovh')`,
  );
  const byClient = new Map();
  for (const row of rows) {
    const domain = domainNameOf(row);
    if (!domain || !domain.includes(".")) continue;
    const target = byClient.get(row.client_id) || {
      clientId: row.client_id,
      clientName: row.client_name,
      domains: [],
    };
    target.domains.push({ rowId: row.id, domain });
    byClient.set(row.client_id, target);
  }
  return [...byClient.values()];
}

export async function reconcileOvhTarget(target) {
  const desired = [];
  const scopes = [];
  for (const d of target.domains) {
    const details = await fetchOvhDomainDetails(d.domain, [], { resolveFromList: false }).catch(
      () => null,
    );
    if (!details) continue; // non relu : on garde l'état précédent
    scopes.push(`dom-${d.domain}`);
    desired.push(
      ...buildOvhDomainAlerts({
        clientId: target.clientId,
        clientName: target.clientName,
        rowId: d.rowId,
        details,
      }),
    );
    // Garde la fiche à jour (échéance affichée dans l'onglet Domaines).
    if (details.expiration) {
      await pool
        .query(
          `UPDATE v_b_clients_m_ndd
              SET data = COALESCE(data, '{}'::jsonb) || jsonb_build_object('expiration', $2::text, 'expirationDate', $2::text),
                  updated_at = NOW()
            WHERE id = $1 AND COALESCE(data->>'expiration', '') IS DISTINCT FROM $2::text`,
          [d.rowId, details.expiration],
        )
        .catch(() => {});
    }
  }
  if (!scopes.length) return { open: 0, resolved: 0 };
  return reconcileIntegrationAlerts({
    prefix: OVH_PREFIX,
    clientId: target.clientId,
    desired,
    reason: "ovh_ok",
    scopes,
  });
}

export const ovhAlertSource = {
  id: "ovh",
  defaultMinutes: 24 * 60,
  listTargets: listOvhTargets,
  reconcileTarget: reconcileOvhTarget,
};

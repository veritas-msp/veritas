/**
 * Bitdefender GravityZone → centre de supervision.
 *
 * Budget d'appels par entreprise GravityZone et par relevé :
 * - `licensing/getLicenseInfo` : 1 appel ;
 * - `network/getEndpointsList` : 1 appel par page de 100 postes ;
 * - `network/getManagedEndpointDetails` : seul moyen de connaître infection / signatures.
 *   Plafonné à `BITDEFENDER_DETAILS_PER_RUN` postes par entreprise et par relevé, en
 *   tourniquet : un parc de 300 postes est couvert en 3 relevés. Seuls les postes relus
 *   peuvent voir leurs alertes résolues.
 */
import { pool } from "../../database/db.js";
import fetch from "node-fetch";
import { resolveBitdefenderCredentials } from "../bitdefenderCredentials.js";
import {
  buildIntegrationAlert,
  daysUntil,
  expirySeverity,
  reconcileIntegrationAlerts,
} from "./reconcile.js";

export const BITDEFENDER_PREFIX = "bd:";
const SOURCE = "bitdefender";
const FAMILY = "antivirus";
const DETAILS_PER_RUN = Math.max(
  0,
  Number.parseInt(process.env.BITDEFENDER_DETAILS_PER_RUN || "100", 10) || 100,
);
const OFFLINE_WARN_DAYS = 14;
const cursorByCompany = new Map();

async function rpc(apiUrl, apiKey, apiName, method, params = {}) {
  const base = String(apiUrl || "").replace(/\/+$/, "");
  const response = await fetch(`${base}/v1.0/jsonrpc/${apiName}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`,
    },
    body: JSON.stringify({ params, jsonrpc: "2.0", method, id: `veritas-${Date.now()}` }),
    timeout: 30000,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) {
    throw new Error(
      data?.error?.message || data?.error?.data?.details || `HTTP ${response.status}`,
    );
  }
  return data?.result;
}

function pickLicenseExpiration(info) {
  if (!info) return null;
  for (const key of ["expiryDate", "expirationDate", "expiration", "validUntil", "endDate"]) {
    if (info[key]) return info[key];
  }
  return info.validity?.endDate || null;
}

function pickLicenseSlots(info) {
  if (!info) return { total: null, used: null };
  const total =
    info.totalSlots ?? (typeof info.slots === "object" ? info.slots?.total : info.slots) ?? null;
  const used = info.usedSlots ?? (typeof info.slots === "object" ? info.slots?.used : null) ?? null;
  return {
    total: Number.isFinite(Number(total)) ? Number(total) : null,
    used: Number.isFinite(Number(used)) ? Number(used) : null,
  };
}

/** Alertes d'une entreprise GravityZone à partir des données relues (fonction pure). */
export function buildBitdefenderAlerts({
  clientId,
  clientName,
  companyId,
  companyName,
  license,
  endpoints = [],
  now = Date.now(),
}) {
  const alerts = [];
  const base = { prefix: BITDEFENDER_PREFIX, source: SOURCE, clientId, clientName, family: FAMILY };
  const label = companyName || "GravityZone";
  if (license) {
    const expiration = pickLicenseExpiration(license);
    const days = daysUntil(expiration, now);
    const severity = expirySeverity(days, { warnDays: 30, criticalDays: 7 });
    if (severity) {
      alerts.push(
        buildIntegrationAlert({
          ...base,
          scope: `company-${companyId}`,
          key: "license-expiry",
          severity,
          service: `Licence Bitdefender ${label}`,
          output:
            days < 0
              ? `Licence expirée depuis ${-days} j (${String(expiration).slice(0, 10)})`
              : `Licence expire dans ${days} j (${String(expiration).slice(0, 10)})`,
          equipmentName: label,
          criterionKey: "license_expiring",
          meta: { bitdefenderCompanyId: companyId, expiration },
        }),
      );
    }
    const { total, used } = pickLicenseSlots(license);
    if (total && used != null && used > total) {
      alerts.push(
        buildIntegrationAlert({
          ...base,
          scope: `company-${companyId}`,
          key: "license-overuse",
          severity: "warning",
          service: `Licences Bitdefender ${label}`,
          output: `${used} postes protégés pour ${total} licences`,
          equipmentName: label,
          criterionKey: "license_overuse",
          meta: { bitdefenderCompanyId: companyId, licensesTotal: total, licensesUsed: used },
        }),
      );
    }
  }
  for (const endpoint of endpoints) {
    if (!endpoint?.checked) continue;
    const name = endpoint.name || endpoint.id;
    const common = {
      ...base,
      scope: `ep-${endpoint.id}`,
      equipmentName: name,
      meta: { bitdefenderCompanyId: companyId, bitdefenderEndpointId: endpoint.id },
    };
    if (endpoint.infected) {
      alerts.push(
        buildIntegrationAlert({
          ...common,
          key: "infected",
          severity: "critical",
          service: "Antivirus : poste infecté",
          output: `${name} est signalé infecté par Bitdefender`,
          criterionKey: "antivirus_threat",
        }),
      );
    } else if (endpoint.malwareDetected) {
      alerts.push(
        buildIntegrationAlert({
          ...common,
          key: "malware-detected",
          severity: "warning",
          service: "Antivirus : menace détectée",
          output: `Bitdefender a détecté une menace sur ${name}`,
          criterionKey: "antivirus_threat",
        }),
      );
    }
    if (endpoint.signatureOutdated) {
      alerts.push(
        buildIntegrationAlert({
          ...common,
          key: "signatures-outdated",
          severity: "warning",
          service: "Antivirus : signatures obsolètes",
          output: `Les signatures de ${name} ne sont pas à jour`,
          criterionKey: "antivirus_outdated",
        }),
      );
    }
    const offlineDays = endpoint.lastSeen ? -daysUntil(endpoint.lastSeen, now) : null;
    if (endpoint.state === 2 && offlineDays != null && offlineDays >= OFFLINE_WARN_DAYS) {
      alerts.push(
        buildIntegrationAlert({
          ...common,
          key: "offline",
          severity: "warning",
          service: "Antivirus : poste injoignable",
          output: `${name} n'a pas contacté GravityZone depuis ${offlineDays} j`,
          criterionKey: "antivirus_offline",
        }),
      );
    }
  }
  return alerts;
}

function solutionsOf(row) {
  const data = row.data && typeof row.data === "object" ? row.data : {};
  const list = Array.isArray(data.solutions) && data.solutions.length ? data.solutions : [data];
  return list.filter(
    (s) =>
      s &&
      s.companyId &&
      (String(s.providerId || "").toLowerCase() === "bitdefender" ||
        /bitdefender|gravityzone/i.test(String(s.solution || ""))),
  );
}

export async function listBitdefenderTargets() {
  const { rows } = await pool.query(
    `SELECT a.client_id, a.data, c.name AS client_name
       FROM v_b_clients_m_antivirus a
       JOIN v_b_clients c ON c.id = a.client_id
      WHERE COALESCE(a.is_active, TRUE) = TRUE AND a.data IS NOT NULL`,
  );
  const byClient = new Map();
  for (const row of rows) {
    for (const s of solutionsOf(row)) {
      const target = byClient.get(row.client_id) || {
        clientId: row.client_id,
        clientName: row.client_name,
        companies: new Map(),
      };
      target.companies.set(String(s.companyId), {
        companyId: String(s.companyId),
        companyName: s.companyName || null,
        tenantId: s.mappingMode === "dedicated" ? s.bitdefenderTenantId || null : null,
      });
      byClient.set(row.client_id, target);
    }
  }
  return [...byClient.values()].map((t) => ({ ...t, companies: [...t.companies.values()] }));
}

async function listEndpoints(apiUrl, apiKey, companyId) {
  const all = [];
  for (let page = 1; page <= 20; page += 1) {
    const result = await rpc(apiUrl, apiKey, "network", "getEndpointsList", {
      parentId: companyId,
      page,
      perPage: 100,
      filters: { depth: { allItemsRecursively: true } },
    });
    const items = Array.isArray(result?.items) ? result.items : [];
    all.push(...items);
    if (items.length < 100 || (result?.pagesCount && page >= result.pagesCount)) break;
  }
  return all;
}

async function checkEndpoints(apiUrl, apiKey, companyId, endpoints) {
  const managed = endpoints.filter((e) => e?.id && e.isManaged !== false);
  if (!managed.length || !DETAILS_PER_RUN) return [];
  const start = (cursorByCompany.get(companyId) || 0) % managed.length;
  const slice = [];
  for (let i = 0; i < Math.min(DETAILS_PER_RUN, managed.length); i += 1) {
    slice.push(managed[(start + i) % managed.length]);
  }
  cursorByCompany.set(companyId, start + slice.length);
  const out = [];
  for (const endpoint of slice) {
    try {
      const d = await rpc(apiUrl, apiKey, "network", "getManagedEndpointDetails", {
        endpointId: endpoint.id,
      });
      out.push({
        id: endpoint.id,
        name: endpoint.name || endpoint.label || d?.name || null,
        checked: true,
        infected: Boolean(d?.malwareStatus?.infected),
        malwareDetected: Boolean(d?.malwareStatus?.detection),
        signatureOutdated: Boolean(d?.agent?.signatureOutdated),
        state: d?.state ?? null,
        lastSeen: d?.lastSeen || d?.lastSeenDate || null,
      });
    } catch {
      // Poste non relu : ses alertes restent telles quelles jusqu'au prochain passage.
    }
  }
  return out;
}

export async function reconcileBitdefenderTarget(target) {
  let open = 0;
  let resolved = 0;
  for (const company of target.companies) {
    const creds = await resolveBitdefenderCredentials({
      clientId: target.clientId,
      bitdefenderTenantId: company.tenantId,
    });
    if (!creds?.apiUrl || !creds?.apiKey) continue;
    const license = await rpc(creds.apiUrl, creds.apiKey, "licensing", "getLicenseInfo", {
      companyId: company.companyId,
    }).catch(() => null);
    const endpoints = await listEndpoints(creds.apiUrl, creds.apiKey, company.companyId);
    const checked = await checkEndpoints(creds.apiUrl, creds.apiKey, company.companyId, endpoints);
    const desired = buildBitdefenderAlerts({
      clientId: target.clientId,
      clientName: target.clientName,
      companyId: company.companyId,
      companyName: company.companyName,
      license,
      endpoints: checked,
    });
    // Ne résout que ce qui a été relu : la licence (si lue) et les postes vérifiés.
    // Un poste disparu de la console voit aussi ses alertes résolues.
    const listedIds = new Set(endpoints.map((e) => String(e.id)));
    const { rows } = await pool.query(
      `SELECT queue_item_id FROM v_b_supervision_alerts
        WHERE queue_item_id LIKE $1 AND status = ANY($2) AND deleted_at IS NULL`,
      [`${BITDEFENDER_PREFIX}${target.clientId}:ep-%`, ["open", "acked", "linked"]],
    );
    const gone = rows
      .map((r) => /:ep-([^:]+):/.exec(r.queue_item_id)?.[1])
      .filter((id) => id && !listedIds.has(id))
      .map((id) => `ep-${id}`);
    const scopes = [
      ...(license ? [`company-${company.companyId}`] : []),
      ...checked.map((e) => `ep-${e.id}`),
      ...gone,
    ];
    const result = scopes.length
      ? await reconcileIntegrationAlerts({
          prefix: BITDEFENDER_PREFIX,
          clientId: target.clientId,
          desired,
          reason: "bitdefender_ok",
          scopes,
        })
      : { open: 0, resolved: 0 };
    open += result.open;
    resolved += result.resolved;
  }
  return { open, resolved };
}

export const bitdefenderAlertSource = {
  id: "bitdefender",
  defaultMinutes: 60,
  listTargets: listBitdefenderTargets,
  reconcileTarget: reconcileBitdefenderTarget,
};

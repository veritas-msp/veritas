/**
 * Données des tableaux de bord intégrés pour l'export global Cyber & Cloud : lecture en
 * direct comme à l'ouverture de la vue, sinon dernière synchronisation enregistrée. Rien
 * n'est écrit (l'export ne met pas à jour l'historique des solutions).
 */
import {
  fetchBitdefenderEnrichedEndpoints,
  fetchBitdefenderStatistics,
  fetchGravityZoneDashboard,
} from "../../../../api/integrations/clientBitdefender";
import { fetchMailinblackDashboard } from "../../../../api/integrations/clientMailinblack";
import { normalizeAntivirusEventLog } from "../antivirusEventLogUtils";
import { normalizeAntispamEventLog } from "../antispamEventLogUtils";
import {
  fetchMicrosoftTenantMfaDetails,
  fetchMicrosoftTenantSnapshot,
} from "../microsoftTenantOverviewData";

const ignoreUnlessAbort = (err) => {
  if (err?.name === "AbortError") throw err;
  return null;
};

function fallbackNote(err, hasCache) {
  const reason = err?.message || "erreur inconnue";
  return hasCache
    ? `Lecture en direct impossible (${reason}) : données de la dernière synchronisation.`
    : `Données indisponibles : ${reason}.`;
}

export function hasLiveCyberIntegration(type, item) {
  if (!item) return false;
  if (type === "Antivirus") return Boolean(item.companyId);
  if (type === "Antispam") return Boolean(item.customerId);
  if (type === "TenantMicrosoft") return Boolean(item.tenantId || item.id || item.configured);
  return false;
}

export async function loadAntivirusExportData(client, item, { signal } = {}) {
  const cached = item?.syncData || {};
  const base = {
    dashboard: cached.dashboard || null,
    statistics: cached.statistics || null,
    enrichedSummary: cached.enrichedSummary || null,
    enrichedEndpoints: cached.enrichedEndpoints || null,
    eventLog: normalizeAntivirusEventLog(cached.eventLog),
    lastSync: cached.lastSync || null,
  };
  const context = {
    clientId: client?.id,
    bitdefenderTenantId: item?.bitdefenderTenantId || null,
    mappingMode: item?.mappingMode || "reseller",
    signal,
  };
  try {
    const [dashboard, statisticsRes, enrichedRes] = await Promise.all([
      fetchGravityZoneDashboard(item.companyId, context),
      fetchBitdefenderStatistics(item.companyId, context).catch(ignoreUnlessAbort),
      fetchBitdefenderEnrichedEndpoints(item.companyId, context).catch(ignoreUnlessAbort),
    ]);
    return {
      ...base,
      dashboard,
      statistics: statisticsRes?.statistics || base.statistics,
      enrichedSummary: enrichedRes?.summary || base.enrichedSummary,
      enrichedEndpoints: enrichedRes?.endpoints || base.enrichedEndpoints,
      lastSync: dashboard?.fetchedAt || new Date().toISOString(),
    };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return { ...base, error: fallbackNote(err, Boolean(base.dashboard)) };
  }
}

export async function loadAntispamExportData(client, item, { signal } = {}) {
  const cached = item?.syncData || {};
  const base = {
    dashboard: cached.dashboard || null,
    eventLog: normalizeAntispamEventLog(cached.eventLog),
    lastSync: cached.lastSync || null,
  };
  try {
    const dashboard = await fetchMailinblackDashboard(item.customerId, {
      clientId: client?.id,
      mailinblackTenantId: item?.mailinblackTenantId || null,
      mappingMode: item?.mappingMode || "reseller",
      signal,
    });
    return {
      ...base,
      dashboard,
      lastSync: dashboard?.fetchedAt || new Date().toISOString(),
    };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return { ...base, error: fallbackNote(err, Boolean(base.dashboard)) };
  }
}

export async function loadMicrosoftTenantExportData(client, item, { signal } = {}) {
  const options = { tenantId: item?.tenantId || null, credentialId: item?.id || null };
  try {
    const { snapshot, lastUpdate } = await fetchMicrosoftTenantSnapshot(client?.id, {
      ...options,
      signal,
    });
    const mfaDetails = await fetchMicrosoftTenantMfaDetails(client?.id, snapshot, options).catch(
      () => [],
    );
    return { snapshot, mfaDetails, lastUpdate };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return { snapshot: null, mfaDetails: [], lastUpdate: null, error: fallbackNote(err, false) };
  }
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchBitdefenderEnrichedEndpoints,
  fetchBitdefenderStatistics,
  fetchGravityZoneDashboard,
} from "../../../api/integrations/clientBitdefender";
import { fetchClientGeneral, fetchClientModules } from "../../../api/clients/clients";
import {
  buildAntivirusDetailNavigationPayload,
  normalizeAntivirusItem,
  persistAntivirusEventLog,
  syncAndPersistAntivirusSolution,
} from "../../EnterprisesPage/solutions/antivirusSolutionUtils";
import {
  buildAntivirusEventLogUpdate,
  normalizeAntivirusEventLog,
} from "../../EnterprisesPage/solutions/antivirusEventLogUtils";

function liveFromSync(syncData) {
  return {
    dashboard: syncData?.dashboard || null,
    statistics: syncData?.statistics || null,
    enrichedEndpoints: syncData?.enrichedEndpoints || null,
    enrichedSummary: syncData?.enrichedSummary || null,
    eventLog: normalizeAntivirusEventLog(syncData?.eventLog),
    lastSync: syncData?.lastSync || null,
  };
}

function matchesSolution(candidate, target) {
  if (!candidate || !target) return false;
  if (target.antivirusId && candidate.id != null) {
    if (String(candidate.id) === String(target.antivirusId)) return true;
  }
  if (target.id != null && candidate.id != null && String(candidate.id) === String(target.id)) {
    return true;
  }
  if (target.companyId && candidate.companyId) {
    return (
      String(candidate.companyId) === String(target.companyId) &&
      (candidate.bitdefenderTenantId || null) === (target.bitdefenderTenantId || null)
    );
  }
  return false;
}

/**
 * Données de la page détail antivirus.
 * - reprend la solution persistée (syncData) quand la navigation n'en porte pas
 *   (rechargement d'URL : seuls clientId/companyId survivent) ;
 * - lit GravityZone en direct, met à jour le journal des transitions ;
 * - « Actualiser et enregistrer » persiste tout sur la fiche entreprise.
 */
export function useAntivirusDetail(antivirusData) {
  const initial = useMemo(
    () =>
      buildAntivirusDetailNavigationPayload(null, antivirusData) ||
      normalizeAntivirusItem(antivirusData),
    [antivirusData],
  );
  const [item, setItem] = useState(initial);
  const [clientName, setClientName] = useState(initial?.clientName || null);
  const [resolving, setResolving] = useState(
    Boolean(initial?.clientId && (!initial?.syncData || !initial?.clientName)),
  );
  const [missing, setMissing] = useState(!initial);
  const [live, setLive] = useState(() => liveFromSync(initial?.syncData));
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState(null);
  const itemRef = useRef(item);
  itemRef.current = item;
  const liveRef = useRef(live);
  liveRef.current = live;
  const abortRef = useRef(null);

  const clientId = item?.clientId ?? antivirusData?.clientId ?? null;
  const companyId = item?.companyId || null;
  const isManual = Boolean(item?.isManual || item?.mappingMode === "manual") && !companyId;

  // 1. Résolution de la solution persistée et du nom de l'entreprise.
  useEffect(() => {
    setItem(initial);
    setClientName(initial?.clientName || null);
    setLive(liveFromSync(initial?.syncData));
    setMissing(!initial);
    setError(null);
    const needsSolution = Boolean(initial?.clientId && !initial?.syncData);
    const needsName = Boolean(initial?.clientId && !initial?.clientName);
    if (!needsSolution && !needsName) {
      setResolving(false);
      return undefined;
    }
    const controller = new AbortController();
    setResolving(true);
    Promise.all([
      needsSolution
        ? fetchClientModules(initial.clientId, { signal: controller.signal }).catch(() => null)
        : null,
      needsName
        ? fetchClientGeneral(initial.clientId, { signal: controller.signal }).catch(() => null)
        : null,
    ])
      .then(([modules, general]) => {
        if (controller.signal.aborted) return;
        const name = general?.name || general?.nom || initial.clientName || null;
        if (name) setClientName(name);
        if (needsSolution) {
          const solutions = modules?.equipements?.Antivirus?.solutions || [];
          const found = solutions
            .map((solution) => normalizeAntivirusItem(solution))
            .find((solution) => matchesSolution(solution, initial));
          if (found) {
            const merged = { ...found, clientId: initial.clientId, clientName: name };
            setItem(merged);
            setLive(liveFromSync(found.syncData));
          } else if (!initial.companyId && !initial.isManual) {
            setMissing(true);
          }
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setResolving(false);
      });
    return () => controller.abort();
  }, [initial]);

  const credentialContext = useMemo(
    () => ({
      clientId,
      bitdefenderTenantId: item?.bitdefenderTenantId || null,
      mappingMode: item?.mappingMode || "reseller",
    }),
    [clientId, item?.bitdefenderTenantId, item?.mappingMode],
  );

  // 2. Lecture live GravityZone (sans persistance, sauf le journal s'il change).
  const loadLive = useCallback(async () => {
    if (!companyId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError(null);
    const soft = (err) => {
      if (err?.name === "AbortError") throw err;
      return null;
    };
    try {
      const [dashboard, statisticsRes, enrichedRes] = await Promise.all([
        fetchGravityZoneDashboard(companyId, { ...credentialContext, signal }),
        fetchBitdefenderStatistics(companyId, { ...credentialContext, signal }).catch(soft),
        fetchBitdefenderEnrichedEndpoints(companyId, { ...credentialContext, signal }).catch(soft),
      ]);
      if (signal.aborted) return;
      const current = itemRef.current;
      const previous = liveRef.current;
      const nextEndpoints = enrichedRes?.endpoints || previous.enrichedEndpoints || null;
      const { eventLog, addedCount } = buildAntivirusEventLogUpdate(
        previous.eventLog,
        previous.enrichedEndpoints || current?.syncData?.enrichedEndpoints,
        nextEndpoints,
      );
      setLive({
        dashboard,
        statistics: statisticsRes?.statistics || previous.statistics,
        enrichedEndpoints: nextEndpoints,
        enrichedSummary: enrichedRes?.summary || previous.enrichedSummary,
        eventLog,
        lastSync: previous.lastSync,
        liveAt: dashboard?.fetchedAt || new Date().toISOString(),
      });
      if (addedCount > 0 && clientId && current) {
        persistAntivirusEventLog(clientId, current, eventLog, { signal }).catch((err) => {
          if (err?.name !== "AbortError") console.warn("Antivirus event log persist failed", err);
        });
      }
    } catch (err) {
      if (err?.name === "AbortError" || signal.aborted) return;
      setError(err?.message || String(err));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [companyId, credentialContext, clientId]);

  useEffect(() => {
    if (resolving || !companyId) return undefined;
    loadLive();
    return () => abortRef.current?.abort();
  }, [resolving, companyId, loadLive]);

  // 3. Synchronisation complète + enregistrement sur la fiche entreprise.
  const syncAndSave = useCallback(async () => {
    const current = itemRef.current;
    if (!clientId || !current?.companyId) return { ok: false };
    abortRef.current?.abort();
    setSyncing(true);
    setError(null);
    try {
      const result = await syncAndPersistAntivirusSolution(clientId, current);
      const syncData = result.updatedPayload?.syncData || {};
      setItem((prev) => ({ ...prev, ...result.updatedPayload, clientId, clientName }));
      setLive({
        dashboard: result.dashboard || syncData.dashboard || null,
        statistics: result.statistics || syncData.statistics || null,
        enrichedEndpoints: result.enrichedEndpoints || syncData.enrichedEndpoints || null,
        enrichedSummary: result.enrichedSummary || syncData.enrichedSummary || null,
        eventLog: normalizeAntivirusEventLog(result.eventLog || syncData.eventLog),
        lastSync: syncData.lastSync || new Date().toISOString(),
      });
      return { ok: true };
    } catch (err) {
      const message = err?.message || String(err);
      setError(message);
      return { ok: false, error: message };
    } finally {
      setSyncing(false);
    }
  }, [clientId, clientName]);

  return {
    item,
    client: { id: clientId, name: clientName },
    live,
    resolving,
    missing,
    isManual,
    loading,
    syncing,
    error,
    reload: loadLive,
    syncAndSave,
  };
}

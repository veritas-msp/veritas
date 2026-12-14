import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchMailinblackDashboard } from "../../../api/integrations/clientMailinblack";
import { fetchClientGeneral, fetchClientModules } from "../../../api/clients/clients";
import {
  buildAntispamDetailNavigationPayload,
  isManualAntispamSolution,
  normalizeAntispamItem,
  persistAntispamEventLog,
  syncAndPersistAntispamSolution,
} from "../../EnterprisesPage/solutions/antispamSolutionUtils";
import {
  buildAntispamEventLogUpdate,
  normalizeAntispamEventLog,
} from "../../EnterprisesPage/solutions/antispamEventLogUtils";
import { dropRepeatedEvents } from "./antispamDetailModel";

function liveFromSync(syncData) {
  return {
    dashboard: syncData?.dashboard || null,
    eventLog: normalizeAntispamEventLog(syncData?.eventLog),
    lastSync: syncData?.lastSync || null,
  };
}

function matchesSolution(candidate, target) {
  if (!candidate || !target) return false;
  if (target.id != null && candidate.id != null && String(candidate.id) === String(target.id)) {
    return true;
  }
  if (target.mailinblackTenantId && candidate.mailinblackTenantId) {
    if (String(candidate.mailinblackTenantId) !== String(target.mailinblackTenantId)) return false;
    return !target.customerId || String(candidate.customerId) === String(target.customerId);
  }
  return Boolean(
    target.customerId &&
    candidate.customerId &&
    String(candidate.customerId) === String(target.customerId),
  );
}

/** Après un rechargement d'URL, une saisie manuelle n'a plus d'identifiant : on retient la seule. */
function findSolution(solutions, target) {
  const normalized = solutions.map((solution) => normalizeAntispamItem(solution)).filter(Boolean);
  const direct = normalized.find((solution) => matchesSolution(solution, target));
  if (direct) return direct;
  if (target.customerId || target.mailinblackTenantId) return null;
  const manual = normalized.filter((solution) => isManualAntispamSolution(solution));
  return manual.length === 1 ? manual[0] : null;
}

/**
 * Données de la page détail antispam (Mailinblack).
 * - reprend la solution persistée (syncData) quand la navigation n'en porte pas
 *   (rechargement d'URL : seuls clientId, customerId, mailinblackTenantId… survivent) ;
 * - lit le dashboard Mailinblack en direct et met à jour le journal des changements ;
 * - « Actualiser et enregistrer » persiste tout sur la fiche entreprise.
 */
export function useAntispamDetail(antispamData) {
  const initial = useMemo(
    () =>
      buildAntispamDetailNavigationPayload(null, antispamData) ||
      normalizeAntispamItem(antispamData),
    [antispamData],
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

  const clientId = item?.clientId ?? antispamData?.clientId ?? null;
  const customerId = item?.customerId || null;
  const isManual = !customerId && Boolean(item && isManualAntispamSolution(item));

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
        if (!needsSolution) return;
        const found = findSolution(modules?.equipements?.Antispam?.solutions || [], initial);
        if (found) {
          setItem({
            ...found,
            clientId: initial.clientId,
            clientName: name,
            productName: initial.productName || found.productName,
          });
          setLive(liveFromSync(found.syncData));
        } else if (!initial.customerId) {
          setMissing(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setResolving(false);
      });
    return () => controller.abort();
  }, [initial]);

  const mappingMode = item?.mappingMode || "reseller";
  const credentialContext = useMemo(
    () => ({
      clientId,
      // Le tenant dédié n'est transmis qu'en mode dédié (sinon : identifiants globaux revendeur).
      mailinblackTenantId: mappingMode === "dedicated" ? item?.mailinblackTenantId || null : null,
    }),
    [clientId, mappingMode, item?.mailinblackTenantId],
  );

  // 2. Lecture live Mailinblack (sans persistance, sauf le journal s'il change).
  const loadLive = useCallback(async () => {
    if (!customerId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError(null);
    try {
      const dashboard = await fetchMailinblackDashboard(customerId, {
        ...credentialContext,
        signal,
      });
      if (signal.aborted) return;
      const current = itemRef.current;
      const previous = liveRef.current;
      const update = buildAntispamEventLogUpdate(
        previous.eventLog,
        previous.dashboard || current?.syncData?.dashboard,
        dashboard,
      );
      const { eventLog, addedCount } = dropRepeatedEvents(previous.eventLog, update.eventLog);
      setLive({
        dashboard,
        eventLog,
        lastSync: previous.lastSync,
        liveAt: dashboard?.fetchedAt || new Date().toISOString(),
      });
      if (addedCount > 0 && clientId && current) {
        persistAntispamEventLog(clientId, current, eventLog, { signal }).catch((err) => {
          if (err?.name !== "AbortError") console.warn("Antispam event log persist failed", err);
        });
      }
    } catch (err) {
      if (err?.name === "AbortError" || signal.aborted) return;
      setError(err?.message || String(err));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [customerId, credentialContext, clientId]);

  useEffect(() => {
    if (resolving || !customerId) return undefined;
    loadLive();
    return () => abortRef.current?.abort();
  }, [resolving, customerId, loadLive]);

  // 3. Synchronisation complète + enregistrement sur la fiche entreprise.
  const syncAndSave = useCallback(async () => {
    const current = itemRef.current;
    if (!clientId || !current?.customerId) return { ok: false };
    abortRef.current?.abort();
    setSyncing(true);
    setError(null);
    // Base du diff = dernier état lu (live), journal à jour : évite de perdre ou doubler des entrées.
    const previous = liveRef.current;
    const solution = {
      ...current,
      syncData: {
        ...(current.syncData || {}),
        dashboard: previous.dashboard || current.syncData?.dashboard || null,
        eventLog: previous.eventLog,
      },
    };
    try {
      const result = await syncAndPersistAntispamSolution(clientId, solution);
      const syncData = result.updatedPayload?.syncData || {};
      const { eventLog } = dropRepeatedEvents(
        previous.eventLog,
        normalizeAntispamEventLog(result.eventLog || syncData.eventLog),
      );
      setItem((prev) => ({ ...prev, ...result.updatedPayload, clientId, clientName }));
      setLive({
        dashboard: result.dashboard || syncData.dashboard || previous.dashboard || null,
        eventLog,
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

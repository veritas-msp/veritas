import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import API_BASE_URL from "../../../config";
import {
  deleteClientOffice365Credentials,
  getClientMfaDetails,
  getClientSecretExpiration,
  listClientOffice365Credentials,
} from "../../../api/integrations/clientOffice365";
import { fetchClientGeneral, fetchClientModules, updateClient } from "../../../api/clients/clients";
import { normalizeMfaList, pickMfaDetailsFromSnapshot } from "../mfaDetailsUtils";
import { pickCredential, pickSnapshotRecord } from "./tenantDetailModel";

const SYNC_WINDOW_DAYS = 90;

async function fetchJson(url, { signal } = {}) {
  const res = await fetch(url, { credentials: "include", signal });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.success === false) {
    const error = new Error(json?.error || `HTTP ${res.status}`);
    error.status = res.status;
    error.code = json?.errorCode || null;
    throw error;
  }
  return json;
}

function credentialQuery(tenant) {
  const params = new URLSearchParams();
  if (tenant?.azureCredentialId) params.set("azureCredentialId", String(tenant.azureCredentialId));
  if (tenant?.tenantId) params.set("tenantId", String(tenant.tenantId));
  return params;
}

function pickMfa(apiResult, snapshotData) {
  const fromApi = normalizeMfaList(apiResult?.userMfaDetails);
  if (fromApi.length) return fromApi;
  return pickMfaDetailsFromSnapshot(snapshotData);
}

const isAbort = (err) => err?.name === "AbortError";

/**
 * Données de la page détail d'un tenant Microsoft 365.
 * - résout l'identifiant Azure (par id de credential puis par tenantId) et l'instantané
 *   enregistré du tenant (pas de lecture Graph au chargement) ;
 * - complète avec le détail MFA, l'échéance du secret d'application et, à la demande,
 *   les recommandations Secure Score (lectures Graph en direct) ;
 * - `sync()` relance /office365/sync-all pour ce tenant, `remove()` supprime ses identifiants.
 */
export function useTenantDetail(tenantData) {
  const clientId = tenantData?.clientId ?? null;
  const azureCredentialId = tenantData?.azureCredentialId || null;
  const tenantId = tenantData?.tenantId || null;
  const initialName = tenantData?.clientName || tenantData?.name || null;
  // L'objet de navigation peut être recréé : seules ses clés comptent.
  const initial = useMemo(
    () => ({ clientId, azureCredentialId, tenantId, clientName: initialName }),
    [clientId, azureCredentialId, tenantId, initialName],
  );

  const [tenant, setTenant] = useState(initial);
  const [credential, setCredential] = useState(null);
  const [clientName, setClientName] = useState(initial.clientName);
  const [record, setRecord] = useState(null);
  const [mfaDetails, setMfaDetails] = useState([]);
  const [loading, setLoading] = useState(Boolean(clientId));
  const [missing, setMissing] = useState(!clientId);
  const [error, setError] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [secret, setSecret] = useState({ status: "idle" });
  const [recommendations, setRecommendations] = useState({ status: "idle", items: [] });
  const abortRef = useRef(null);
  const tenantRef = useRef(tenant);
  tenantRef.current = tenant;

  // 1. Chargement : identifiants, instantané, nom de l'entreprise, détail MFA.
  const load = useCallback(async () => {
    if (!initial.clientId) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setLoading(true);
    setError(null);
    try {
      const [snapshots, credentials, general, mfa] = await Promise.all([
        fetchJson(`${API_BASE_URL}/clients/${initial.clientId}/o365`, { signal }),
        listClientOffice365Credentials(initial.clientId).catch(() => null),
        initial.clientName
          ? null
          : fetchClientGeneral(initial.clientId, { signal }).catch(() => null),
        getClientMfaDetails(initial.clientId, {
          azureCredentialId: initial.azureCredentialId,
          tenantId: initial.tenantId,
        }).catch(() => null),
      ]);
      if (signal.aborted) return;
      const matched = pickCredential(credentials, initial);
      const resolvedTenantId = matched?.tenantId || initial.tenantId || null;
      const found = pickSnapshotRecord(snapshots?.data, resolvedTenantId);
      const name = general?.name || general?.nom || initial.clientName || null;
      if (name) setClientName(name);
      setCredential(matched);
      setTenant({
        ...initial,
        azureCredentialId: matched?.id ?? initial.azureCredentialId,
        tenantId: resolvedTenantId || found?.data?.tenantId || found?.item_key || null,
      });
      setRecord(found);
      setMfaDetails(pickMfa(mfa, found?.data));
      // Plus aucun identifiant pour ce tenant et pas de données : il a été supprimé.
      setMissing(Array.isArray(credentials) && !matched && !found);
    } catch (err) {
      if (isAbort(err) || signal.aborted) return;
      setError(err?.message || String(err));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [initial]);

  useEffect(() => {
    setTenant(initial);
    setClientName(initial.clientName);
    setCredential(null);
    setRecord(null);
    setMfaDetails([]);
    setMissing(!initial.clientId);
    setSecret({ status: "idle" });
    setRecommendations({ status: "idle", items: [] });
    load();
    return () => abortRef.current?.abort();
  }, [initial, load]);

  // 2. Échéance du secret de l'application Azure (lecture Graph, non bloquante).
  const credentialId = credential?.id ?? null;
  useEffect(() => {
    if (!initial.clientId || !credentialId) return undefined;
    let cancelled = false;
    setSecret({ status: "loading" });
    getClientSecretExpiration(initial.clientId, credentialId)
      .then((result) => {
        if (cancelled) return;
        setSecret({
          status: result?.expirationDate ? "ready" : "none",
          expirationDate: result?.expirationDate || null,
          displayName: result?.displayName || null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err?.message || "";
        setSecret({
          status: /Application\.Read\.All|permission/i.test(message) ? "forbidden" : "error",
          error: message,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [initial.clientId, credentialId]);

  // 3. Recommandations Secure Score (à la demande, lecture Graph).
  const loadRecommendations = useCallback(async () => {
    const current = tenantRef.current;
    if (!current?.clientId) return;
    setRecommendations((prev) => ({ ...prev, status: "loading" }));
    const params = credentialQuery(current);
    params.set("clientId", String(current.clientId));
    try {
      const json = await fetchJson(
        `${API_BASE_URL}/office365/secure-score-recommendations?${params.toString()}`,
      );
      setRecommendations({
        status: "ready",
        items: Array.isArray(json.recommendations) ? json.recommendations : [],
      });
    } catch (err) {
      setRecommendations({ status: "fallback", items: [], error: err?.message || String(err) });
    }
  }, []);

  // 4. Synchronisation complète du tenant.
  const sync = useCallback(async () => {
    const current = tenantRef.current;
    if (!current?.clientId) return { ok: false };
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSyncing(true);
    setError(null);
    try {
      const end = new Date();
      const start = new Date(end.getTime() - SYNC_WINDOW_DAYS * 24 * 60 * 60 * 1000);
      const params = credentialQuery(current);
      params.set("clientId", String(current.clientId));
      params.set("period", `D${SYNC_WINDOW_DAYS}`);
      params.set("startDate", start.toISOString());
      params.set("endDate", end.toISOString());
      const result = await fetchJson(`${API_BASE_URL}/office365/sync-all?${params.toString()}`, {
        signal: controller.signal,
      });
      const received = result.data?.tenantId || null;
      if (current.tenantId && received && received !== current.tenantId) {
        return {
          ok: false,
          mismatch: { expected: current.tenantId, received },
        };
      }
      const nextRecord = {
        item_key: received || current.tenantId,
        data: result.data,
        updated_at: result.lastUpdate || result.data?.lastUpdate || new Date().toISOString(),
      };
      const mfa = await getClientMfaDetails(current.clientId, {
        azureCredentialId: current.azureCredentialId,
        tenantId: current.tenantId || received,
      }).catch(() => null);
      if (controller.signal.aborted) return { ok: false };
      setRecord(nextRecord);
      setMfaDetails(pickMfa(mfa, result.data));
      setMissing(false);
      if (!current.tenantId && received) setTenant((prev) => ({ ...prev, tenantId: received }));
      setRecommendations((prev) => (prev.status === "idle" ? prev : { status: "idle", items: [] }));
      return { ok: true };
    } catch (err) {
      if (isAbort(err)) return { ok: false };
      return { ok: false, error: err?.message || String(err) };
    } finally {
      setSyncing(false);
    }
  }, []);

  // 5. Suppression des identifiants Azure de ce tenant.
  const remove = useCallback(async () => {
    const current = tenantRef.current;
    if (!current?.clientId) return { ok: false };
    setRemoving(true);
    try {
      const list = await listClientOffice365Credentials(current.clientId);
      const target = pickCredential(list, current);
      // Sans correspondance, on ne supprime que s'il n'y a pas d'ambiguïté.
      if (!target && list.length > 1) return { ok: false, ambiguous: true };
      await deleteClientOffice365Credentials(current.clientId, target?.id ?? null);
      const remaining = await listClientOffice365Credentials(current.clientId);
      if (!remaining.length) {
        const { modules_monitoring } = await fetchClientModules(current.clientId);
        await updateClient(current.clientId, {
          modules_monitoring: { ...modules_monitoring, Office365: false },
          office365_data: null,
        });
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    } finally {
      setRemoving(false);
    }
  }, []);

  return {
    tenant,
    credential,
    client: { id: initial.clientId, name: clientName },
    snapshot: record,
    mfaDetails,
    secret,
    recommendations,
    loading,
    syncing,
    removing,
    missing,
    error,
    reload: load,
    sync,
    remove,
    loadRecommendations,
  };
}

import { useCallback, useEffect, useRef, useState } from "react";
import { getCampaign, getCampaignUsers } from "../../../api/campaigns";

export function resolveCampaignId(campaignData) {
  const raw = campaignData?.campaignId ?? campaignData?.id ?? campaignData?.campaign?.id ?? null;
  return raw != null && /^\d+$/.test(String(raw)) ? String(raw) : null;
}

function hasAccountData(detail) {
  const summary = detail?.summaries?.end || detail?.summaries?.current;
  return Boolean(summary && !summary.legacy);
}

/**
 * Détail d'une campagne + comptes (chargés à part : la liste peut être longue).
 * `run(task)` exécute une action de l'API qui renvoie le détail à jour.
 */
export function useCampaignDetail(campaignData) {
  const campaignId = resolveCampaignId(campaignData);
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(Boolean(campaignId));
  const [error, setError] = useState(null);
  const [usersData, setUsersData] = useState(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [busy, setBusy] = useState(null);
  const controllerRef = useRef(null);
  const usersControllerRef = useRef(null);

  const loadUsers = useCallback(async () => {
    if (!campaignId) return;
    usersControllerRef.current?.abort();
    const controller = new AbortController();
    usersControllerRef.current = controller;
    setUsersLoading(true);
    try {
      const data = await getCampaignUsers(campaignId, { signal: controller.signal });
      if (!controller.signal.aborted) setUsersData(data);
    } catch (err) {
      if (err?.name !== "AbortError") setUsersData({ available: false, rows: [], error: err });
    } finally {
      if (!controller.signal.aborted) setUsersLoading(false);
    }
  }, [campaignId]);

  const load = useCallback(async () => {
    if (!campaignId) {
      setLoading(false);
      setError({ code: "not_found" });
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const data = await getCampaign(campaignId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setDetail(data);
      if (hasAccountData(data)) loadUsers();
      else setUsersData({ available: false, rows: [] });
    } catch (err) {
      if (err?.name !== "AbortError") setError(err);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [campaignId, loadUsers]);

  useEffect(() => {
    load();
    return () => {
      controllerRef.current?.abort();
      usersControllerRef.current?.abort();
    };
  }, [load]);

  /** Applique un détail renvoyé par l'API ; recharge les comptes si l'instantané a changé. */
  const applyDetail = useCallback(
    (next, { refreshUsers = false } = {}) => {
      if (!next?.campaign) return;
      setDetail(next);
      if (refreshUsers) {
        if (hasAccountData(next)) loadUsers();
        else setUsersData({ available: false, rows: [] });
      }
    },
    [loadUsers],
  );

  const run = useCallback(
    async (key, task, { refreshUsers = false } = {}) => {
      setBusy(key);
      try {
        const next = await task();
        applyDetail(next, { refreshUsers });
        return { ok: true, data: next };
      } catch (err) {
        return { ok: false, error: err };
      } finally {
        setBusy(null);
      }
    },
    [applyDetail],
  );

  const setEvents = useCallback((events) => {
    if (!Array.isArray(events)) return;
    setDetail((prev) => (prev ? { ...prev, events } : prev));
  }, []);

  const setSteps = useCallback((steps) => {
    if (!Array.isArray(steps)) return;
    setDetail((prev) => (prev ? { ...prev, steps } : prev));
  }, []);

  return {
    campaignId,
    detail,
    loading,
    error,
    usersData,
    usersLoading,
    busy,
    reload: load,
    reloadUsers: loadUsers,
    applyDetail,
    run,
    setEvents,
    setSteps,
  };
}

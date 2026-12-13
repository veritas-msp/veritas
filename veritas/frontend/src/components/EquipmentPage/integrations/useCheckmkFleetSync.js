import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import {
  fetchActiveCheckmkSyncRun,
  fetchCheckmkSyncStatus,
} from "../../../api/supervision/checkmkSyncLogs";
import { getFleetSyncProgress } from "../supervision/SupervisionFleetSyncModal";

/** Rafraîchissement de la file pendant une synchro : au plus une fois toutes les 2,5 s. */
const QUEUE_REFRESH_DURING_SYNC_MS = 2500;
const ACTIVE_RUN_POLL_MS = 2500;
const SYNC_STATUS_POLL_MS = 30000;

/**
 * Synchronisation Checkmk du parc, vue depuis le centre de supervision : lancement, suivi de la
 * progression (y compris d'une synchro lancée par un collègue), fin, et état du poller pour la
 * pastille « Synchro il y a X min ».
 */
export function useCheckmkFleetSync({ enabled, copy = {}, onQueueRefresh, onFinished, onStart }) {
  const [active, setActive] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [startKey, setStartKey] = useState(0);
  const [progress, setProgress] = useState(null);
  const [syncStatus, setSyncStatus] = useState(null);
  const queueRefreshAtRef = useRef(0);

  const handleProgress = useCallback(
    (next) => {
      setProgress(next);
      const running = Boolean(next?.starting || next?.run?.status === "running");
      if (!running) return;
      const now = Date.now();
      if (now - queueRefreshAtRef.current < QUEUE_REFRESH_DURING_SYNC_MS) return;
      queueRefreshAtRef.current = now;
      onQueueRefresh?.();
    },
    [onQueueRefresh],
  );

  const start = useCallback(() => {
    setStartKey((key) => key + 1);
    setActive(true);
    setExpanded(true);
    setProgress(null);
    queueRefreshAtRef.current = 0;
    onStart?.();
  }, [onStart]);

  const attach = useCallback(
    (run, { expand = false } = {}) => {
      if (!run?.id) return;
      setActive(true);
      if (expand) setExpanded(true);
      setProgress({
        run,
        starting: false,
        error: null,
        statusLabel: copy.status?.[run.status] || run.status,
        ...getFleetSyncProgress(run),
        currentHost: run?.details?.currentHost || null,
        startedBy: run?.details?.startedBy || null,
        isTerminal: run.status !== "running",
      });
    },
    [copy.status],
  );

  const refreshSyncStatus = useCallback(async () => {
    if (!enabled) {
      setSyncStatus(null);
      return;
    }
    try {
      setSyncStatus(await fetchCheckmkSyncStatus());
    } catch {
      /* pastille inchangée */
    }
  }, [enabled]);

  const dismiss = useCallback(() => {
    setActive(false);
    setExpanded(false);
    setProgress(null);
    refreshSyncStatus();
  }, [refreshSyncStatus]);

  // Synchro en cours (lancée ici ou par un collègue) : on la suit, même fenêtre réduite.
  const runningLabel = copy.status?.running || "Synchronisation en cours…";
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const pollActive = async () => {
      try {
        const data = await fetchActiveCheckmkSyncRun();
        if (cancelled) return;
        const run = data?.run;
        if (run?.status !== "running") return;
        if (!active) {
          attach(run, { expand: false });
        } else if ((!progress?.run?.id || progress.run.id === run.id) && !expanded) {
          setProgress((prev) => ({
            ...(prev || {}),
            run,
            starting: false,
            error: null,
            statusLabel: runningLabel,
            ...getFleetSyncProgress(run),
            currentHost: run?.details?.currentHost || null,
            startedBy: run?.details?.startedBy || prev?.startedBy || null,
            cancelling: Boolean(run?.details?.cancelRequested) || prev?.cancelling,
            isTerminal: false,
          }));
        }
      } catch {
        /* prochain passage */
      }
    };
    pollActive();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") pollActive();
    }, ACTIVE_RUN_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [enabled, active, expanded, progress?.run?.id, attach, runningLabel]);

  useEffect(() => {
    if (!enabled) {
      setSyncStatus(null);
      return undefined;
    }
    refreshSyncStatus();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") refreshSyncStatus();
    }, SYNC_STATUS_POLL_MS);
    return () => clearInterval(interval);
  }, [enabled, refreshSyncStatus]);

  useEffect(() => {
    if (progress?.isTerminal) refreshSyncStatus();
  }, [progress?.isTerminal, refreshSyncStatus]);

  const handleFinished = useCallback(
    (run, meta = {}) => {
      onFinished?.();
      if (meta?.error) {
        toast.error(meta.error);
        return;
      }
      const status = run?.status;
      const failures = Array.isArray(run?.details?.failures) ? run.details.failures : [];
      const failureHint = failures
        .slice(0, 3)
        .map((item) => item?.hostName || item?.error)
        .filter(Boolean)
        .join(", ");
      const withHint = (base) => (failureHint ? `${base} · ${failureHint}` : base);
      if (status === "success") toast.success(copy.status?.success || "Synchronisation terminée");
      else if (status === "partial")
        toast.warn(withHint(copy.status?.partial || "Terminée avec des erreurs partielles"));
      else if (status === "cancelled")
        toast.info(copy.status?.cancelled || "Synchronisation arrêtée");
      else if (status === "error")
        toast.error(withHint(copy.status?.error || "Échec de la synchronisation"));
    },
    [onFinished, copy.status],
  );

  const running = Boolean(active && !progress?.isTerminal && !progress?.error);
  return {
    active,
    expanded,
    setExpanded,
    startKey,
    progress,
    syncStatus,
    running,
    finished: Boolean(active && !running),
    start,
    dismiss,
    handleProgress,
    handleFinished,
  };
}

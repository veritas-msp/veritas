import { useCallback, useEffect, useState } from "react";
import {
  fetchClientAlertPolicy,
  updateClientAlertPolicy,
} from "../../api/equipment/equipmentMonitoringAlerts";

/** Longest delay setTimeout accepts; later end dates are re-checked when it fires. */
const MAX_TIMER_MS = 2 ** 31 - 1;

function isPolicyMuted(policy) {
  if (!policy?.suspensionType) return false;
  if (policy.suspensionType === "permanent") return true;
  const until = new Date(policy.suspendedUntil || 0).getTime();
  return Number.isFinite(until) && until > Date.now();
}

/**
 * Sourdine des alertes de supervision d'une entreprise : lecture, activation, levée.
 * La sourdine se lève d'elle-même à la date de fin ; le hook recharge alors l'état.
 * @param {number|string|null|undefined} clientId
 */
export default function useClientAlertMute(clientId) {
  const [policy, setPolicy] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal) => {
      if (!clientId) {
        setPolicy(null);
        return;
      }
      try {
        const data = await fetchClientAlertPolicy(clientId, { signal });
        if (!signal?.aborted) setPolicy(data?.policy || null);
      } catch (err) {
        if (err?.name !== "AbortError") setPolicy(null);
      }
    },
    [clientId],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const muted = isPolicyMuted(policy);
  const until = muted && policy?.suspensionType === "temporary" ? policy.suspendedUntil : null;

  // Fin de la sourdine : le bandeau disparaît sans recharger la page.
  useEffect(() => {
    if (!until) return undefined;
    const delay = new Date(until).getTime() - Date.now();
    const timer = setTimeout(() => load(), Math.min(MAX_TIMER_MS, Math.max(0, delay) + 1000));
    return () => clearTimeout(timer);
  }, [until, load]);

  const mute = useCallback(
    async ({ reason, excludedUntil }) => {
      if (!clientId) return null;
      setBusy(true);
      try {
        const data = await updateClientAlertPolicy(clientId, {
          suspensionType: excludedUntil ? "temporary" : "permanent",
          suspendedUntil: excludedUntil || null,
          reason,
        });
        setPolicy(data?.policy || null);
        return data?.policy || null;
      } finally {
        setBusy(false);
      }
    },
    [clientId],
  );

  const unmute = useCallback(async () => {
    if (!clientId) return null;
    setBusy(true);
    try {
      const data = await updateClientAlertPolicy(clientId, { suspensionType: "none" });
      setPolicy(data?.policy || null);
      return data?.policy || null;
    } finally {
      setBusy(false);
    }
  }, [clientId]);

  return {
    muted,
    until,
    reason: muted ? String(policy?.suspensionReason || "").trim() : "",
    busy,
    mute,
    unmute,
  };
}

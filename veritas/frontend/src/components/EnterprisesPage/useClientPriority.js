import { useCallback, useEffect, useState } from "react";

import {
  clearClientPriority,
  fetchClientPriority,
  saveClientPriority,
} from "../../api/equipment/equipmentMonitoringAlerts";

/**
 * Période de priorité d'une entreprise (ex. vendanges) : lecture, enregistrement, retrait.
 * @param {number|string|null|undefined} clientId
 */
export default function useClientPriority(clientId) {
  const [priority, setPriority] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal) => {
      if (!clientId) {
        setPriority(null);
        return;
      }
      try {
        const data = await fetchClientPriority(clientId, { signal });
        if (!signal?.aborted) setPriority(data?.priority || null);
      } catch (err) {
        if (err?.name !== "AbortError") setPriority(null);
      }
    },
    [clientId],
  );

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const run = useCallback(async (action) => {
    setBusy(true);
    try {
      const data = await action();
      setPriority(data?.priority || null);
      return data?.priority || null;
    } finally {
      setBusy(false);
    }
  }, []);

  const save = useCallback(
    (payload) => (clientId ? run(() => saveClientPriority(clientId, payload)) : null),
    [clientId, run],
  );
  const clear = useCallback(
    () => (clientId ? run(() => clearClientPriority(clientId)) : null),
    [clientId, run],
  );

  return {
    priority,
    configured: Boolean(priority?.configured),
    active: Boolean(priority?.active),
    upcoming: Boolean(priority?.configured && !priority?.active && priority?.startsOn > todayIso()),
    busy,
    save,
    clear,
    reload: load,
  };
}

function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

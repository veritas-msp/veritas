import { useEffect, useState } from "react";
import { getUpdaterStatus } from "../api/platform/updater";

/** Fired by the « Mise à jour » page whenever it reads a fresh updater state. */
const UPDATER_STATE_EVENT = "veritas:updater-state";
const POLL_MS = 15 * 60 * 1000;

export function publishUpdaterState(state) {
  window.dispatchEvent(new CustomEvent(UPDATER_STATE_EVENT, { detail: state }));
}

const isUpdateAvailable = (state) =>
  Boolean(state?.available && state?.updateAvailable && state?.status?.state !== "updating");

/**
 * True when the updater reports a newer Veritas version on GitHub.
 * Only polls when `enabled` (admins who can open the menu « Mise à jour »).
 */
export function useUpdateAvailable(enabled) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setAvailable(false);
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    const load = async () => {
      try {
        const state = await getUpdaterStatus({ log: false, signal: controller.signal });
        if (!cancelled) setAvailable(isUpdateAvailable(state));
      } catch {
        /* updater absent or server restarting: keep the last known value */
      }
    };
    const onState = (event) => setAvailable(isUpdateAvailable(event.detail));
    load();
    const timer = setInterval(load, POLL_MS);
    window.addEventListener(UPDATER_STATE_EVENT, onState);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener(UPDATER_STATE_EVENT, onState);
    };
  }, [enabled]);

  return available;
}

import { useEffect, useState } from "react";

import { fetchSupervisionDisplaySettings } from "../api/supervision/supervisionAlertRules";

export const DEFAULT_PRIORITY_BANNER_SPEED = 40;
/** Événement émis à l'enregistrement : les écrans ouverts prennent la nouvelle vitesse. */
const CHANGE_EVENT = "veritas:supervision-display-changed";
/** L'écran mural reste ouvert des jours : il relit le réglage de temps en temps. */
const REFRESH_MS = 10 * 60 * 1000;

let shared = null;

export function publishSupervisionDisplaySettings(settings) {
  shared = settings;
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: settings }));
}

/** Réglages d'affichage du centre de supervision (vitesse du bandeau prioritaire). */
export function useSupervisionDisplaySettings() {
  const [settings, setSettings] = useState(
    () => shared || { priorityBannerSpeed: DEFAULT_PRIORITY_BANNER_SPEED },
  );
  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      fetchSupervisionDisplaySettings({ signal: controller.signal })
        .then((data) => {
          shared = data;
          setSettings(data);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    const onChange = (event) => event.detail && setSettings(event.detail);
    window.addEventListener(CHANGE_EVENT, onChange);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener(CHANGE_EVENT, onChange);
    };
  }, []);
  return settings;
}

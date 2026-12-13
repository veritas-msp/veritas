import { useCallback, useState } from "react";

/**
 * État d'interface conservé par utilisateur (localStorage) : un écran quitté puis rouvert
 * retrouve ses onglets, filtres, tri et page. Un objet par écran et par utilisateur.
 */
const STORAGE_PREFIX = "veritas_ui_state";

function storageKey(scope, userId) {
  const uid = String(userId ?? "").trim() || "anonymous";
  return `${STORAGE_PREFIX}:${scope}:${uid}`;
}

export function readUiState(scope, userId) {
  try {
    const parsed = JSON.parse(localStorage.getItem(storageKey(scope, userId)) || "null");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function writeUiState(scope, userId, patch) {
  try {
    const next = { ...readUiState(scope, userId), ...patch };
    localStorage.setItem(storageKey(scope, userId), JSON.stringify(next));
  } catch {
    /* stockage indisponible ou plein : l'écran garde son état le temps de la visite */
  }
}

/**
 * Comme useState, mais la valeur survit au démontage de l'écran.
 * `validate` écarte une valeur stockée devenue invalide (on reprend alors `fallback`).
 */
export function usePersistedUiState(scope, userId, key, fallback, validate = null) {
  const [value, setValueState] = useState(() => {
    const stored = readUiState(scope, userId)[key];
    if (stored === undefined) return typeof fallback === "function" ? fallback() : fallback;
    if (validate && !validate(stored)) {
      return typeof fallback === "function" ? fallback() : fallback;
    }
    return stored;
  });
  const setValue = useCallback(
    (next) => {
      setValueState((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        writeUiState(scope, userId, { [key]: resolved });
        return resolved;
      });
    },
    [scope, userId, key],
  );
  return [value, setValue];
}

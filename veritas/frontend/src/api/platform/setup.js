import API_BASE_URL from "../../config";
function createSetupApiError(data, res) {
  const err = new Error(data.error || data.details || "Network error");
  err.code =
    data.code ||
    (Array.isArray(data.errors) && data.errors.length > 0 ? "SETUP_VALIDATION_FAILED" : null) ||
    (res.status >= 500 ? "NETWORK_ERROR" : null);
  err.status = res.status;
  return err;
}
async function parseJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw createSetupApiError(data, res);
  }
  return data;
}
/** Au-delà, l'écran d'indisponibilité dit que le serveur ne répond pas au lieu d'attendre sans fin. */
export const SETUP_STATUS_TIMEOUT_MS = 15000;

/** Adresse complète lue pour l'état d'installation, telle que l'écran d'indisponibilité l'affiche. */
export function getSetupStatusUrl() {
  const url = `${API_BASE_URL}/setup/status`;
  try {
    return new URL(url, window.location.href).href;
  } catch {
    return url;
  }
}

/**
 * Échec de la lecture de l'état d'installation, avec ce qui s'est réellement passé :
 * `failure` vaut "network" (aucune réponse), "timeout", "http" (code d'erreur) ou "notJson" (réponse qui n'est pas l'API).
 */
function setupStatusFailure(failure, res = null, data = null) {
  const err = new Error(data?.error || (failure === "timeout" ? "Timeout" : "Network error"));
  err.code = data?.code || "NETWORK_ERROR";
  err.failure = failure;
  err.url = getSetupStatusUrl();
  if (res) {
    err.status = res.status;
    err.statusText = res.statusText || "";
    err.contentType = (res.headers.get("content-type") || "").split(";")[0].trim();
  }
  return err;
}

export async function getSetupStatus({ timeoutMs = SETUP_STATUS_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let res;
    try {
      res = await fetch(`${API_BASE_URL}/setup/status`, { signal: controller.signal });
    } catch {
      throw setupStatusFailure(controller.signal.aborted ? "timeout" : "network");
    }
    const text = await res.text().catch(() => "");
    let data = {};
    let isJson = true;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        isJson = false;
      }
    }
    if (!res.ok) {
      throw setupStatusFailure("http", res, isJson ? data : null);
    }
    if (!isJson || !data || typeof data !== "object") {
      throw setupStatusFailure("notJson", res);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}
export async function generateSetupSecrets() {
  const res = await fetch(`${API_BASE_URL}/setup/generate-secrets`);
  return parseJson(res);
}
export async function saveSetupEnv(payload) {
  const res = await fetch(`${API_BASE_URL}/setup/env`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}
export async function saveSetupDatabase(payload) {
  const res = await fetch(`${API_BASE_URL}/setup/database`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}
export async function getSetupMigrationProgress() {
  const res = await fetch(`${API_BASE_URL}/setup/migrations/pending`);
  return parseJson(res);
}
export async function runSetupMigrationStep() {
  const res = await fetch(`${API_BASE_URL}/setup/migrate?stepByStep=1`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      stepByStep: true,
    }),
  });
  return parseJson(res);
}
export async function createSetupAdmin(payload) {
  const res = await fetch(`${API_BASE_URL}/setup/admin`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}
export async function setupSetupAdminMfa(setupToken) {
  const res = await fetch(`${API_BASE_URL}/setup/admin/mfa/setup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Setup-Token": setupToken || "",
    },
  });
  return parseJson(res);
}
export async function verifySetupAdminMfa(code, setupToken) {
  const res = await fetch(`${API_BASE_URL}/setup/admin/mfa/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Setup-Token": setupToken || "",
    },
    body: JSON.stringify({
      code,
    }),
  });
  return parseJson(res);
}

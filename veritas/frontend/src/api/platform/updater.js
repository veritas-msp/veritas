import API_BASE_URL from "../../config";

const BASE_URL = `${API_BASE_URL}/updater`;

async function request(path, init = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(
      res.status === 401
        ? "Session expired. Please sign in again."
        : data.error || `Request failed (${res.status})`,
    );
    error.status = res.status;
    error.code = data.code || null;
    throw error;
  }
  return data;
}

/** Updater state: availability, current/remote version, running step and log tail. */
export const getUpdaterStatus = ({ log = true, signal } = {}) =>
  request(`/status${log ? "" : "?log=0"}`, { signal });

/** Ask the updater to fetch origin and compare versions. */
export const checkForUpdates = () => request("/check", { method: "POST" });

/** Ask the updater to pull the sources and rebuild/restart the containers. */
export const startUpdate = () => request("/update", { method: "POST" });

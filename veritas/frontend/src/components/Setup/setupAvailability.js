/**
 * Choisit le message de l'écran d'indisponibilité d'après l'échec de `getSetupStatus`.
 */
export function diagnoseSetupStatusFailure(err, { online = true } = {}) {
  if (!online) return { reason: "offline" };
  if (err?.failure === "timeout") return { reason: "timeout" };
  if (err?.failure === "notJson") return { reason: "notApi" };
  const status = err?.status;
  if (typeof status === "number" && status >= 400) {
    if (status === 502 || status === 504) return { reason: "gateway" };
    if (status === 503) return { reason: "unavailable" };
    if (status === 404) return { reason: "notFound" };
    if (status >= 500) return { reason: "crashed" };
    return { reason: "unexpected" };
  }
  return { reason: "refused" };
}

/** Le serveur répond mais PostgreSQL non. */
export function databaseUnavailable() {
  return { reason: "database" };
}

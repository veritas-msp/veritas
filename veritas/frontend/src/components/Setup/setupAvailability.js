import { getSetupStatusUrl, SETUP_STATUS_TIMEOUT_MS } from "../../api/platform/setup";

/** Libellés HTTP courants : en HTTP/2 le navigateur ne donne plus que le code. */
const STATUS_TEXT = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  408: "Request Timeout",
  429: "Too Many Requests",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
};

/**
 * Ce que l'écran d'indisponibilité sait de l'échec de `getSetupStatus` :
 * `reason` choisit le message, le reste sert à la ligne technique sous le message.
 */
export function diagnoseSetupStatusFailure(err, { online = true } = {}) {
  const base = { url: err?.url || getSetupStatusUrl() };
  if (!online) return { ...base, reason: "offline" };
  if (err?.failure === "timeout") {
    return { ...base, reason: "timeout", seconds: Math.round(SETUP_STATUS_TIMEOUT_MS / 1000) };
  }
  if (err?.failure === "notJson") {
    return {
      ...base,
      reason: "notApi",
      status: err.status,
      contentType: err.contentType || "text/plain",
    };
  }
  if (typeof err?.status === "number" && err.status >= 400) {
    const status = err.status;
    const http = { ...base, status, statusText: err.statusText || STATUS_TEXT[status] || "" };
    if (status === 502 || status === 504) return { ...http, reason: "gateway" };
    if (status === 503) return { ...http, reason: "unavailable" };
    if (status === 404) return { ...http, reason: "notFound" };
    if (status >= 500) return { ...http, reason: "crashed" };
    return { ...http, reason: "unexpected" };
  }
  return { ...base, reason: "refused" };
}

/** Le serveur répond mais PostgreSQL non. */
export function databaseUnavailable() {
  return { reason: "database", url: getSetupStatusUrl() };
}

/** Ligne technique sous le message : la requête et ce qu'elle a donné. */
export function describeSetupFailure(diagnosis, copy, interpolate) {
  if (!diagnosis) return "";
  const request = `GET ${diagnosis.url || getSetupStatusUrl()}`;
  switch (diagnosis.reason) {
    case "offline":
      return "navigator.onLine = false";
    case "timeout":
      return interpolate(copy.detailTimeout, { request, seconds: diagnosis.seconds });
    case "notApi":
      return interpolate(copy.detailNotJson, {
        request,
        status: diagnosis.status,
        contentType: diagnosis.contentType,
      });
    case "database":
      return `${request} → databaseReachable: false`;
    case "refused":
      return interpolate(copy.detailNoResponse, { request });
    default:
      return `${request} → HTTP ${diagnosis.status} ${diagnosis.statusText || ""}`.trim();
  }
}

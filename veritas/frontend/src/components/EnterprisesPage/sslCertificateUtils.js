export const SSL_STATUS_ORDER = {
  error: 0,
  expired: 1,
  warning: 2,
  unknown: 3,
  active: 4,
};
const DEFAULT_SSL_STATUS_LABELS = {
  error: "Error",
  unknown: "Not checked",
  unknownInvalid: "Unknown",
  expired: "Expired",
  warning: "Expiring soon",
  active: "Valid",
};
export function getSslCertStatus(cert, statusLabels = DEFAULT_SSL_STATUS_LABELS) {
  if (cert?.error) {
    return {
      key: "error",
      text: statusLabels.error,
      icon: "mdi:alert-circle-outline",
    };
  }
  if (!cert?.expiration) {
    return {
      key: "unknown",
      text: statusLabels.unknown,
      icon: "mdi:help-circle-outline",
    };
  }
  const expiry = new Date(cert.expiration);
  if (Number.isNaN(expiry.getTime())) {
    return {
      key: "unknown",
      text: statusLabels.unknownInvalid,
      icon: "mdi:help-circle-outline",
    };
  }
  const now = new Date();
  if (expiry < now) {
    return {
      key: "expired",
      text: statusLabels.expired,
      icon: "mdi:close-circle-outline",
    };
  }
  const warnDate = new Date(now);
  warnDate.setDate(warnDate.getDate() + 30);
  if (expiry <= warnDate) {
    return {
      key: "warning",
      text: statusLabels.warning,
      icon: "mdi:clock-alert-outline",
    };
  }
  return {
    key: "active",
    text: statusLabels.active,
    icon: "mdi:check-circle-outline",
  };
}

/**
 * Parse host + port from hostname, host:port, or full URL.
 * Explicit port in the string wins over fallbackPort.
 */
export function parseSslTarget(raw, fallbackPort = 443) {
  const input = String(raw || "").trim();
  const defaultPort = Number(fallbackPort);
  const safeFallback =
    Number.isFinite(defaultPort) && defaultPort > 0 && defaultPort <= 65535 ? defaultPort : 443;
  if (!input) {
    return {
      hostname: "",
      port: safeFallback,
    };
  }
  try {
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input);
    const url = new URL(hasScheme ? input : `https://${input}`);
    const hostname = String(url.hostname || "")
      .replace(/^\[|\]$/g, "")
      .trim()
      .toLowerCase();
    if (hostname) {
      const explicitPort = url.port ? Number(url.port) : null;
      return {
        hostname,
        port: Number.isFinite(explicitPort) && explicitPort > 0 ? explicitPort : safeFallback,
      };
    }
  } catch {
    /* fall through */
  }
  let hostPart = input
    .replace(/^https?:\/\//i, "")
    .split("/")[0]
    .split("?")[0]
    .trim();
  const ipv6 = hostPart.match(/^\[([^\]]+)\](?::(\d{1,5}))?$/);
  if (ipv6) {
    const portNum = Number(ipv6[2]);
    return {
      hostname: String(ipv6[1] || "").toLowerCase(),
      port: Number.isFinite(portNum) && portNum > 0 ? portNum : safeFallback,
    };
  }
  const colonIdx = hostPart.lastIndexOf(":");
  if (colonIdx > 0 && /^\d{1,5}$/.test(hostPart.slice(colonIdx + 1))) {
    const portNum = Number(hostPart.slice(colonIdx + 1));
    return {
      hostname: hostPart.slice(0, colonIdx).toLowerCase(),
      port: Number.isFinite(portNum) && portNum > 0 ? portNum : safeFallback,
    };
  }
  return {
    hostname: hostPart.toLowerCase(),
    port: safeFallback,
  };
}

export function getSslHostLabel(cert) {
  const hostname = cert?.hostname || "-";
  const port = cert?.port;
  return `${hostname}${port && port !== 443 ? `:${port}` : ""}`;
}

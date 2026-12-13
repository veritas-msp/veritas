export function resolveLicenseStatusMessage({ isValid, status, copy }) {
  if (status === "offline_lease" && isValid) {
    return copy.offlineLeaseMessage || copy.validMessage;
  }
  if (isValid) return copy.validMessage;
  if (status === "missing") return copy.missingMessage;
  if (status === "past_due") return copy.pastDueMessage;
  const mapped = copy.statusMessages?.[status];
  if (mapped) return mapped;
  return copy.defaultMessage;
}
export function resolveLicenseApiError(error, copy, fallbackKey = "loadError") {
  const payload = error?.payload || error;
  const code = payload?.error || payload?.code || error?.code;
  // LICENSE_INVALID carries the license state in `code` (billing_unconfigured,
  // revoked, NOT_FOUND…): its message says why, the generic one does not.
  const status = payload?.error ? payload?.code : null;
  if (status && copy.statusMessages?.[status]) return copy.statusMessages[status];
  if (code && copy.apiErrors?.[code]) return copy.apiErrors[code];
  if (payload?.message) return payload.message;
  return copy[fallbackKey] || copy.loadError;
}

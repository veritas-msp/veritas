/** Active when Documents → État de supervision (or legacy monitoring) builder is open. */
function isMonitoringReportBuilderActive(builderType, builderClient) {
  return (builderType === "monitoring" || builderType === "supervision-etat") && !!builderClient;
}

/** Any in-progress report builder (period gate, intervention, placeholders, supervision). */
export function isReportBuilderSessionActive({ builderType, builderClient, draftReport } = {}) {
  if (isMonitoringReportBuilderActive(builderType, builderClient)) return true;
  return Boolean(draftReport);
}

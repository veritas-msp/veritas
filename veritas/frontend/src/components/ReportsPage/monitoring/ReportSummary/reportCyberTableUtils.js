export function getAntivirusSolutionName(sol, fallbackIndex = 0) {
  return sol?.solution || sol?.logiciel || sol?.nom || sol?.name || `Solution ${fallbackIndex + 1}`;
}
function getAntivirusSolutionEndpoints(sol) {
  const list =
    sol?.syncData?.endpoints?.list ??
    sol?.endpoints ??
    (Array.isArray(sol?.data?.endpoints) ? sol.data.endpoints : (sol?.data?.endpoints?.list ?? []));
  return Array.isArray(list) ? list : [];
}
export function buildAntivirusEndpointRowsForClient(antivirusSolutions) {
  if (!Array.isArray(antivirusSolutions)) return [];
  return antivirusSolutions.flatMap((sol, solIdx) => {
    const solutionName = getAntivirusSolutionName(sol, solIdx);
    const endpoints = getAntivirusSolutionEndpoints(sol);
    return endpoints.map((ep, epIdx) => ({
      ...ep,
      _solutionName: solutionName,
      _rowKey: `${solutionName}-${ep.id ?? ep.name ?? epIdx}-${epIdx}`,
    }));
  });
}

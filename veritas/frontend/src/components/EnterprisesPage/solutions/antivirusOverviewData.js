/**
 * Données de la vue Antivirus (GravityZone) sans rendu : partagées par le tableau de bord
 * de la fiche entreprise et par ses exports PDF / CSV.
 */

export function getEndpointOsLabel(row) {
  return row?.os || row?.operatingSystem || "";
}

/** Serveur vs poste de travail (OS + nom). */
export function getEndpointRole(row) {
  const os = String(getEndpointOsLabel(row) || "").toLowerCase();
  const name = String(row?.name || row?.fqdn || "").toLowerCase();
  const looksServer =
    /\bserver\b/.test(os) ||
    os.includes("esxi") ||
    os.includes("hyper-v") ||
    os.includes("vcenter") ||
    os.includes("proxmox") ||
    /(^|[-_\s])(srv|server|dc|sql|exch|ad|fs)([-_\s]|$)/i.test(name);
  if (looksServer) {
    return { key: "server", label: "Serveur", icon: "mdi:server" };
  }
  return { key: "workstation", label: "Poste", icon: "mdi:laptop" };
}

export function isEndpointInfected(row) {
  return row?.isInfected === true || row?.malwareDetected === true;
}

function buildEnrichedEndpointMap(list) {
  const map = new Map();
  for (const ep of Array.isArray(list) ? list : []) {
    if (ep?.id != null) {
      map.set(String(ep.id), ep);
      map.set(ep.id, ep);
    }
    const fallback = `${ep?.name ?? ""}|${ep?.ip ?? ""}|${ep?.fqdn ?? ""}`.trim();
    if (fallback && fallback !== "||") map.set(fallback, ep);
  }
  return map;
}

function mergeEndpointWithEnriched(row, enrichedMap) {
  if (!row) return row;
  const fallback = `${row.name ?? ""}|${row.ip ?? ""}|${row.fqdn ?? ""}`.trim();
  const enriched =
    (row.id != null ? enrichedMap.get(String(row.id)) || enrichedMap.get(row.id) : null) ||
    (fallback && fallback !== "||" ? enrichedMap.get(fallback) : null) ||
    null;
  const merged = enriched
    ? {
        ...row,
        ...enriched,
        id: row.id ?? enriched.id,
        name: row.name || enriched.name,
        ip: row.ip || enriched.ip,
        fqdn: row.fqdn || enriched.fqdn,
        type: row.type || enriched.type,
        machineType: row.machineType ?? enriched.machineType,
        isManaged: row.isManaged ?? enriched.isManaged,
        os: getEndpointOsLabel(row) || enriched.operatingSystem || enriched.os || null,
        operatingSystem: enriched.operatingSystem || getEndpointOsLabel(row) || null,
        isInfected: isEndpointInfected(enriched) || isEndpointInfected(row),
        malwareDetected: enriched.malwareDetected === true || row.malwareDetected === true,
      }
    : {
        ...row,
        os: getEndpointOsLabel(row) || null,
        isInfected: isEndpointInfected(row),
      };
  const role = getEndpointRole(merged);
  return {
    ...merged,
    roleKey: role.key,
    roleLabel: role.label,
  };
}

function collectPolicyUsage(endpoints = []) {
  const list = Array.isArray(endpoints)
    ? endpoints
    : Array.isArray(endpoints?.endpoints)
      ? endpoints.endpoints
      : [];
  const byId = new Map();
  for (const ep of list) {
    const policyId = ep?.policy?.id;
    if (policyId == null) continue;
    const key = String(policyId);
    const current = byId.get(key) || {
      count: 0,
      applied: 0,
    };
    current.count += 1;
    if (ep.policy?.applied) current.applied += 1;
    byId.set(key, current);
  }
  return byId;
}

/**
 * Lignes des listes Postes / Politiques / Quarantaine telles que la vue les affiche :
 * postes enrichis (rôle, OS, infection), politiques avec leur nombre de postes appliqués.
 * Une section absente du tableau de bord vaut `null`.
 */
export function buildAntivirusListSections(sections = {}, enrichedEndpoints = null) {
  const safe = sections || {};
  const policyUsage = collectPolicyUsage(enrichedEndpoints);
  const enrichedMap = buildEnrichedEndpointMap(enrichedEndpoints);
  const endpoints = safe.endpoints
    ? {
        ...safe.endpoints,
        items: (safe.endpoints.items || []).map((row) =>
          mergeEndpointWithEnriched(row, enrichedMap),
        ),
        total: safe.endpoints.total ?? (safe.endpoints.items || []).length,
      }
    : null;
  const policies = safe.policies
    ? {
        ...safe.policies,
        items: (safe.policies.items || []).map((policy) => {
          const usage = policyUsage.get(String(policy.id));
          const workstations = usage?.count ?? policy.endpointsCount ?? 0;
          return {
            ...policy,
            workstations,
            appliedCount: usage?.applied ?? 0,
          };
        }),
        total: safe.policies.total ?? (safe.policies.items || []).length,
      }
    : null;
  const quarantine = safe.quarantine
    ? {
        ...safe.quarantine,
        items: safe.quarantine.items || [],
        total: safe.quarantine.total ?? (safe.quarantine.items || []).length,
      }
    : null;
  return { endpoints, policies, quarantine };
}

/** Chiffres de l'aperçu (parc, licences, types de postes, santé). */
export function buildAntivirusOverviewStats({
  sections = {},
  statistics = null,
  enrichedSummary = null,
  antivirusItem = null,
} = {}) {
  const safe = sections || {};
  const license = safe.license?.data;
  const licenseTotal = license?.total ?? 0;
  const licenseUsed = license?.used ?? 0;
  const licenseAvailable =
    license?.total != null && license?.used != null ? Math.max(0, license.total - license.used) : 0;
  const expirationDate =
    license?.expirationDate ||
    antivirusItem?.expiration ||
    antivirusItem?.syncData?.license?.expirationDate ||
    null;
  const byType = statistics?.endpoints?.byType;
  const physical = byType?.physical || 0;
  const virtual = byType?.virtual || 0;
  const other = byType?.other || 0;
  const typeTotal = physical + virtual + other;
  const healthTotal = enrichedSummary?.total || 0;
  const healthyCount = healthTotal ? Math.max(0, healthTotal - (enrichedSummary.infected || 0)) : 0;
  const healthPct = healthTotal > 0 ? Math.round((healthyCount / healthTotal) * 100) : null;
  return {
    endpointsTotal: safe.endpoints?.total ?? 0,
    incidentCount: safe.incidents?.total ?? 0,
    quarantineCount: safe.quarantine?.total ?? 0,
    healthyCount,
    healthTotal,
    healthPct,
    licenseTotal,
    licenseUsed,
    licenseAvailable,
    expirationDate,
    physical,
    virtual,
    other,
    typeTotal,
    typePct: (count) => (typeTotal > 0 ? Math.round((count / typeTotal) * 100) : 0),
  };
}

export function getAntivirusCompanyName(sections, antivirusItem) {
  return (
    sections?.company?.data?.name ||
    antivirusItem?.companyName ||
    antivirusItem?.nom ||
    antivirusItem?.name ||
    "GravityZone"
  );
}

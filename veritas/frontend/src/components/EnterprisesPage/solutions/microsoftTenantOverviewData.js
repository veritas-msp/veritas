/**
 * Données de la vue Tenant Microsoft sans rendu : partagées par le tableau de bord de la
 * fiche entreprise et par ses exports PDF / CSV.
 */
import API_BASE_URL from "../../../config";
import { getClientMfaDetails } from "../../../api/integrations/clientOffice365";
import { buildTenantReport } from "../../ServicePage/tenantReportUtils";
import {
  describeAdminRoles,
  describeMfaMethods,
  getMfaUserForUser,
  normalizeMfaList,
  pickMfaDetailsFromSnapshot,
  userHasMfa,
  userIsAdmin,
} from "../../ServicePage/mfaDetailsUtils";

function pickTenantRecord(records, tenantItem) {
  const list = Array.isArray(records) ? records : [];
  if (!list.length) return null;
  const targetTenantId = tenantItem?.tenantId || null;
  if (targetTenantId) {
    const match = list.find(
      (item) => item?.data?.tenantId === targetTenantId || item?.item_key === targetTenantId,
    );
    if (match) return match;
  }
  return list[0];
}

/** Dernier instantané Microsoft 365 enregistré pour ce tenant (`{ snapshot, lastUpdate }`). */
export async function fetchMicrosoftTenantSnapshot(
  clientId,
  { tenantId = null, credentialId = null, signal } = {},
) {
  const response = await fetch(`${API_BASE_URL}/clients/${clientId}/o365`, {
    credentials: "include",
    signal,
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Impossible de charger les données Microsoft 365");
  }
  const result = await response.json();
  const record = pickTenantRecord(result?.data, { tenantId, id: credentialId });
  const snapshot = record?.data || null;
  return {
    snapshot,
    lastUpdate: snapshot?.lastUpdate || record?.updated_at || null,
  };
}

/** Détail MFA par utilisateur contenu dans le snapshot (vide s'il n'y est pas). */
export function getSnapshotMfaDetails(snapshot) {
  return snapshot ? pickMfaDetailsFromSnapshot(snapshot) : [];
}

/** Détail MFA enregistré dans la table MFA du client (même source que la page du tenant). */
export async function fetchStoredMicrosoftTenantMfaDetails(
  clientId,
  { tenantId = null, credentialId = null } = {},
) {
  const result = await getClientMfaDetails(clientId, { azureCredentialId: credentialId, tenantId });
  return normalizeMfaList(result?.userMfaDetails);
}

/** Détail MFA par utilisateur : celui du snapshot, sinon la table MFA du client. */
export async function fetchMicrosoftTenantMfaDetails(clientId, snapshot, options = {}) {
  const fromSnapshot = getSnapshotMfaDetails(snapshot);
  if (fromSnapshot.length || !snapshot) return fromSnapshot;
  return fetchStoredMicrosoftTenantMfaDetails(clientId, options);
}

function ratePct(withMfa, total) {
  if (!total) return null;
  return Math.round((withMfa / total) * 100);
}

export function buildMicrosoftTenantReport(snapshot, mfaDetails = []) {
  if (!snapshot) return null;
  return buildTenantReport({
    users: snapshot.users || [],
    licences: snapshot.licences || snapshot.licenses || [],
    securityData: snapshot.securityData || snapshot.security || null,
    mfaDetails,
    exchangeData: snapshot.exchangeData || snapshot.exchange || null,
    sharepointData: snapshot.sharepointData || snapshot.sharepoint || null,
    onedriveData: snapshot.onedriveData || snapshot.onedrive || null,
    teamsData: snapshot.teamsData || snapshot.teams || null,
    adoptionScore: snapshot.adoptionScore || null,
  });
}

export function buildMicrosoftTenantSecurityStats(snapshot, mfaDetails = []) {
  const securityData = snapshot?.securityData || snapshot?.security || null;
  const scoreCurrent = securityData?.secureScore?.currentScore ?? null;
  const scoreMax = securityData?.secureScore?.maxScore ?? null;
  const users = Array.isArray(snapshot?.users) ? snapshot.users : [];
  let adminsTotal = 0;
  let adminsWithMfa = 0;
  let nonAdminTotal = 0;
  let nonAdminWithMfa = 0;

  if (Array.isArray(mfaDetails) && mfaDetails.length) {
    users.forEach((user) => {
      const mfaUser = getMfaUserForUser(user, mfaDetails);
      if (!mfaUser) return;
      const hasMfa = userHasMfa(mfaUser);
      if (userIsAdmin(mfaUser)) {
        adminsTotal += 1;
        if (hasMfa) adminsWithMfa += 1;
      } else {
        nonAdminTotal += 1;
        if (hasMfa) nonAdminWithMfa += 1;
      }
    });
  }

  return {
    scoreCurrent: scoreCurrent != null ? Math.round(Number(scoreCurrent)) : null,
    scoreMax: scoreMax != null ? Math.round(Number(scoreMax)) : null,
    mfaAdminPct: ratePct(adminsWithMfa, adminsTotal),
    mfaNonAdminPct: ratePct(nonAdminWithMfa, nonAdminTotal),
    adminsWithMfa,
    adminsTotal,
    nonAdminWithMfa,
    nonAdminTotal,
  };
}

/** Utilisateurs triés par nom, avec leur état MFA (`_mfa`). */
export function buildMicrosoftTenantUserRows(snapshot, mfaDetails = []) {
  const users = Array.isArray(snapshot?.users) ? snapshot.users : [];
  const hasDetails = Array.isArray(mfaDetails) && mfaDetails.length > 0;
  const withMfa = users.map((user) => {
    const mfaUser = hasDetails ? getMfaUserForUser(user, mfaDetails) : null;
    return {
      ...user,
      _mfa: mfaUser
        ? {
            known: true,
            hasMfa: userHasMfa(mfaUser),
            isAdmin: userIsAdmin(mfaUser),
            methods: describeMfaMethods(mfaUser),
            roles: describeAdminRoles(mfaUser.admin_role ?? mfaUser.adminRole),
          }
        : { known: false, hasMfa: false, isAdmin: false, methods: [], roles: [] },
    };
  });
  return withMfa.sort((a, b) =>
    String(a?.name || a?.displayName || "").localeCompare(
      String(b?.name || b?.displayName || ""),
      "fr",
      {
        sensitivity: "base",
      },
    ),
  );
}

/** Licences payantes (hors offres illimitées), les plus utilisées d'abord. */
export function buildMicrosoftTenantLicenseRows(snapshot) {
  const licences = snapshot?.licences || snapshot?.licenses || [];
  if (!Array.isArray(licences)) return [];
  return licences
    .filter((lic) => {
      const total = Number(lic?.total) || 0;
      return total > 0 && total < 10000;
    })
    .slice()
    .sort((a, b) => {
      const usedA = Number(a?.utilisees ?? a?.used) || 0;
      const usedB = Number(b?.utilisees ?? b?.used) || 0;
      return usedB - usedA;
    });
}

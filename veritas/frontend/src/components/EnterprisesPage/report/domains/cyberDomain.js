import { getBrickItemTitle } from "../../impactMap/infraMapUtils";
import { buildAntivirusOverviewStats } from "../../solutions/antivirusOverviewData";
import { formatExportDate } from "../../solutions/cyberExport/cyberExportFormat";
import { buildExportTable, sslExpiry } from "../../solutions/cyberExport/cyberExportSections";
import {
  buildMicrosoftTenantReport,
  buildMicrosoftTenantSecurityStats,
} from "../../solutions/microsoftTenantOverviewData";
import { daysFromNow, finding, makeDomain, percent, pluralize } from "../enterpriseReportModel";

const DOMAIN = "cyber";

const EXPIRY_TYPES = [
  { type: "NDD", kind: "Nom de domaine", getDate: (item) => item?.expiration, soonDays: 30 },
  { type: "CertificatsSSL", kind: "Certificat SSL", getDate: sslExpiry, soonDays: 30 },
  {
    type: "LicensesAbonnements",
    kind: "Licence / abonnement",
    getDate: (item) => item?.expiration,
    soonDays: 30,
  },
];

const EXPIRY_TABLE_DAYS = 90;

function brickAvailable(brick, isCommunity) {
  return Boolean(brick) && !brick.comingSoon && !(isCommunity && brick.proOnly);
}

function itemsOf(brick) {
  return Array.isArray(brick?.items) ? brick.items : [];
}

function antivirusFindings(item, data, label, findings) {
  const name = label || "Antivirus";
  if (!data?.dashboard) {
    if (data?.error)
      findings.push(finding("info", DOMAIN, `${name} : lecture impossible`, data.error));
    return null;
  }
  const sections = data.dashboard.sections || {};
  const stats = buildAntivirusOverviewStats({
    sections,
    statistics: data.statistics,
    enrichedSummary: data.enrichedSummary,
    antivirusItem: item,
  });
  const infected = Number(data.enrichedSummary?.infected || 0);
  if (infected > 0) {
    findings.push(
      finding(
        "critical",
        DOMAIN,
        `${pluralize(infected, "poste infecté", "postes infectés")} (${name})`,
        "Menace active signalée par l'antivirus : vérifier la quarantaine et analyser les postes.",
      ),
    );
  }
  if (stats.incidentCount > 0) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(stats.incidentCount, "incident ouvert", "incidents ouverts")} (${name})`,
      ),
    );
  }
  const endpoints = Array.isArray(sections.endpoints?.items) ? sections.endpoints.items : [];
  const unmanaged = endpoints.filter((row) => row?.isManaged === false).length;
  if (unmanaged > 0) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `${pluralize(unmanaged, "poste sans agent", "postes sans agent")} antivirus`,
        "Postes vus sur le réseau mais non protégés par l'agent.",
      ),
    );
  }
  const usage = percent(stats.licenseUsed, stats.licenseTotal);
  if (stats.licenseTotal > 0 && usage != null && usage >= 95) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `Licences antivirus presque toutes utilisées (${stats.licenseUsed}/${stats.licenseTotal})`,
        "Prévoir des sièges supplémentaires avant l'ajout de nouveaux postes.",
      ),
    );
  }
  const licenseDays = daysFromNow(stats.expirationDate);
  if (licenseDays != null && licenseDays < 0) {
    findings.push(
      finding(
        "critical",
        DOMAIN,
        "Licence antivirus expirée",
        `Fin le ${formatExportDate(stats.expirationDate)}.`,
      ),
    );
  } else if (licenseDays != null && licenseDays <= 30) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `Licence antivirus à renouveler sous ${licenseDays} j`,
        `Fin le ${formatExportDate(stats.expirationDate)}.`,
      ),
    );
  }
  if (data.error) findings.push(finding("info", DOMAIN, `${name} : données en cache`, data.error));
  return stats;
}

function tenantFindings(data, findings) {
  if (!data?.snapshot) {
    if (data?.error) {
      findings.push(finding("info", DOMAIN, "Tenant Microsoft : lecture impossible", data.error));
    }
    return null;
  }
  const stats = buildMicrosoftTenantSecurityStats(data.snapshot, data.mfaDetails || []);
  const report = buildMicrosoftTenantReport(data.snapshot, data.mfaDetails || []);
  const kpis = report?.kpis || {};
  if (stats.adminsTotal > 0 && stats.adminsWithMfa < stats.adminsTotal) {
    const missing = stats.adminsTotal - stats.adminsWithMfa;
    findings.push(
      finding(
        "critical",
        DOMAIN,
        `${pluralize(missing, "administrateur", "administrateurs")} Microsoft 365 sans MFA`,
        "Les comptes à privilèges doivent tous avoir l'authentification multifacteur.",
      ),
    );
  }
  if (stats.nonAdminTotal > 0 && stats.mfaNonAdminPct != null && stats.mfaNonAdminPct < 80) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `MFA activé pour ${stats.mfaNonAdminPct} % des utilisateurs Microsoft 365`,
        `${stats.nonAdminTotal - stats.nonAdminWithMfa} utilisateur(s) sans MFA.`,
      ),
    );
  }
  const scorePct =
    stats.scoreCurrent != null && stats.scoreMax
      ? percent(stats.scoreCurrent, stats.scoreMax)
      : null;
  if (scorePct != null && scorePct < 50) {
    findings.push(
      finding(
        "warning",
        DOMAIN,
        `Secure Score Microsoft à ${scorePct} %`,
        `${stats.scoreCurrent} / ${stats.scoreMax} : des recommandations de sécurité restent à appliquer.`,
      ),
    );
  }
  const unused = Number(kpis.licensesTotal || 0) - Number(kpis.licensesUsed || 0);
  if (kpis.licensesTotal && unused > 0) {
    findings.push(
      finding(
        "info",
        DOMAIN,
        `${pluralize(unused, "licence Microsoft 365 non attribuée", "licences Microsoft 365 non attribuées")}`,
        "Piste d'économie ou réserve pour les arrivées à venir.",
      ),
    );
  }
  if (data.error)
    findings.push(finding("info", DOMAIN, "Tenant Microsoft : données en cache", data.error));
  return { stats, kpis, scorePct };
}

/**
 * Domaine Cyber & Cloud : solutions déclarées (rubriques de la fiche), données lues en direct
 * pour l'antivirus et le tenant, échéances des domaines, certificats et licences.
 */
export function buildCyberDomain({
  bricksByType = {},
  live = [],
  campaigns = [],
  isCommunity = false,
  now = new Date(),
}) {
  const findings = [];
  const facts = {};
  const solutionRows = [];
  const deadlineRows = [];

  const antivirus = bricksByType.Antivirus;
  let antivirusEndpoints = 0;
  let antivirusHealthy = 0;
  let antivirusHealthTotal = 0;
  if (brickAvailable(antivirus, isCommunity)) {
    const items = itemsOf(antivirus);
    if (!items.length) {
      findings.push(
        finding(
          "warning",
          DOMAIN,
          "Aucun antivirus déclaré",
          "Aucune solution antivirus n'est renseignée sur la fiche entreprise.",
        ),
      );
    }
    items.forEach((item, index) => {
      const name = getBrickItemTitle("Antivirus", item, index);
      const entry = live.find((row) => row.type === "Antivirus" && row.item === item);
      const stats = entry ? antivirusFindings(item, entry.data, name, findings) : null;
      if (stats) {
        antivirusEndpoints += stats.endpointsTotal;
        antivirusHealthy += stats.healthyCount;
        antivirusHealthTotal += stats.healthTotal;
      }
      solutionRows.push({
        rubric: antivirus.label || "Antivirus",
        name,
        mode: entry ? "Intégration" : "Déclaratif",
        state: stats
          ? `${stats.endpointsTotal} poste(s)`
          : entry?.data?.error
            ? "Lecture impossible"
            : "—",
      });
    });
    facts.antivirusSolutions = items.length;
  }

  const antispam = bricksByType.Antispam;
  if (brickAvailable(antispam, isCommunity)) {
    const items = itemsOf(antispam);
    if (!items.length) {
      findings.push(finding("info", DOMAIN, "Aucun antispam déclaré"));
    }
    items.forEach((item, index) => {
      const entry = live.find((row) => row.type === "Antispam" && row.item === item);
      if (entry?.data?.error) {
        findings.push(finding("info", DOMAIN, "Antispam : lecture impossible", entry.data.error));
      }
      solutionRows.push({
        rubric: antispam.label || "Antispam",
        name: getBrickItemTitle("Antispam", item, index),
        mode: entry ? "Intégration" : "Déclaratif",
        state: entry?.data?.dashboard
          ? "Synchronisé"
          : entry?.data?.error
            ? "Lecture impossible"
            : "—",
      });
    });
    facts.antispamSolutions = items.length;
  }

  const tenant = bricksByType.TenantMicrosoft;
  let tenantSummary = null;
  if (brickAvailable(tenant, isCommunity)) {
    itemsOf(tenant).forEach((item, index) => {
      const entry = live.find((row) => row.type === "TenantMicrosoft" && row.item === item);
      const result = entry ? tenantFindings(entry.data, findings) : null;
      if (result && !tenantSummary) tenantSummary = result;
      solutionRows.push({
        rubric: tenant.label || "Tenant Microsoft",
        name: getBrickItemTitle("TenantMicrosoft", item, index),
        mode: entry ? "Intégration" : "Déclaratif",
        state: result
          ? `${result.kpis.users ?? "?"} utilisateur(s)`
          : entry?.data?.error
            ? "Lecture impossible"
            : "—",
      });
    });
  }

  let expiringSoon = 0;
  let expired = 0;
  EXPIRY_TYPES.forEach(({ type, kind, getDate, soonDays }) => {
    const brick = bricksByType[type];
    if (!brickAvailable(brick, isCommunity)) return;
    itemsOf(brick).forEach((item, index) => {
      // Les certificats SSL sont nommés par leur hôte, absent des champs du titre générique.
      const name =
        type === "CertificatsSSL" && item?.hostname
          ? String(item.hostname)
          : getBrickItemTitle(type, item, index);
      const date = getDate(item);
      const days = daysFromNow(date, now);
      if (type === "CertificatsSSL" && item?.error) {
        findings.push(
          finding(
            "warning",
            DOMAIN,
            `Certificat ${name} : vérification en échec`,
            String(item.error),
          ),
        );
      }
      if (days == null) return;
      if (days <= EXPIRY_TABLE_DAYS) {
        deadlineRows.push({ kind, name, date: formatExportDate(date), days });
      }
      const autoRenew = type === "NDD" && item?.autoRenew === true;
      if (days < 0) {
        expired += 1;
        findings.push(
          finding(
            type === "LicensesAbonnements" ? "warning" : "critical",
            DOMAIN,
            `${kind} expiré : ${name}`,
            `Échéance dépassée depuis le ${formatExportDate(date)}.`,
          ),
        );
      } else if (days <= soonDays) {
        expiringSoon += 1;
        findings.push(
          finding(
            autoRenew ? "info" : "warning",
            DOMAIN,
            `${kind} à renouveler sous ${days} j : ${name}`,
            autoRenew
              ? `Renouvellement automatique activé (échéance le ${formatExportDate(date)}).`
              : `Échéance le ${formatExportDate(date)}.`,
          ),
        );
      }
    });
    facts[`${type}Count`] = itemsOf(brick).length;
  });

  // Campagnes de déploiement MFA Microsoft 365 en cours.
  const ongoingCampaigns = (Array.isArray(campaigns) ? campaigns : []).filter((campaign) =>
    ["active", "en_cours"].includes(String(campaign?.status || "").toLowerCase()),
  );
  ongoingCampaigns.forEach((campaign) => {
    const rate = Number(campaign?.progress?.current?.rate);
    const objective = Number(campaign?.objective ?? campaign?.objectif_adoption);
    const name = campaign?.name || "Campagne MFA";
    solutionRows.push({
      rubric: "Campagne MFA",
      name,
      mode: "Veritas",
      state: Number.isFinite(rate) ? `${Math.round(rate)} % des utilisateurs couverts` : "En cours",
    });
    if (Number.isFinite(rate) && Number.isFinite(objective) && objective > 0 && rate < objective) {
      findings.push(
        finding(
          "info",
          DOMAIN,
          `Campagne MFA « ${name} » : ${Math.round(rate)} % pour un objectif de ${Math.round(objective)} %`,
          "Relancer les utilisateurs qui n'ont pas encore activé la double authentification.",
        ),
      );
    }
  });
  if (ongoingCampaigns.length) {
    facts.mfaCampaigns = ongoingCampaigns.map((campaign) => ({
      name: campaign?.name || "",
      coveragePct: Number.isFinite(Number(campaign?.progress?.current?.rate))
        ? Math.round(Number(campaign.progress.current.rate))
        : null,
      objectivePct: Number(campaign?.objective ?? campaign?.objectif_adoption) || null,
    }));
  }

  deadlineRows.sort((a, b) => a.days - b.days);
  const healthPct = percent(antivirusHealthy, antivirusHealthTotal);
  const kpis = [
    {
      label: "Postes protégés",
      value: antivirusEndpoints || "—",
      hint: healthPct != null ? `${healthPct} % sains` : "Antivirus",
      tone: healthPct != null && healthPct < 100 ? "critical" : null,
    },
    {
      label: "MFA admin",
      value:
        tenantSummary?.stats?.mfaAdminPct != null ? `${tenantSummary.stats.mfaAdminPct} %` : "—",
      hint: "Microsoft 365",
      tone:
        tenantSummary?.stats?.mfaAdminPct != null && tenantSummary.stats.mfaAdminPct < 100
          ? "critical"
          : null,
    },
    {
      label: "Secure Score",
      value: tenantSummary?.scorePct != null ? `${tenantSummary.scorePct} %` : "—",
      hint: "Microsoft 365",
    },
    {
      label: "Échéances 30 j",
      value: expiringSoon,
      hint: "Domaines, certificats, licences",
      tone: expiringSoon ? "warning" : null,
    },
    {
      label: "Expirés",
      value: expired,
      hint: "Échéance dépassée",
      tone: expired ? "critical" : null,
    },
  ];

  const tables = [
    buildExportTable(
      "cyber-solutions",
      "Solutions",
      [
        { label: "Rubrique", get: (row) => row.rubric },
        { label: "Solution", get: (row) => row.name },
        { label: "Source", get: (row) => row.mode },
        { label: "État", get: (row) => row.state },
      ],
      solutionRows,
      { emptyLabel: "Aucune solution déclarée" },
    ),
    buildExportTable(
      "cyber-deadlines",
      `Échéances sous ${EXPIRY_TABLE_DAYS} jours`,
      [
        { label: "Type", get: (row) => row.kind },
        { label: "Élément", get: (row) => row.name },
        { label: "Échéance", get: (row) => row.date },
        { label: "Jours", get: (row) => String(row.days) },
      ],
      deadlineRows,
      { emptyLabel: "Aucune échéance dans les 90 prochains jours" },
    ),
  ];

  const hasData =
    solutionRows.length > 0 || deadlineRows.length > 0 || Object.keys(facts).length > 0;
  return makeDomain({
    id: DOMAIN,
    title: "Cyber & Cloud",
    headline: solutionRows.length
      ? `${pluralize(solutionRows.length, "solution suivie", "solutions suivies")}, ${pluralize(expiringSoon + expired, "échéance proche ou dépassée", "échéances proches ou dépassées")}`
      : "Aucune solution déclarée",
    kpis,
    findings,
    tables,
    hasData,
    facts: { ...facts, antivirusEndpoints, expiringSoon, expired },
  });
}

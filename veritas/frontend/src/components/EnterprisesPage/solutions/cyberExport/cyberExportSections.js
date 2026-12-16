/**
 * Sections d'export des vues Cyber & Cloud : chaque vue devient
 * `{ title, subtitle, meta, notes, kpis, tables }`, des textes prêts pour le PDF et le CSV,
 * calculés avec les mêmes fonctions que l'écran.
 */
import { getCyberBrickColumns } from "../CyberBrickItemsTable";
import {
  buildAntivirusListSections,
  buildAntivirusOverviewStats,
  getAntivirusCompanyName,
  getEndpointOsLabel,
  getEndpointRole,
  isEndpointInfected,
} from "../antivirusOverviewData";
import {
  ANTISPAM_SECTION_COLUMNS,
  buildAntispamSectionViews,
  formatAntispamCellValue,
  formatAntispamDate,
} from "../antispamOverviewData";
import { getAntivirusEventTypeMeta, normalizeAntivirusEventLog } from "../antivirusEventLogUtils";
import { getAntispamEventTypeMeta, normalizeAntispamEventLog } from "../antispamEventLogUtils";
import {
  buildMicrosoftTenantLicenseRows,
  buildMicrosoftTenantReport,
  buildMicrosoftTenantSecurityStats,
  buildMicrosoftTenantUserRows,
} from "../microsoftTenantOverviewData";
import { formatMicrosoftTenantSummary } from "../microsoftTenantSolutionUtils";
import { getBrickItemSubtitle, getBrickItemTitle } from "../../impactMap/infraMapUtils";
import {
  daysUntil,
  formatExportDate,
  formatExportDateTime,
  toExportText,
} from "./cyberExportFormat";

const yesNo = (value) => (value ? "Oui" : "Non");
const pct = (part, total) => (total ? Math.round((Number(part) / Number(total)) * 100) : null);

export function buildExportTable(id, title, columns, items, { emptyLabel } = {}) {
  const list = Array.isArray(items) ? items : [];
  return {
    id,
    title,
    columns: columns.map((column) => column.label),
    rows: list.map((item) => columns.map((column) => toExportText(column.get(item)))),
    emptyLabel,
  };
}

function solutionTitle(type, item, index = 0) {
  return getBrickItemTitle(type, item, index);
}

/** Titre d'une section : « Antivirus », ou « Antivirus · Bitdefender » s'il y a plusieurs solutions. */
export function cyberSectionTitle(label, type, item, { withItemName = false, index = 0 } = {}) {
  if (!withItemName || !item) return label;
  return `${label} · ${solutionTitle(type, item, index)}`;
}

// ---------------------------------------------------------------------------
// Tableaux simples : noms de domaine, certificats SSL, licences & abonnements
// ---------------------------------------------------------------------------

function expiryKpis(items, getExpiry) {
  let expired = 0;
  let soon = 0;
  items.forEach((item) => {
    const days = daysUntil(getExpiry(item));
    if (days == null) return;
    if (days < 0) expired += 1;
    else if (days <= 30) soon += 1;
  });
  return [
    { label: "Expirent sous 30 j", value: soon, hint: "À renouveler" },
    { label: "Expirés", value: expired, hint: "Date dépassée" },
  ];
}

/** Échéance d'un certificat : jours restants mesurés par la sonde, sinon date de fin. */
export function sslExpiry(item) {
  if (item?.daysRemaining != null && item.daysRemaining !== "") {
    const days = Number(item.daysRemaining);
    if (Number.isFinite(days)) return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }
  return item?.expiration || item?.validTo || item?.expiryDate;
}

const TABLE_VIEWS = {
  NDD: {
    tableTitle: "Noms de domaine",
    unit: "Domaines",
    kpis: (items) => [
      ...expiryKpis(items, (item) => item?.expiration),
      {
        label: "Renouvellement auto",
        value: items.filter((item) => item?.autoRenew === true).length,
        hint: "Domaines",
      },
    ],
  },
  CertificatsSSL: {
    tableTitle: "Certificats SSL",
    unit: "Certificats",
    kpis: (items) => [
      ...expiryKpis(items, sslExpiry),
      {
        label: "En erreur",
        value: items.filter((item) => item?.error).length,
        hint: "Vérification échouée",
      },
    ],
  },
  LicensesAbonnements: {
    tableTitle: "Licences & abonnements",
    unit: "Éléments",
    kpis: (items) => expiryKpis(items, (item) => item?.expiration),
  },
};

export function isCyberTableExportType(type) {
  return Boolean(TABLE_VIEWS[type]);
}

export function buildCyberTableSection(type, items, { title } = {}) {
  const view = TABLE_VIEWS[type] || { tableTitle: title || type, unit: "Éléments", kpis: () => [] };
  const list = Array.isArray(items) ? items : [];
  return {
    id: type,
    title: title || view.tableTitle,
    kpis: [{ label: view.unit, value: list.length, hint: "Total" }, ...view.kpis(list)],
    tables: [buildExportTable(type, view.tableTitle, getCyberBrickColumns(type), list)],
    csvTableOnly: true,
  };
}

// ---------------------------------------------------------------------------
// Antivirus (Bitdefender GravityZone)
// ---------------------------------------------------------------------------

const ANTIVIRUS_EVENT_COLUMNS = [
  { label: "Date", get: (row) => formatExportDateTime(row.at) },
  { label: "Type", get: (row) => getAntivirusEventTypeMeta(row.type).label },
  { label: "Poste", get: (row) => row.endpointName },
  { label: "Événement", get: (row) => row.message },
];

export function buildAntivirusSection({ item, data, title = "Antivirus" }) {
  const sections = data?.dashboard?.sections || {};
  const companyName = getAntivirusCompanyName(sections, item);
  const mode = item?.mappingMode === "dedicated" ? "Tenant dédié" : "Tenant global";
  const base = {
    id: "Antivirus",
    title,
    subtitle: `Bitdefender GravityZone · ${companyName}`,
    meta: [
      { label: "Mode", value: item?.companyId ? mode : "" },
      { label: "Dernière lecture", value: formatExportDateTime(data?.lastSync) },
    ],
    notes: data?.error ? [data.error] : [],
  };
  if (!data?.dashboard) {
    return {
      ...base,
      notes: [...base.notes, "Aucune donnée GravityZone disponible pour cette solution."],
      kpis: [],
      tables: [],
    };
  }
  const lists = buildAntivirusListSections(sections, data.enrichedEndpoints);
  const stats = buildAntivirusOverviewStats({
    sections,
    statistics: data.statistics,
    enrichedSummary: data.enrichedSummary,
    antivirusItem: item,
  });
  const kpis = [
    { label: "Postes", value: stats.endpointsTotal, hint: "Inventaire réseau" },
    { label: "Incidents", value: stats.incidentCount, hint: "Ouverts" },
    { label: "Quarantaine", value: stats.quarantineCount, hint: "Fichiers isolés" },
    {
      label: "Santé",
      value: stats.healthTotal ? `${stats.healthyCount}/${stats.healthTotal}` : "0/0",
      hint: stats.healthPct != null ? `${stats.healthPct} % sains` : "Postes sains",
    },
    {
      label: "Licences",
      value: `${stats.licenseUsed}/${stats.licenseTotal}`,
      hint: `${stats.licenseAvailable} disponible(s)`,
    },
    {
      label: "Expiration licence",
      value: formatExportDate(stats.expirationDate) || "—",
      hint: stats.expirationDate ? "Date de fin" : "Non renseignée",
    },
    {
      label: "Physiques",
      value: stats.physical,
      hint: `${stats.typePct(stats.physical)} % du parc`,
    },
    { label: "Virtuels", value: stats.virtual, hint: `${stats.typePct(stats.virtual)} % du parc` },
    { label: "Autres", value: stats.other, hint: `${stats.typePct(stats.other)} % du parc` },
  ];
  const tables = [
    buildExportTable(
      "endpoints",
      "Postes",
      [
        { label: "Type", get: (row) => row.roleLabel || getEndpointRole(row).label },
        { label: "Poste", get: (row) => row.name },
        { label: "OS", get: (row) => getEndpointOsLabel(row) },
        { label: "IP", get: (row) => row.ip },
        { label: "Géré", get: (row) => yesNo(row.isManaged) },
        { label: "Infecté", get: (row) => yesNo(isEndpointInfected(row)) },
      ],
      lists.endpoints?.items,
    ),
    buildExportTable(
      "policies",
      "Politiques",
      [
        { label: "Politique", get: (row) => row.name },
        { label: "Postes", get: (row) => row.workstations ?? 0 },
        {
          label: "Appliquée",
          get: (row) => `${row.appliedCount ?? 0} / ${row.workstations ?? 0}`,
        },
      ],
      lists.policies?.items,
    ),
    buildExportTable(
      "quarantine",
      "Quarantaine",
      [
        { label: "Fichier", get: (row) => row.fileName },
        { label: "Chemin", get: (row) => row.filePath },
        { label: "Menace", get: (row) => row.threat },
        { label: "Poste", get: (row) => row.endpoint },
        { label: "Date", get: (row) => formatExportDateTime(row.quarantinedAt) },
      ],
      lists.quarantine?.items,
    ),
    buildExportTable(
      "history",
      "Historique",
      ANTIVIRUS_EVENT_COLUMNS,
      normalizeAntivirusEventLog(data.eventLog),
      { emptyLabel: "Aucun événement enregistré" },
    ),
  ];
  return { ...base, kpis, tables };
}

// ---------------------------------------------------------------------------
// Antispam (Mailinblack Protect)
// ---------------------------------------------------------------------------

const ANTISPAM_TABLES = [
  { key: "domains", title: "Domaines", always: true },
  { key: "users", title: "Utilisateurs", always: true },
  { key: "licenses", title: "Licences" },
  { key: "emails", title: "Adresses e-mail" },
  { key: "servers", title: "Serveurs" },
  { key: "senders", title: "Expéditeurs" },
  { key: "spools", title: "Files d’attente" },
];

const ANTISPAM_EVENT_COLUMNS = [
  { label: "Date", get: (row) => formatExportDateTime(row.at) },
  { label: "Type", get: (row) => getAntispamEventTypeMeta(row.type).label },
  { label: "Élément", get: (row) => row.subjectName },
  { label: "Événement", get: (row) => row.message },
];

function antispamColumns(key) {
  return (ANTISPAM_SECTION_COLUMNS[key] || []).map((column) => ({
    label: column.label,
    get: (row) =>
      typeof column.render === "function"
        ? column.render(row)
        : formatAntispamCellValue(row?.[column.key]),
  }));
}

export function buildAntispamSection({ item, data, title = "Antispam" }) {
  const sections = data?.dashboard?.sections || {};
  const customer = sections.customer?.data || null;
  const customerName =
    customer?.name || item?.customerName || item?.nom || item?.name || "Mailinblack Protect";
  const base = {
    id: "Antispam",
    title,
    subtitle: `Mailinblack Protect · ${customerName}`,
    meta: [
      { label: "ID client", value: customer?.id ?? item?.customerId ?? "" },
      { label: "Domaine principal", value: customer?.domain || "" },
      { label: "Statut", value: customer?.status || "" },
      { label: "Dernière lecture", value: formatAntispamDate(data?.lastSync).replace(/^-$/, "") },
    ],
    notes: data?.error ? [data.error] : [],
  };
  if (!data?.dashboard) {
    return {
      ...base,
      notes: [...base.notes, "Aucune donnée Mailinblack disponible pour cette solution."],
      kpis: [],
      tables: [],
    };
  }
  const views = buildAntispamSectionViews(sections);
  const licenseTotal = sections.licenses?.summary?.total ?? item?.licencesTotales ?? null;
  const licenseUsed = sections.licenses?.summary?.used ?? item?.licencesUtilisees ?? null;
  const licenseAvailable =
    licenseTotal != null && licenseUsed != null
      ? Math.max(0, Number(licenseTotal) - Number(licenseUsed))
      : null;
  const kpis = [
    {
      label: "Utilisateurs",
      value: sections.users?.total ?? item?.utilisateursProteges ?? 0,
      hint: "Comptes protégés",
    },
    {
      label: "Domaines",
      value: sections.domains?.total ?? item?.domainesSurveilles ?? 0,
      hint: "Domaines surveillés",
    },
    { label: "E-mails", value: views.emails?.total ?? 0, hint: "Adresses admin" },
    { label: "Expéditeurs", value: sections.senders?.total ?? 0, hint: "Liste Protect" },
    { label: "Files d’attente", value: sections.spools?.total ?? 0, hint: "Messages en file" },
    { label: "Licences totales", value: licenseTotal ?? "—", hint: "Sièges achetés" },
    { label: "Licences utilisées", value: licenseUsed ?? "—", hint: "Sièges attribués" },
    { label: "Licences disponibles", value: licenseAvailable ?? "—", hint: "Sièges restants" },
  ];
  const tables = ANTISPAM_TABLES.filter(
    (table) => table.always || (views[table.key]?.items || []).length > 0,
  ).map((table) =>
    buildExportTable(table.key, table.title, antispamColumns(table.key), views[table.key]?.items),
  );
  tables.push(
    buildExportTable(
      "history",
      "Historique",
      ANTISPAM_EVENT_COLUMNS,
      normalizeAntispamEventLog(data.eventLog),
      { emptyLabel: "Aucun événement enregistré" },
    ),
  );
  return { ...base, kpis, tables };
}

// ---------------------------------------------------------------------------
// Tenant Microsoft 365
// ---------------------------------------------------------------------------

export function buildMicrosoftTenantSection({ item, data, client, title = "Tenant Microsoft" }) {
  const summary = formatMicrosoftTenantSummary(item, client);
  const snapshot = data?.snapshot || null;
  const base = {
    id: "TenantMicrosoft",
    title,
    subtitle: `Microsoft 365 · ${summary.label || "Tenant Microsoft"}`,
    meta: [
      { label: "Tenant ID", value: summary.tenantId || item?.tenantId || "" },
      { label: "Dernière synchronisation", value: formatExportDateTime(data?.lastUpdate) },
    ],
    notes: data?.error ? [data.error] : [],
  };
  if (!snapshot) {
    return {
      ...base,
      notes: [...base.notes, "Aucune donnée synchronisée pour ce tenant."],
      kpis: [],
      tables: [],
    };
  }
  const mfaDetails = data?.mfaDetails || [];
  const report = buildMicrosoftTenantReport(snapshot, mfaDetails);
  const kpisData = report?.kpis || {};
  const stats = buildMicrosoftTenantSecurityStats(snapshot, mfaDetails);
  const licensePct = pct(kpisData.licensesUsed, kpisData.licensesTotal);
  const scorePct =
    stats.scoreCurrent != null && stats.scoreMax ? pct(stats.scoreCurrent, stats.scoreMax) : null;
  const kpis = [
    { label: "Utilisateurs", value: kpisData.users ?? "—", hint: "Comptes Entra ID" },
    {
      label: "Licences",
      value:
        kpisData.licensesUsed != null && kpisData.licensesTotal != null
          ? `${kpisData.licensesUsed}/${kpisData.licensesTotal}`
          : "—",
      hint: licensePct != null ? `${licensePct} % utilisées` : "Consommation",
    },
    {
      label: "Secure Score",
      value: stats.scoreCurrent != null ? `${stats.scoreCurrent} / ${stats.scoreMax ?? "—"}` : "—",
      hint: scorePct != null ? `${scorePct} % obtenus` : "Microsoft Secure Score",
    },
    {
      label: "MFA admin",
      value: stats.mfaAdminPct != null ? `${stats.mfaAdminPct} %` : "—",
      hint: stats.adminsTotal
        ? `${stats.adminsWithMfa} / ${stats.adminsTotal} admins`
        : "Utilisateurs admin",
    },
    {
      label: "MFA non admin",
      value: stats.mfaNonAdminPct != null ? `${stats.mfaNonAdminPct} %` : "—",
      hint: stats.nonAdminTotal
        ? `${stats.nonAdminWithMfa} / ${stats.nonAdminTotal} utilisateurs`
        : "Utilisateurs non admin",
    },
  ];
  const tables = [
    buildExportTable(
      "licenses",
      "Licences",
      getCyberBrickColumns("Office365Licenses"),
      buildMicrosoftTenantLicenseRows(snapshot),
      { emptyLabel: "Aucune licence synchronisée" },
    ),
    buildExportTable(
      "users",
      "Utilisateurs",
      getCyberBrickColumns("Office365Users"),
      buildMicrosoftTenantUserRows(snapshot, mfaDetails),
      { emptyLabel: "Aucun utilisateur synchronisé" },
    ),
  ];
  return { ...base, kpis, tables };
}

// ---------------------------------------------------------------------------
// Rubriques sans données d'intégration
// ---------------------------------------------------------------------------

/** Solution déclarée sans intégration (pas de données à lire) : son nom et son détail. */
export function buildManualSolutionSection(type, label, item, { title, index = 0 } = {}) {
  const detail = getBrickItemSubtitle(type, item);
  return {
    id: type,
    title: title || label,
    subtitle: solutionTitle(type, item, index),
    meta: [{ label: "Détail", value: detail }],
    notes: ["Solution déclarée sans intégration : aucune donnée détaillée à exporter."],
    kpis: [],
    tables: [],
  };
}

/** Rubrique sans aucune solution configurée. */
export function buildEmptyCyberSection(type, label) {
  return {
    id: type,
    title: label,
    notes: ["Aucune solution configurée pour cette entreprise."],
    kpis: [],
    tables: [],
  };
}

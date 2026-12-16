import { mapClientHardwareEquipment } from "../../../../api/equipment/equipment";
import { buildComputerFleetStats } from "../../../../utils/equipment/computerFleetStats";
import { formatExportDate } from "../../solutions/cyberExport/cyberExportFormat";
import { buildExportTable } from "../../solutions/cyberExport/cyberExportSections";
import { daysFromNow, finding, makeDomain, pluralize } from "../enterpriseReportModel";

const DOMAIN = "infrastructure";

const TYPE_LABELS = {
  Servers: "Serveurs",
  NAS: "Stockage NAS",
  Firewalls: "Pare-feu",
  Switch: "Switchs",
  BorneWifi: "Bornes Wi-Fi",
  Routeur: "Routeurs",
  Alimentation: "Onduleurs",
  TOIP: "Téléphonie IP",
  Internet: "Accès Internet",
  Ordinateurs: "Postes de travail",
};

const TYPE_ORDER = Object.keys(TYPE_LABELS);

/** Équipements dont l'arrêt touche toute l'entreprise : ils doivent être supervisés. */
const CORE_TYPES = new Set(["Servers", "NAS", "Firewalls", "Switch"]);

/** Types dont la garantie constructeur est suivie (pas les liens Internet ni la ToIP). */
const WARRANTY_TYPES = new Set([
  "Servers",
  "NAS",
  "Firewalls",
  "Switch",
  "BorneWifi",
  "Routeur",
  "Alimentation",
]);

const DEADLINE_TABLE_DAYS = 90;

function isVirtualServer(equipment) {
  const raw = equipment?.rawData || {};
  const type = String(equipment?.typeServer || raw.typeServer || "").toLowerCase();
  return type === "virtuel";
}

function isMonitored(equipment) {
  return Boolean(
    equipment?.checkmkMapping?.checkmk_host_name ||
    equipment?.agentManaged ||
    equipment?.rmmAgentId,
  );
}

/** Fin de support des systèmes serveur Windows (support étendu Microsoft). */
const SERVER_OS_END = [
  { pattern: /server\s*2008/i, label: "Windows Server 2008", end: "2020-01-14" },
  { pattern: /server\s*2012/i, label: "Windows Server 2012", end: "2023-10-10" },
  { pattern: /server\s*2016/i, label: "Windows Server 2016", end: "2027-01-12" },
];

function serverOsEnd(systeme) {
  const text = String(systeme || "");
  return SERVER_OS_END.find((entry) => entry.pattern.test(text)) || null;
}

function namesOf(list, max = 4) {
  const names = list.map((item) => item.name).filter(Boolean);
  const head = names.slice(0, max).join(", ");
  return names.length > max ? `${head}… (+${names.length - max})` : head;
}

/**
 * Domaine Infrastructure : parc par type, supervision des équipements cœur de réseau,
 * garanties, licences de pare-feu, batteries d'onduleurs, fin de support des serveurs et
 * état du parc de postes (Windows 10, mises à jour, disques, agents).
 */
export function buildInfrastructureDomain({ client, now = new Date() }) {
  const equipment = mapClientHardwareEquipment({
    id: client?.id,
    name: client?.name,
    equipements: client?.equipements || {},
    sites: client?.sites || [],
  }).filter((item) => item?.is_active !== false);
  const findings = [];
  const deadlines = [];
  const byType = new Map();
  equipment.forEach((item) => {
    const key = TYPE_LABELS[item.type] ? item.type : "Autres";
    if (!byType.has(key)) byType.set(key, []);
    byType.get(key).push(item);
  });

  const pushDeadline = (item, kind, date) => {
    const days = daysFromNow(date, now);
    if (days == null || days > DEADLINE_TABLE_DAYS) return days;
    deadlines.push({
      name: item.name,
      type: TYPE_LABELS[item.type] || item.type,
      kind,
      date: formatExportDate(date),
      days,
    });
    return days;
  };

  // Garanties (hors postes, traités avec les statistiques de parc).
  const warrantyExpired = [];
  const warrantySoon = [];
  equipment
    .filter((item) => WARRANTY_TYPES.has(item.type) && !isVirtualServer(item))
    .forEach((item) => {
      const days = pushDeadline(item, "Garantie", item.expirationGarantie);
      if (days == null) return;
      if (days < 0) warrantyExpired.push(item);
      else if (days <= DEADLINE_TABLE_DAYS) warrantySoon.push(item);
    });
  if (warrantyExpired.length) {
    const core = warrantyExpired.filter((item) => CORE_TYPES.has(item.type));
    findings.push(
      finding(
        core.length ? "warning" : "info",
        DOMAIN,
        `${pluralize(warrantyExpired.length, "équipement hors garantie", "équipements hors garantie")}`,
        namesOf(warrantyExpired),
      ),
    );
  }
  if (warrantySoon.length) {
    findings.push(
      finding(
        "info",
        DOMAIN,
        `${pluralize(warrantySoon.length, "garantie arrive", "garanties arrivent")} à échéance sous ${DEADLINE_TABLE_DAYS} jours`,
        namesOf(warrantySoon),
      ),
    );
  }

  // Licences et maintenance des pare-feu.
  equipment
    .filter((item) => item.type === "Firewalls" && Array.isArray(item.licences))
    .forEach((item) => {
      item.licences.forEach((licence) => {
        const date = licence?.expiration || licence?.dateExpiration;
        const label = licence?.nom || licence?.type || "Licence";
        const days = pushDeadline(item, `Licence ${label}`, date);
        if (days == null) return;
        if (days < 0) {
          findings.push(
            finding(
              "warning",
              DOMAIN,
              `Pare-feu ${item.name} : licence « ${label} » expirée`,
              `Depuis le ${formatExportDate(date)} : filtrage, mises à jour ou support peuvent être coupés.`,
            ),
          );
        } else if (days <= 30) {
          findings.push(
            finding(
              "warning",
              DOMAIN,
              `Pare-feu ${item.name} : licence « ${label} » à renouveler sous ${days} j`,
              `Échéance le ${formatExportDate(date)}.`,
            ),
          );
        }
      });
    });

  // Batteries d'onduleurs.
  equipment
    .filter((item) => item.type === "Alimentation" && item.dateBatterie)
    .forEach((item) => {
      const days = pushDeadline(item, "Batterie", item.dateBatterie);
      if (days != null && days < 0) {
        findings.push(
          finding(
            "warning",
            DOMAIN,
            `Onduleur ${item.name} : batterie à remplacer`,
            `Date de remplacement dépassée (${formatExportDate(item.dateBatterie)}).`,
          ),
        );
      }
    });

  // Systèmes serveur en fin de support.
  equipment
    .filter((item) => item.type === "Servers")
    .forEach((item) => {
      const eol = serverOsEnd(item.systeme);
      if (!eol) return;
      const days = daysFromNow(eol.end, now);
      if (days == null) return;
      if (days < 0) {
        findings.push(
          finding(
            "warning",
            DOMAIN,
            `Serveur ${item.name} sous ${eol.label}, hors support`,
            `Plus de correctifs de sécurité depuis le ${formatExportDate(eol.end)} : prévoir une migration.`,
          ),
        );
      } else if (days <= 365) {
        findings.push(
          finding(
            "warning",
            DOMAIN,
            `Serveur ${item.name} sous ${eol.label} : fin de support le ${formatExportDate(eol.end)}`,
            "Planifier la migration avant la fin des correctifs de sécurité.",
          ),
        );
      }
    });

  // Équipements cœur non supervisés.
  const unmonitored = equipment.filter((item) => CORE_TYPES.has(item.type) && !isMonitored(item));
  if (unmonitored.length) {
    findings.push(
      finding(
        "info",
        DOMAIN,
        `${pluralize(unmonitored.length, "équipement cœur non supervisé", "équipements cœur non supervisés")}`,
        `${namesOf(unmonitored)} : aucune sonde ni agent rattaché.`,
      ),
    );
  }

  // Parc de postes.
  const computers = byType.get("Ordinateurs") || [];
  const fleet = computers.length ? buildComputerFleetStats(computers) : null;
  if (fleet) {
    if (fleet.lifecycle?.windows10) {
      findings.push(
        finding(
          "warning",
          DOMAIN,
          `${pluralize(fleet.lifecycle.windows10, "poste", "postes")} sous Windows 10`,
          "Windows 10 n'a plus de correctifs de sécurité depuis le 14/10/2025 : migrer vers Windows 11.",
        ),
      );
    }
    if (fleet.diskAlerts) {
      findings.push(
        finding(
          "warning",
          DOMAIN,
          `${pluralize(fleet.diskAlerts, "poste", "postes")} avec un disque presque plein`,
          "Espace utilisé supérieur à 85 %.",
        ),
      );
    }
    if (fleet.windowsUpdates?.pending) {
      findings.push(
        finding(
          "info",
          DOMAIN,
          `${pluralize(fleet.windowsUpdates.pending, "poste", "postes")} avec des mises à jour Windows en attente`,
          fleet.windowsUpdates.pendingTotal
            ? `${fleet.windowsUpdates.pendingTotal} mise(s) à jour au total.`
            : "",
        ),
      );
    }
    if (fleet.agentStatus?.offline) {
      findings.push(
        finding(
          "info",
          DOMAIN,
          `${pluralize(fleet.agentStatus.offline, "agent RMM hors ligne", "agents RMM hors ligne")}`,
        ),
      );
    }
    if (fleet.warranty?.expired) {
      findings.push(
        finding(
          "info",
          DOMAIN,
          `${pluralize(fleet.warranty.expired, "poste hors garantie", "postes hors garantie")}`,
          fleet.warranty.aging ? `${fleet.warranty.aging} poste(s) de plus de 5 ans.` : "",
        ),
      );
    }
  }

  deadlines.sort((a, b) => a.days - b.days);
  const typeRows = [...byType.entries()]
    .sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]))
    .map(([type, list]) => ({
      type: TYPE_LABELS[type] || type,
      count: list.length,
      monitored: list.filter(isMonitored).length,
      outOfWarranty: list.filter((item) => {
        if (!WARRANTY_TYPES.has(item.type) && item.type !== "Ordinateurs") return false;
        const days = daysFromNow(item.expirationGarantie, now);
        return days != null && days < 0;
      }).length,
    }));

  const serversCount = (byType.get("Servers") || []).length;
  const coreTotal = equipment.filter((item) => CORE_TYPES.has(item.type)).length;
  const kpis = [
    { label: "Équipements", value: equipment.length, hint: `${byType.size} familles` },
    { label: "Serveurs", value: serversCount, hint: "Physiques et virtuels" },
    {
      label: "Postes",
      value: computers.length,
      hint: fleet ? `${fleet.rmmCoveragePct} % avec agent` : "Parc",
    },
    {
      label: "Cœur supervisé",
      value: coreTotal ? `${coreTotal - unmonitored.length}/${coreTotal}` : "—",
      hint: "Serveurs, stockage, pare-feu, switchs",
      tone: unmonitored.length ? "warning" : null,
    },
    {
      label: "Hors garantie",
      value: warrantyExpired.length + (fleet?.warranty?.expired || 0),
      hint: "Équipements et postes",
      tone: warrantyExpired.length ? "warning" : null,
    },
  ];
  if (fleet?.fleetHealth?.score != null) {
    kpis.push({
      label: "Santé du parc",
      value: `${fleet.fleetHealth.score} %`,
      hint: "Postes sans point d'attention",
      tone: fleet.fleetHealth.score < 70 ? "warning" : null,
    });
  }

  const tables = [
    buildExportTable(
      "infra-types",
      "Parc par type",
      [
        { label: "Type", get: (row) => row.type },
        { label: "Nombre", get: (row) => String(row.count) },
        { label: "Supervisés", get: (row) => String(row.monitored) },
        { label: "Hors garantie", get: (row) => String(row.outOfWarranty) },
      ],
      typeRows,
      { emptyLabel: "Aucun équipement déclaré" },
    ),
    buildExportTable(
      "infra-deadlines",
      `Échéances matériel sous ${DEADLINE_TABLE_DAYS} jours`,
      [
        { label: "Équipement", get: (row) => row.name },
        { label: "Type", get: (row) => row.type },
        { label: "Échéance", get: (row) => row.kind },
        { label: "Date", get: (row) => row.date },
        { label: "Jours", get: (row) => String(row.days) },
      ],
      deadlines,
      { emptyLabel: "Aucune échéance dans les 90 prochains jours" },
    ),
  ];

  return makeDomain({
    id: DOMAIN,
    title: "Infrastructure",
    headline: equipment.length
      ? `${pluralize(equipment.length, "équipement", "équipements")} dont ${pluralize(computers.length, "poste", "postes")}`
      : "Aucun équipement déclaré",
    kpis,
    findings,
    tables,
    hasData: equipment.length > 0,
    facts: {
      equipmentTotal: equipment.length,
      byType: Object.fromEntries(typeRows.map((row) => [row.type, row.count])),
      unmonitoredCore: unmonitored.length,
      warrantyExpired: warrantyExpired.length,
      computers: computers.length,
      windows10: fleet?.lifecycle?.windows10 || 0,
      diskAlerts: fleet?.diskAlerts || 0,
      pendingUpdates: fleet?.windowsUpdates?.pending || 0,
    },
  });
}

#!/usr/bin/env node
/**
 * Complète la base de DÉMO (scripts/demo-db.mjs) pour les captures d'écran : alertes du centre
 * de supervision, cartographie d'impact d'une entreprise, agents RMM Windows avec inventaire et
 * historique d'actions, compte et habillage du portail client. Données fictives uniquement.
 *
 *   node scripts/demo-db.mjs run scripts/seed-demo-showcase.mjs
 *
 * À lancer après seed-demo-data.mjs, backend de démo démarré : les agents envoient leur
 * inventaire par l'API (POST /api/rmm/heartbeat), comme un vrai agent. DEMO_API_URL change
 * l'adresse du backend (http://localhost:3006 par défaut).
 *
 * Relançable : remplace ce qu'il a créé et remet les horodatages à l'heure (alertes récentes,
 * synchro Checkmk fraîche, agents en ligne). Le mot de passe du compte portail est écrit dans
 * e2e/.auth/demo-client.json (ignoré par git), jamais affiché.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcrypt";
import { closeDBConnections, initDBConnection, pool } from "../database/db.js";
import { hashRmmSecret } from "../utils/rmm/rmmCrypto.js";
import { validateJobRequest } from "../routes/rmm/rmmJobs.js";
import { normalizePortalBrandingInput } from "../utils/portal/clientPortalBranding.js";
import { formatMonitorIssueLabel } from "../utils/supervision/monitorIssueLabel.js";
import {
  ensureSupervisionAlertsSeen,
  upsertAndActOnSupervisionAlert,
} from "../utils/supervision/supervisionAlerts.js";
import { takeSupervisionAlert } from "../utils/supervision/supervisionInterventions.js";
import { reconcileEquipmentLifecycleSupervisionAlerts } from "../utils/supervision/equipmentLifecycleSupervisionReconcile.js";

/** Compte administrateur créé par `demo-db.mjs init`. */
const DEMO_ADMIN_EMAIL = "camille.laurent@msp-demo.test";

const API_URL = String(process.env.DEMO_API_URL || "http://localhost:3006").replace(/\/+$/, "");
const AUTH_FILE = path.resolve(import.meta.dirname, "..", "..", "e2e", ".auth", "demo-client.json");
const AGENT_VERSION = "1.2.2";
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.now();
const ago = (ms) => new Date(NOW - ms).toISOString();

let seed = 7;
function rand() {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
}
const between = (min, max) => Math.round(min + rand() * (max - min));

const CLIENT_NAMES = {
  boulangerie: "Boulangeries Morin & Fils",
  cabinet: "Cabinet Lefèvre Avocats",
  clinique: "Clinique Vétérinaire des Tilleuls",
  transports: "Transports Garnier Logistique",
  archi: "Atelier Nuances Architecture",
  mairie: "Mairie de Saint-Aubin-les-Prés",
  hotel: "Hôtel Le Belvédère",
  industrie: "Mécanique de Précision Roux",
};

const TABLE = {
  servers: "v_b_clients_m_servers",
  firewall: "v_b_clients_m_firewall",
  switch: "v_b_clients_m_switch",
  wifi: "v_b_clients_m_wifi",
  stockage: "v_b_clients_m_stockage",
  alimentation: "v_b_clients_m_alimentation",
  internet: "v_b_clients_m_internet",
  ordinateurs: "v_b_clients_m_ordinateurs",
};
/** Type affiché par la cartographie (même valeur que la liste d'inventaire). */
const NODE_TYPE = {
  servers: "Serveurs",
  firewall: "Firewalls",
  switch: "Switch",
  wifi: "BorneWifi",
  stockage: "Stockage",
  internet: "Internet",
};

// ---------------------------------------------------------------------------
// Alertes du centre de supervision (format des alertes Checkmk)
// ---------------------------------------------------------------------------
const ALERTS = [
  {
    client: "transports",
    family: "servers",
    name: "GAR-FILES-01",
    severity: "critical",
    service: "Filesystem E:/",
    output:
      "CRIT - 96.8% used (1.86 of 1.92 TiB), trend: +18.4 GiB / 24 hours - time left until disk full: 3 days 4 hours",
    agoMin: 14,
    take: "Nathan Petit",
  },
  {
    client: "industrie",
    family: "servers",
    name: "ROU-APP-01",
    severity: "critical",
    service: "Service MSSQL$PROD",
    output: "CRIT - SQL Server (PROD): stopped (start type: auto)",
    agoMin: 6,
  },
  {
    client: "mairie",
    family: "firewall",
    name: "FW-MSA-01",
    severity: "critical",
    service: "IPsec VPN Médiathèque",
    output: "CRIT - Tunnel « Médiathèque » : phase 2 down, dernier échange il y a 23 min",
    agoMin: 23,
    take: "Alexandre Martin",
  },
  {
    client: "hotel",
    family: "wifi",
    name: "AP-2E",
    severity: "critical",
    service: "PING",
    output: "CRIT - 192.168.116.14: Host unreachable, 100% packet loss",
    agoMin: 41,
    link: { ticket: "Wi-Fi clients très lent au 2e étage", by: "Léa Bernard" },
  },
  {
    client: "clinique",
    family: "servers",
    name: "VET-SRV-01",
    severity: "critical",
    service: "Veeam Backup Nightly",
    output:
      "CRIT - Dernière exécution en échec : 1 VM sur 3 (VET-SRV-01) - repository NAS-VET-01 injoignable",
    agoMin: 7 * 60 + 12,
    link: { ticket: "Sauvegarde de cette nuit en échec", by: "Manon Dubois" },
  },
  {
    client: "boulangerie",
    family: "internet",
    name: "Fibre Bouygues - Laboratoire Joué",
    severity: "warning",
    service: "Packet loss",
    output: "WARN - Packet loss 18%, rta 46.3 ms (warn/crit at 10%/40%)",
    agoMin: 9,
  },
  {
    client: "transports",
    family: "switch",
    name: "SW-GAR-02",
    severity: "warning",
    service: "Interface 24 (Uplink)",
    output: "WARN - In errors: 2.4% (warn at 1.0%), 1 GBit/s, full duplex",
    agoMin: 52,
  },
  {
    client: "clinique",
    family: "servers",
    name: "VET-SRV-01",
    severity: "warning",
    service: "Memory",
    output: "WARN - RAM: 91.2% used - 29.2 GB of 32 GB (warn at 90%)",
    agoMin: 74,
  },
  {
    client: "cabinet",
    family: "stockage",
    name: "NAS-LEF-01",
    severity: "warning",
    service: "SMART Disk 3",
    output: "WARN - Disque 3 : 12 secteurs réalloués (warn at 10)",
    agoMin: 2 * 60 + 40,
  },
  {
    client: "cabinet",
    family: "servers",
    name: "LEF-AD-01",
    severity: "warning",
    service: "Windows Updates",
    output: "WARN - 9 mises à jour en attente dont 2 de sécurité, redémarrage requis",
    agoMin: 3 * 60 + 5,
  },
];

/** Alertes réglées dans la journée : remplissent « 24 dernières heures » (délais médians). */
const RESOLVED = [
  {
    client: "transports",
    family: "wifi",
    name: "AP-GAR-03",
    severity: "critical",
    service: "PING",
    output: "CRIT - 192.168.113.13: Host unreachable, 100% packet loss",
    agoMin: 20 * 60,
    ackMin: 9,
    doneMin: 48,
    by: "Nathan Petit",
    note: "Borne débranchée par le prestataire électricien, rebranchée.",
  },
  {
    client: "hotel",
    family: "firewall",
    name: "FW-BEL-01",
    severity: "critical",
    service: "WAN1 Bouygues",
    output: "CRIT - WAN1 down, bascule sur le lien 4G de secours",
    agoMin: 13 * 60,
    ackMin: 4,
    doneMin: 95,
    by: "Alexandre Martin",
    note: "Incident opérateur clos par Bouygues, WAN1 rétabli.",
  },
  {
    client: "industrie",
    family: "switch",
    name: "SW-ROU-02",
    severity: "warning",
    service: "Interface 12",
    output: "WARN - Out discards: 1.8% (warn at 1.0%)",
    agoMin: 16 * 60,
    ackMin: 22,
    doneMin: 70,
    by: "Léa Bernard",
    note: "Câble du poste qualité remplacé.",
  },
  {
    client: "mairie",
    family: "servers",
    name: "MSA-AD-01",
    severity: "warning",
    service: "CPU load",
    output: "WARN - 15 min load: 6.8 (warn at 6.0)",
    agoMin: 9 * 60,
    ackMin: 12,
    doneMin: 31,
    by: "Manon Dubois",
    note: "Analyse antivirus planifiée déplacée à 22 h.",
  },
  {
    client: "boulangerie",
    family: "stockage",
    name: "NAS-MOR-01",
    severity: "warning",
    service: "Volume 1",
    output: "WARN - 86.2% used (3.45 of 4.00 TB)",
    agoMin: 22 * 60,
    ackMin: 35,
    doneMin: 140,
    by: "Nathan Petit",
    note: "Anciennes sauvegardes purgées, 41 % libres.",
  },
  {
    client: "clinique",
    family: "wifi",
    name: "AP-VET-02",
    severity: "critical",
    service: "PING",
    output: "CRIT - 192.168.112.12: Host unreachable, 100% packet loss",
    agoMin: 5 * 60,
    ackMin: 6,
    doneMin: 26,
    by: "Léa Bernard",
    note: "Borne redémarrée à distance.",
  },
];

// ---------------------------------------------------------------------------
// Cartographie d'impact (Transports Garnier Logistique)
// ---------------------------------------------------------------------------
const IMPACT = {
  client: "transports",
  nodes: [
    { key: "fibre", family: "internet", name: "Fibre Orange - Plateforme Lomme", x: 80, y: 0 },
    { key: "4g", family: "internet", name: "4G de secours - Plateforme Lomme", x: 380, y: 0 },
    {
      key: "m365",
      manual: "application",
      label: "Microsoft 365",
      x: 640,
      y: 150,
      description: "Messagerie, Teams et OneDrive des 45 salariés",
    },
    {
      key: "tms",
      manual: "application",
      label: "TMS (tournées, SaaS)",
      x: 640,
      y: 290,
      description: "Planification des tournées et suivi des livraisons",
    },
    { key: "fw", family: "firewall", name: "FW-GAR-01", x: 230, y: 150 },
    { key: "sw1", family: "switch", name: "SW-GAR-01", x: 80, y: 300 },
    { key: "sw2", family: "switch", name: "SW-GAR-02", x: 400, y: 300 },
    { key: "hv", family: "servers", name: "GAR-HV-01", x: -40, y: 450 },
    { key: "nas", family: "stockage", name: "NAS-GAR-01", x: 200, y: 450 },
    { key: "ap1", family: "wifi", name: "AP-GAR-01", x: 400, y: 450 },
    { key: "ap2", family: "wifi", name: "AP-GAR-02", x: 600, y: 450 },
    { key: "ad", family: "servers", name: "GAR-AD-01", x: -140, y: 600 },
    { key: "files", family: "servers", name: "GAR-FILES-01", x: 90, y: 600 },
    {
      key: "scan",
      manual: "application",
      label: "Scanners Wi-Fi des quais",
      x: 500,
      y: 600,
      description: "Lecture des colis au chargement (14 terminaux)",
    },
    {
      key: "users",
      manual: "directory",
      label: "Comptes Windows",
      x: -140,
      y: 750,
      description: "Active Directory gar.local",
    },
    {
      key: "shares",
      manual: "application",
      label: "Partages Compta & Exploitation",
      x: 90,
      y: 750,
      description: "Dossiers partagés de la comptabilité et de l'exploitation",
    },
    {
      key: "backup",
      manual: "application",
      label: "Sauvegarde Veeam",
      x: 320,
      y: 750,
      description: "Sauvegarde nocturne des VM vers le NAS",
    },
    {
      key: "site",
      manual: "site",
      label: "Plateforme Lomme",
      x: -160,
      y: 0,
      address: "Parc d'activités Nord, 59160 Lomme",
    },
  ],
  edges: [
    ["fibre", "fw"],
    ["4g", "fw", "Secours"],
    ["fw", "m365"],
    ["fw", "tms"],
    ["fw", "sw1"],
    ["fw", "sw2"],
    ["sw1", "hv"],
    ["sw1", "nas"],
    ["sw2", "ap1"],
    ["sw2", "ap2"],
    ["hv", "ad"],
    ["hv", "files"],
    ["ap1", "scan"],
    ["ap2", "scan"],
    ["ad", "users"],
    ["files", "shares"],
    ["nas", "backup"],
    ["hv", "backup"],
  ],
};

// ---------------------------------------------------------------------------
// Agents RMM (Windows) et inventaires
// ---------------------------------------------------------------------------
const RMM_CLIENTS = {
  transports: {
    domain: "gar.local",
    antivirus: "SentinelOne Agent",
    vpn: "FortiClient VPN",
    servers: ["GAR-AD-01", "GAR-FILES-01"],
  },
  industrie: {
    domain: "roux.local",
    antivirus: "Bitdefender Endpoint Security Tools",
    vpn: "FortiClient VPN",
    servers: ["ROU-AD-01", "ROU-APP-01", "ROU-FILES-01"],
  },
  cabinet: {
    domain: "lefevre.local",
    antivirus: "ESET Endpoint Security",
    vpn: "FortiClient VPN",
    servers: ["LEF-AD-01"],
  },
};
const FEATURED_PC = { client: "transports", name: "GAR-COMPTA-01", user: "v.leclerc" };
/** Postes hors ligne depuis plusieurs jours (réaliste : portable rangé, poste éteint). */
const OFFLINE = { "GAR-QUAI-01": 3 * DAY + 5 * HOUR, "ROU-PROD-01": 6 * DAY + 2 * HOUR };
const FIRST_NAMES = [
  "a.dupuis",
  "c.moreau",
  "j.fontaine",
  "s.girard",
  "l.perrin",
  "t.lemoine",
  "e.bonnet",
  "n.faure",
  "p.chevalier",
  "m.roussel",
  "h.blanc",
  "r.guerin",
];

const PC_SOFTWARE = [
  ["Microsoft 365 Apps for business - fr-fr", "16.0.19328.20190", "Microsoft Corporation"],
  ["Microsoft Edge", "143.0.3650.80", "Microsoft Corporation"],
  ["Google Chrome", "143.0.7499.110", "Google LLC"],
  ["Mozilla Firefox (x64 fr)", "146.0", "Mozilla"],
  ["Adobe Acrobat Reader (64-bit)", "25.001.20937", "Adobe"],
  ["7-Zip 25.01 (x64)", "25.01", "Igor Pavlov"],
  ["VLC media player", "3.0.21", "VideoLAN"],
  ["Microsoft Teams", "25332.1210.4135.9201", "Microsoft Corporation"],
  ["Microsoft OneDrive", "25.214.1102.0001", "Microsoft Corporation"],
  [
    "Microsoft Visual C++ 2015-2022 Redistributable (x64)",
    "14.44.35211.0",
    "Microsoft Corporation",
  ],
  ["Microsoft .NET Runtime - 8.0.22 (x64)", "8.0.22", "Microsoft Corporation"],
  ["Zoom Workplace (64-bit)", "6.6.11", "Zoom Communications, Inc."],
  ["Veritas Agent", AGENT_VERSION, "Veritas"],
];
const SERVER_SOFTWARE = [
  ["Microsoft Edge", "143.0.3650.80", "Microsoft Corporation"],
  ["7-Zip 25.01 (x64)", "25.01", "Igor Pavlov"],
  [
    "Microsoft Visual C++ 2015-2022 Redistributable (x64)",
    "14.44.35211.0",
    "Microsoft Corporation",
  ],
  ["Microsoft .NET Runtime - 8.0.22 (x64)", "8.0.22", "Microsoft Corporation"],
  ["Veeam Agent for Microsoft Windows", "6.3.2.1205", "Veeam Software Group GmbH"],
  ["Veritas Agent", AGENT_VERSION, "Veritas"],
];
const OS = {
  "Windows 11 Pro": {
    name: "Microsoft Windows 11 Professionnel",
    version: "10.0.26100",
    build: "26100",
    displayVersion: "24H2",
    ubr: 7462,
    editionId: "Professional",
    license: "Windows(R), Professional edition",
  },
  "Windows 10 Pro": {
    name: "Microsoft Windows 10 Professionnel",
    version: "10.0.19045",
    build: "19045",
    displayVersion: "22H2",
    ubr: 6575,
    editionId: "Professional",
    license: "Windows(R), Professional edition",
  },
  "Windows Server 2022 Standard": {
    name: "Microsoft Windows Server 2022 Standard",
    version: "10.0.20348",
    build: "20348",
    displayVersion: "21H2",
    ubr: 4405,
    editionId: "ServerStandard",
    license: "Windows(R), ServerStandard edition",
  },
  "Windows Server 2019 Standard": {
    name: "Microsoft Windows Server 2019 Standard",
    version: "10.0.17763",
    build: "17763",
    displayVersion: "1809",
    ubr: 7792,
    editionId: "ServerStandard",
    license: "Windows(R), ServerStandard edition",
  },
  "Windows Server 2025 Standard": {
    name: "Microsoft Windows Server 2025 Standard",
    version: "10.0.26100",
    build: "26100",
    displayVersion: "24H2",
    ubr: 7462,
    editionId: "ServerStandard",
    license: "Windows(R), ServerStandard edition",
  },
};

function pendingUpdatesFor(os, index) {
  const cumulative =
    os.build === "19045"
      ? {
          title:
            "2026-12 Mise à jour de sécurité étendue pour Windows 10 Version 22H2 pour les systèmes x64 (KB5073724)",
          kb: "KB5073724",
        }
      : {
          title: `2026-12 Mise à jour cumulative pour Windows ${os.build === "26100" ? "11 Version 24H2" : "Server"} pour les systèmes x64 (KB5073721)`,
          kb: "KB5073721",
        };
  const all = [
    {
      ...cumulative,
      severity: "Critical",
      category: "Security Updates",
      categories: ["Security Updates"],
      rebootLikely: true,
    },
    {
      title: "Mise à jour de sécurité de .NET 8.0.23 pour les clients x64 (KB5073410)",
      kb: "KB5073410",
      severity: "Important",
      category: "Security Updates",
      categories: ["Security Updates"],
      rebootLikely: false,
    },
    {
      title:
        "Mise à jour de la plateforme anti-programme malveillant Microsoft Defender - KB4052623 (version 4.18.25110.5)",
      kb: "KB4052623",
      severity: null,
      category: "Definition Updates",
      categories: ["Definition Updates"],
      rebootLikely: false,
    },
  ];
  // Un poste sur trois est déjà à jour.
  return index % 3 === 0 ? [] : all.slice(0, 1 + (index % 3));
}

function parseRamGb(text, fallback) {
  const n = Number.parseInt(String(text || ""), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function buildInventory({ row, kind, clientCfg, user, index, featured }) {
  const data = row.data || {};
  const isServer = kind === "servers";
  const osKey = OS[data.systeme]
    ? data.systeme
    : isServer
      ? "Windows Server 2022 Standard"
      : "Windows 11 Pro";
  const os = OS[osKey];
  const ramGb = parseRamGb(data.memoire, isServer ? 16 : 16);
  const ramPct = featured ? 47 : between(isServer ? 38 : 34, isServer ? 72 : 68);
  const manufacturer = isServer && data.type === "virtuel" ? "QEMU" : data.marque || "Dell Inc.";
  const model =
    isServer && data.type === "virtuel"
      ? "Standard PC (Q35 + ICH9, 2009)"
      : data.modele || "OptiPlex 7010";
  const serial =
    data.numeroSerie || (isServer ? "" : crypto.randomBytes(4).toString("hex").toUpperCase());
  const mac = data.adresseMac || "52:54:00:3A:1C:7E";
  const ip = data.ip || "";
  const gateway = ip ? ip.replace(/\.\d+$/, ".254") : "";
  const dns = clientCfg.dnsIp || "";
  const cpu =
    data.processeur && !/vCPU/i.test(data.processeur)
      ? data.processeur
      : isServer
        ? "Intel Xeon Silver 4310 @ 2.10GHz"
        : "Intel Core i5-13500";
  const cores = isServer ? Number.parseInt(String(data.processeur || "4"), 10) || 4 : 14;
  const disks = isServer
    ? row.name === "GAR-FILES-01"
      ? [
          {
            drive: "C:",
            device: "C:",
            sizeGB: 99.4,
            freeGB: 41.2,
            fileSystem: "NTFS",
            volumeName: "Système",
          },
          {
            drive: "E:",
            device: "E:",
            sizeGB: 1966.1,
            freeGB: 62.9,
            fileSystem: "NTFS",
            volumeName: "Données",
          },
        ]
      : [
          {
            drive: "C:",
            device: "C:",
            sizeGB: 99.4,
            freeGB: between(28, 55) + 0.4,
            fileSystem: "NTFS",
            volumeName: "Système",
          },
        ]
    : [
        {
          drive: "C:",
          device: "C:",
          sizeGB: 475.8,
          freeGB: featured ? 212.6 : between(120, 320) + 0.3,
          fileSystem: "NTFS",
          volumeName: "",
        },
      ];
  const pending = featured ? pendingUpdatesFor(os, 2).slice(0, 2) : pendingUpdatesFor(os, index);
  const softwareBase = isServer ? SERVER_SOFTWARE : PC_SOFTWARE;
  const software = [
    ...softwareBase,
    [
      clientCfg.antivirus,
      clientCfg.antivirus.startsWith("SentinelOne")
        ? "24.2.3.471"
        : clientCfg.antivirus.startsWith("ESET")
          ? "12.1.2054.0"
          : "7.9.21.469",
      clientCfg.antivirus.split(" ")[0],
    ],
    ...(!isServer ? [[clientCfg.vpn, "7.4.3.1790", "Fortinet Technologies Inc"]] : []),
    ...(featured
      ? [
          ["Sage 100 Comptabilité", "12.10", "Sage"],
          ["Notepad++ (64-bit x64)", "8.8.8", "Notepad++ Team"],
        ]
      : []),
  ].map(([name, version, publisher], i) => ({
    name,
    version,
    publisher,
    installDate: new Date(NOW - (30 + i * 11) * DAY).toISOString().slice(0, 10).replaceAll("-", ""),
    scope: "machine",
  }));
  const services = [
    ["Spooler", "Spouleur d'impression", "Running", "Auto"],
    ["wuauserv", "Windows Update", "Running", "Manual"],
    ["BITS", "Service de transfert intelligent en arrière-plan", "Stopped", "Manual"],
    ["WinDefend", "Service antivirus Microsoft Defender", "Stopped", "Manual"],
    ["mpssvc", "Pare-feu Windows Defender", "Running", "Auto"],
    ["Dnscache", "Client DNS", "Running", "Auto"],
    ["LanmanWorkstation", "Station de travail", "Running", "Auto"],
    ["W32Time", "Temps Windows", "Running", "Manual"],
    ["EventLog", "Journal d'événements Windows", "Running", "Auto"],
    ["VeritasAgent", "Veritas Agent", "Running", "Auto"],
    ...(isServer
      ? [
          [
            "NTDS",
            "Services de domaine Active Directory",
            row.name.includes("-AD-") ? "Running" : "Stopped",
            row.name.includes("-AD-") ? "Auto" : "Disabled",
          ],
        ]
      : []),
    ...(row.name === "ROU-APP-01" ? [["MSSQL$PROD", "SQL Server (PROD)", "Stopped", "Auto"]] : []),
  ].map(([name, displayName, state, startMode]) => ({ name, displayName, state, startMode }));
  return {
    machineId: row.machineId,
    hostname: row.name,
    inventoryMode: "full",
    collectedAt: new Date().toISOString(),
    agentVersion: AGENT_VERSION,
    platform: "windows",
    arch: "x64",
    os: {
      name: os.name,
      version: os.version,
      build: os.build,
      displayVersion: os.displayVersion,
      ubr: os.ubr,
      editionId: os.editionId,
      arch: "64 bits",
      installDate: new Date(NOW - (isServer ? 610 : 400 + index * 9) * DAY).toISOString(),
      lastBoot: new Date(
        NOW - (featured ? 26 * HOUR : (isServer ? 9 : 1 + (index % 4)) * DAY),
      ).toISOString(),
      locale: "040c",
      countryCode: "33",
      registeredUser: "Utilisateur Windows",
    },
    systeme: `${os.name} (${os.displayVersion})`,
    domain: {
      joined: true,
      name: clientCfg.domain,
      workgroup: null,
      pcSystemType: isServer ? 4 : 1,
    },
    domaine: clientCfg.domain,
    ...(user
      ? {
          loggedUser: `${clientCfg.domain.split(".")[0].toUpperCase()}\\${user}`,
          session: { user: `${clientCfg.domain.split(".")[0].toUpperCase()}\\${user}` },
        }
      : {}),
    network: {
      ip,
      mac,
      dns,
      gateway,
      dhcp: !isServer,
      adapters: [
        {
          description: isServer
            ? "Red Hat VirtIO Ethernet Adapter"
            : "Intel(R) Ethernet Connection (17) I219-LM",
          ip,
          mac,
          gateway,
          dhcp: !isServer,
          dns,
        },
      ],
    },
    ip,
    mac,
    chassis: {
      manufacturer,
      model,
      serialNumber: serial,
      chassisTypes: [isServer ? 1 : 3],
      pcSystemType: isServer ? 4 : 1,
    },
    pcSystemType: isServer ? 4 : 1,
    fabricant: manufacturer,
    marque: manufacturer,
    manufacturer,
    modele: model,
    model,
    numeroSerie: serial,
    serial,
    computerType: isServer ? "server" : "desktop",
    type: isServer ? "server" : "desktop",
    hardware: {
      cpu,
      cores,
      logicalProcessors: isServer ? cores : 20,
      maxClockMHz: isServer ? 2100 : 2500,
      currentClockMHz: isServer ? 2100 : 2500,
      ramGB: ramGb,
      ramModules: isServer
        ? []
        : Array.from({ length: 2 }, (_, i) => ({
            capacityGB: ramGb / 2,
            speedMHz: 4800,
            manufacturer: "Samsung",
            partNumber: "M323R1GB4DB0-CWMOL",
            bank: `BANK ${i}`,
            locator: `DIMM${i + 1}`,
            formFactor: 8,
            memoryType: 34,
          })),
      ramSlotCount: isServer ? 0 : 4,
      disks,
      physicalDisks: isServer
        ? []
        : [{ model: "KIOXIA KBG50ZNV512G NVMe", sizeGB: 476.9, interface: "SCSI", status: "OK" }],
      gpus: isServer
        ? []
        : [
            {
              name: "Intel(R) UHD Graphics 770",
              driver: "31.0.101.4502",
              ramMB: 2048,
              resolution: "1920x1080",
            },
          ],
    },
    processeur: cpu,
    memoire: `${ramGb} GB`,
    updates: {
      recentHotfixes: [
        {
          HotFixID: "KB5072033",
          InstalledOn: new Date(NOW - 26 * DAY).toLocaleDateString("en-US"),
          Description: "Security Update",
        },
        {
          HotFixID: "KB5071415",
          InstalledOn: new Date(NOW - 33 * DAY).toLocaleDateString("en-US"),
          Description: "Update",
        },
      ],
      rebootRequired: false,
      pending: pending.length > 0,
      pendingItems: pending,
      driverItems: featured
        ? [
            {
              title: "Intel Corporation - Display - 32.0.101.7026",
              kb: null,
              severity: null,
              category: "Drivers",
              categories: ["Drivers"],
              rebootLikely: true,
            },
          ]
        : [],
      pendingCount: pending.length,
      driverCount: featured ? 1 : 0,
      lastScanAt: new Date().toISOString(),
    },
    license: {
      edition: os.license,
      name: os.license,
      activated: true,
      status: 1,
      partialKey: "T83GX",
    },
    performance: {
      cpuUsagePct: featured ? 6 : between(2, isServer ? 35 : 24),
      ramUsagePct: ramPct,
      ramTotalGB: ramGb,
      ramUsedGB: Math.round((ramGb * ramPct) / 10) / 10,
      ramFreeGB: Math.round((ramGb * (100 - ramPct)) / 10) / 10,
      uptimeSeconds: featured ? 26 * 3600 : (isServer ? 9 : 1 + (index % 4)) * 86400 + 3600,
      processCount: isServer ? between(95, 140) : between(180, 260),
    },
    sensors: [],
    security: {
      // Un antivirus tiers met Microsoft Defender en mode passif.
      defenderRealtime: false,
      firewall: true,
      bitlocker: !isServer,
      bitLocker: isServer
        ? [
            {
              mountPoint: "C:",
              protection: "Off",
              protectionStatus: 0,
              conversionStatus: 0,
              encryption: "-",
            },
          ]
        : [
            {
              mountPoint: "C:",
              protection: "On",
              protectionStatus: 1,
              conversionStatus: 1,
              encryption: "BitLocker",
            },
          ],
    },
    printers: isServer
      ? []
      : [
          {
            name: "Imprimante Compta (Brother MFC-L8900CDW)",
            driver: "Brother MFC-L8900CDW series",
            port: "192.168.13.60",
            shared: false,
            default: true,
          },
          {
            name: "Microsoft Print to PDF",
            driver: "Microsoft Print To PDF",
            port: "PORTPROMPT:",
            shared: false,
            default: false,
          },
        ],
    shares:
      isServer && /FILES/.test(row.name)
        ? [
            { name: "Compta", path: "E:\\Partages\\Compta", description: "Comptabilité" },
            {
              name: "Exploitation",
              path: "E:\\Partages\\Exploitation",
              description: "Exploitation et quais",
            },
          ]
        : [],
    services,
    software,
    softwareCount: software.length,
  };
}

// ---------------------------------------------------------------------------
// Historique d'actions RMM du poste mis en avant (ticket « Écran bleu récurrent »)
// ---------------------------------------------------------------------------
function featuredJobs(scriptsByName) {
  const script = (name) => {
    const s = scriptsByName.get(name);
    if (!s) throw new Error(`Script de la bibliothèque introuvable : ${name}`);
    return {
      scriptId: String(s.id),
      name: s.name,
      shell: s.shell,
      body: s.body,
      timeoutSeconds: s.timeout_seconds,
    };
  };
  return [
    {
      by: "Manon Dubois",
      agoMs: 2 * HOUR + 20 * MIN,
      durationS: 11,
      kind: "script",
      payload: script("Erreurs système des dernières 24 h"),
      status: "succeeded",
      exitCode: 0,
      output: [
        "TimeCreated          Id Source                     Message",
        "-----------          -- ------                     -------",
        "16/12/2026 08:41:12  1001 BugCheck                 Le poste a redémarré après une vérification d'erreur : 0x0000009f (DRIVER_POWER_STATE_FAILURE).",
        "16/12/2026 08:41:09  41 Kernel-Power               Le système a redémarré sans arrêt correct au préalable.",
        "15/12/2026 17:02:44  1001 BugCheck                 Le poste a redémarré après une vérification d'erreur : 0x0000009f (DRIVER_POWER_STATE_FAILURE).",
        "15/12/2026 16:58:31  4101 Display                  Le pilote d'affichage igfxn a cessé de répondre et a été récupéré.",
        "",
        "4 erreur(s) sur les dernières 24 h.",
      ].join("\n"),
    },
    {
      by: "Manon Dubois",
      agoMs: 2 * HOUR,
      durationS: 14 * 60 + 32,
      kind: "script",
      payload: script("Réparer l'image Windows (DISM + SFC)"),
      status: "succeeded",
      exitCode: 0,
      output: [
        "== DISM /Online /Cleanup-Image /RestoreHealth",
        "[==========================100.0%==========================]",
        "L'opération de restauration s'est terminée correctement.",
        "",
        "== sfc /scannow",
        "Vérification 100 % effectuée.",
        "Le programme de protection des ressources Windows a trouvé des fichiers corrompus et les a réparés.",
        "",
        "Terminé : redémarrage conseillé.",
      ].join("\n"),
    },
    {
      by: "Nathan Petit",
      agoMs: 1 * DAY + 3 * HOUR,
      durationS: 22 * 60 + 5,
      kind: "updates.install",
      payload: { scope: "security", reboot: "never" },
      status: "succeeded",
      exitCode: 0,
      output:
        "2 mise(s) à jour installée(s) :\n- 2026-11 Mise à jour cumulative pour Windows 11 Version 24H2 (KB5072033)\n- Mise à jour de sécurité de .NET 8.0.22 (KB5071981)\nRedémarrage requis pour terminer l'installation.",
      result: { installed: 2, failed: 0, rebootRequired: true },
    },
    {
      by: "Nathan Petit",
      agoMs: 1 * DAY + 2 * HOUR + 30 * MIN,
      durationS: 2,
      kind: "power",
      payload: {
        action: "reboot",
        delaySeconds: 300,
        message:
          "Redémarrage dans 5 minutes pour terminer les mises à jour. Enregistrez votre travail.",
      },
      status: "succeeded",
      exitCode: 0,
      output: "Redémarrage planifié dans 300 s.",
    },
    {
      by: "Léa Bernard",
      agoMs: 3 * DAY + 5 * HOUR,
      durationS: 48,
      kind: "software.install",
      payload: { id: "Notepad++.Notepad++", name: "Notepad++", manager: "winget" },
      status: "succeeded",
      exitCode: 0,
      output:
        "Trouvé Notepad++ [Notepad++.Notepad++] Version 8.8.8\nTéléchargement de https://github.com/notepad-plus-plus/notepad-plus-plus/releases/...\nInstallation réussie",
    },
    {
      by: "Alexandre Martin",
      agoMs: 4 * DAY + 1 * HOUR,
      durationS: 9,
      kind: "script",
      payload: script("Microsoft Defender : état et analyse rapide"),
      status: "failed",
      exitCode: 1,
      output:
        "AMRunningMode : Passive Mode\nAntivirusEnabled : False\nMicrosoft Defender est en mode passif : un autre antivirus (SentinelOne) protège ce poste. Analyse rapide non lancée.",
      error: null,
    },
    {
      by: "Léa Bernard",
      agoMs: 6 * DAY + 4 * HOUR,
      durationS: 6,
      kind: "service.control",
      payload: { name: "Spooler", action: "restart" },
      status: "succeeded",
      exitCode: 0,
      output: "Service Spooler : Stopped -> Running",
    },
    {
      by: "Léa Bernard",
      agoMs: 6 * DAY + 4 * HOUR + 3 * MIN,
      durationS: 7,
      kind: "script",
      payload: script("Débloquer l'impression (spouleur)"),
      status: "succeeded",
      exitCode: 0,
      output:
        "Arrêt du spouleur d'impression...\n3 travaux bloqués supprimés de C:\\Windows\\System32\\spool\\PRINTERS\nSpouleur redémarré : Running",
    },
  ];
}

// ---------------------------------------------------------------------------
// Utilitaires base
// ---------------------------------------------------------------------------
async function setSetting(key, value, section) {
  await pool.query(
    `INSERT INTO v_b_settings (key, value, section) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, section = EXCLUDED.section`,
    [key, value, section],
  );
}

async function loadClients() {
  const { rows } = await pool.query(
    `SELECT id, name FROM v_b_clients WHERE client_number LIKE 'DEMO-%'`,
  );
  const byName = new Map(rows.map((r) => [r.name, Number(r.id)]));
  const ids = {};
  for (const [key, name] of Object.entries(CLIENT_NAMES)) {
    if (!byName.has(name)) {
      throw new Error(`Entreprise de démo absente (${name}) : lancez d'abord seed-demo-data.mjs.`);
    }
    ids[key] = byName.get(name);
  }
  return ids;
}

async function findEquipment(clientId, family, name) {
  const { rows } = await pool.query(
    `SELECT id, name, data FROM ${TABLE[family]} WHERE client_id = $1 AND name = $2 LIMIT 1`,
    [clientId, name],
  );
  if (!rows[0]) throw new Error(`Équipement de démo introuvable : ${name}`);
  return rows[0];
}

async function techUsers() {
  const { rows } = await pool.query(
    `SELECT id, username FROM v_b_users WHERE email LIKE '%@demo.veritas.test'`,
  );
  return new Map(rows.map((r) => [r.username, r]));
}

// ---------------------------------------------------------------------------
// Étapes
// ---------------------------------------------------------------------------
async function resetShowcase(clientIds) {
  // seed-demo-data.mjs --reset recrée les entreprises avec de nouveaux id : on retire aussi ce
  // que la vitrine précédente avait créé pour les entreprises disparues.
  const gone = (
    await pool.query(
      `SELECT client_id FROM v_b_supervision_alerts UNION SELECT client_id FROM v_b_rmm_agents
       UNION SELECT client_id FROM v_b_client_impact_nodes
       UNION SELECT client_id FROM v_b_equipment_checkmk_monitoring
       EXCEPT SELECT id FROM v_b_clients`,
    )
  ).rows
    .map((r) => Number(r.client_id))
    .filter((id) => Number.isFinite(id));
  const ids = [...Object.values(clientIds), ...gone];
  const alertIds = (
    await pool.query(`SELECT id FROM v_b_supervision_alerts WHERE client_id = ANY($1)`, [ids])
  ).rows.map((r) => r.id);
  const interventionIds = (
    await pool.query(
      `SELECT DISTINCT intervention_id FROM v_b_supervision_alerts
        WHERE id = ANY($1) AND intervention_id IS NOT NULL`,
      [alertIds],
    )
  ).rows.map((r) => r.intervention_id);
  await pool.query(`DELETE FROM v_b_supervision_alert_events WHERE alert_id = ANY($1)`, [alertIds]);
  await pool.query(`DELETE FROM v_b_supervision_alerts WHERE id = ANY($1)`, [alertIds]);
  await pool.query(
    `DELETE FROM v_b_supervision_intervention_entries WHERE intervention_id = ANY($1)`,
    [interventionIds],
  );
  await pool.query(`DELETE FROM v_b_supervision_followups WHERE intervention_id = ANY($1)`, [
    interventionIds,
  ]);
  await pool.query(`DELETE FROM v_b_supervision_interventions WHERE id = ANY($1)`, [
    interventionIds,
  ]);
  await pool.query(`DELETE FROM v_b_equipment_checkmk_monitoring WHERE client_id = ANY($1)`, [ids]);
  await pool.query(`DELETE FROM v_b_client_impact_edges WHERE client_id = ANY($1)`, [ids]);
  await pool.query(`DELETE FROM v_b_client_impact_nodes WHERE client_id = ANY($1)`, [ids]);
  const agentIds = (
    await pool.query(`SELECT id FROM v_b_rmm_agents WHERE client_id = ANY($1)`, [ids])
  ).rows.map((r) => r.id);
  await pool.query(`DELETE FROM v_b_rmm_jobs WHERE agent_id = ANY($1)`, [agentIds]);
  await pool.query(`DELETE FROM v_b_rmm_metric_daily WHERE agent_id = ANY($1)`, [agentIds]);
  await pool.query(
    `UPDATE v_b_clients_m_ordinateurs SET agent_id = NULL WHERE agent_id = ANY($1)`,
    [agentIds],
  );
  await pool.query(`UPDATE v_b_clients_m_servers SET agent_id = NULL WHERE agent_id = ANY($1)`, [
    agentIds,
  ]);
  await pool.query(`DELETE FROM v_b_rmm_agents WHERE id = ANY($1)`, [agentIds]);
}

async function seedSettings() {
  // Checkmk « activé » sans identifiants : le centre affiche ses alertes ; la synchro auto,
  // toutes les 12 h, ne repassera pas pendant la séance de captures.
  await setSetting("INTEGRATION_CHECKMK_ENABLED", "true", "integrations");
  await setSetting("CHECKMK_SYNC_INTERVAL_MINUTES", "720", "integrations");
  await setSetting("CHECKMK_SYNC_SUSPENDED", "false", "integrations");
  await setSetting("CHECKMK_SURVEILLANCE_SUSPENDED", "false", "integrations");
  // Agents « en ligne » toute la journée sans vrai battement de cœur.
  await setSetting("RMM_OFFLINE_THRESHOLD_MINUTES", "1440", "rmm");
  // Assistant « Premiers pas » déjà fait : on arrive directement dans l'application.
  await setSetting("app_onboarding_completed", "true", "general");
}

async function seedCheckmk(clientIds) {
  const families = [
    "servers",
    "firewall",
    "switch",
    "wifi",
    "stockage",
    "internet",
    "alimentation",
  ];
  let mapped = 0;
  for (const [key, clientId] of Object.entries(clientIds)) {
    for (const family of families) {
      const { rows } = await pool.query(
        `SELECT id, name FROM ${TABLE[family]} WHERE client_id = $1`,
        [clientId],
      );
      for (const row of rows) {
        const host = `${key}-${row.name}`
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
        await pool.query(
          `UPDATE ${TABLE[family]} SET checkmk_host_name = $2, checkmk_site = 'msp' WHERE id = $1`,
          [row.id, host],
        );
        await pool.query(
          `INSERT INTO v_b_equipment_checkmk_monitoring
             (equipment_id, client_id, equipment_family, checkmk_host_name, checkmk_site, last_synced_at)
           VALUES ($1, $2, $3, $4, 'msp', NOW() - INTERVAL '2 minutes')`,
          [row.id, clientId, family, host],
        );
        mapped += 1;
      }
    }
  }
  await pool.query(
    `INSERT INTO v_b_checkmk_sync_runs
       (started_at, finished_at, status, trigger_source, targets_total, synced, skipped, failed,
        alerts_created, alerts_resolved, details)
     VALUES (NOW() - INTERVAL '3 minutes', NOW() - INTERVAL '2 minutes', 'success', 'poller',
             $1, $1, 0, 0, $2, 0, '{}'::jsonb)`,
    [mapped, ALERTS.length],
  );
  return mapped;
}

async function seedAlerts(clientIds, techs) {
  const items = [];
  const byIndex = [];
  for (const def of ALERTS) {
    const clientId = clientIds[def.client];
    const eq = await findEquipment(clientId, def.family, def.name);
    const severityLabel = def.severity === "critical" ? "Critical" : "Warning";
    const raisedAt = ago(def.agoMin * MIN);
    const host = `${def.client}-${def.name}`
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const title = formatMonitorIssueLabel(severityLabel, {
      primaryService: def.service,
      serviceName: def.service,
      failingServices: [def.service],
      hostName: host,
    });
    const serviceKey = def.service
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const queueItemId = `mk:${clientId}:${eq.id}:${serviceKey}`;
    const criterionKey = def.severity === "critical" ? "monitor_critical" : "monitor_warning";
    items.push({
      queueItemId,
      domain: "devices",
      severity: def.severity,
      clientId,
      equipmentId: String(eq.id),
      title,
      label: title,
      subtitle: [eq.name, host].join(" · "),
      raisedAt,
      meta: {
        criterionKey,
        family: def.family,
        hostName: host,
        serviceName: def.service,
        serviceKey,
        fingerprint: `${criterionKey}|${def.severity}|${serviceKey}`,
        checkmkAlertAt: raisedAt,
        pluginOutput: def.output,
        clientName: CLIENT_NAMES[def.client],
        equipmentName: eq.name,
        ip: eq.data?.ip || null,
        source: "monitoring_reconcile",
        channel: "webhook",
      },
    });
    byIndex.push({ def, queueItemId, clientId });
  }
  await ensureSupervisionAlertsSeen(items);

  for (const { def, queueItemId, clientId } of byIndex) {
    if (def.take) {
      const tech = techs.get(def.take);
      await takeSupervisionAlert({
        queueItemId,
        actorUserId: tech?.id || null,
        note: "Je regarde.",
      });
    }
    if (def.link) {
      const tech = techs.get(def.link.by);
      const ticket = (
        await pool.query(
          `SELECT id, ticket_number FROM v_b_tickets WHERE client_id = $1 AND title = $2 LIMIT 1`,
          [clientId, def.link.ticket],
        )
      ).rows[0];
      if (!ticket) throw new Error(`Ticket de démo introuvable : ${def.link.ticket}`);
      await upsertAndActOnSupervisionAlert({
        queueItemId,
        action: "link",
        createIfMissing: false,
        actorUserId: tech?.id || null,
        linkedTicketId: String(ticket.id),
        linkedTicketKind: "support",
        meta: { linkedTicketNumber: String(ticket.ticket_number) },
      });
    }
  }
  return items.length;
}

function checkmkHost(client, name) {
  return `${client}-${name}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

async function seedResolvedAlerts(clientIds, techs) {
  for (const def of RESOLVED) {
    const clientId = clientIds[def.client];
    const eq = await findEquipment(clientId, def.family, def.name);
    const tech = techs.get(def.by);
    const host = checkmkHost(def.client, def.name);
    const serviceKey = def.service
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const queueItemId = `mk:${clientId}:${eq.id}:${serviceKey}`;
    const criterionKey = def.severity === "critical" ? "monitor_critical" : "monitor_warning";
    const createdAt = new Date(NOW - def.agoMin * MIN);
    const title = formatMonitorIssueLabel(def.severity === "critical" ? "Critical" : "Warning", {
      primaryService: def.service,
      serviceName: def.service,
    });
    await ensureSupervisionAlertsSeen([
      {
        queueItemId,
        domain: "devices",
        severity: def.severity,
        clientId,
        equipmentId: String(eq.id),
        title,
        label: title,
        subtitle: [eq.name, host].join(" · "),
        raisedAt: createdAt.toISOString(),
        meta: {
          criterionKey,
          family: def.family,
          hostName: host,
          serviceName: def.service,
          serviceKey,
          fingerprint: `${criterionKey}|${def.severity}|${serviceKey}`,
          checkmkAlertAt: createdAt.toISOString(),
          pluginOutput: def.output,
          clientName: CLIENT_NAMES[def.client],
          equipmentName: eq.name,
          ip: eq.data?.ip || null,
          source: "monitoring_reconcile",
          channel: "webhook",
        },
      },
    ]);
    await upsertAndActOnSupervisionAlert({
      queueItemId,
      action: "ack",
      createIfMissing: false,
      actorUserId: tech?.id || null,
    });
    await upsertAndActOnSupervisionAlert({
      queueItemId,
      action: "resolve",
      closedReason: "resolved",
      note: def.note,
      createIfMissing: false,
      actorUserId: tech?.id || null,
    });
    // Remet la chronologie à l'heure dite : levée, prise en charge, résolution.
    const ackedAt = new Date(createdAt.getTime() + def.ackMin * MIN);
    const closedAt = new Date(createdAt.getTime() + def.doneMin * MIN);
    const { rows } = await pool.query(
      `UPDATE v_b_supervision_alerts
          SET created_at = $2, acked_at = $3, closed_at = $4, last_seen_at = $4, updated_at = $4
        WHERE queue_item_id = $1
        RETURNING id`,
      [queueItemId, createdAt, ackedAt, closedAt],
    );
    await pool.query(
      `UPDATE v_b_supervision_alert_events
          SET created_at = CASE
                WHEN action = 'opened' THEN $2::timestamptz
                WHEN action = 'resolved' THEN $4::timestamptz
                ELSE $3::timestamptz
              END
        WHERE alert_id = $1`,
      [rows[0].id, createdAt, ackedAt, closedAt],
    );
  }
  return RESOLVED.length;
}

/** Alertes « Veritas Inventaire » (batterie, garanties) : créées tout de suite et vieillies. */
async function seedLifecycleAlerts(clientIds) {
  await reconcileEquipmentLifecycleSupervisionAlerts({ force: true });
  const { rows } = await pool.query(
    `SELECT id, meta->>'criterionKey' AS criterion FROM v_b_supervision_alerts
      WHERE queue_item_id LIKE 'life:%' AND status IN ('open', 'acked', 'linked')
        AND client_id = ANY($1)`,
    [Object.values(clientIds)],
  );
  for (const [i, row] of rows.entries()) {
    const ageMs =
      row.criterion === "battery_expired" ? 9 * DAY + 3 * HOUR : (2 + i) * DAY + 4 * HOUR;
    await pool.query(
      `UPDATE v_b_supervision_alerts
          SET created_at = $2,
              meta = jsonb_set(COALESCE(meta, '{}'::jsonb), '{checkmkAlertAt}', to_jsonb($2::timestamptz))
        WHERE id = $1`,
      [row.id, new Date(NOW - ageMs)],
    );
    await pool.query(
      `UPDATE v_b_supervision_alert_events SET created_at = $2 WHERE alert_id = $1 AND action = 'opened'`,
      [row.id, new Date(NOW - ageMs)],
    );
  }
  return rows.length;
}

async function seedImpactMap(clientIds) {
  const clientId = clientIds[IMPACT.client];
  const nodeIds = new Map();
  for (const node of IMPACT.nodes) {
    const id = crypto.randomUUID();
    nodeIds.set(node.key, id);
    if (node.manual) {
      const meta = {};
      if (node.description) meta.description = node.description;
      if (node.address) meta.address = node.address;
      await pool.query(
        `INSERT INTO v_b_client_impact_nodes (id, client_id, kind, ref_id, node_type, label, x, y, meta)
         VALUES ($1, $2, 'manual', NULL, $3, $4, $5, $6, $7::jsonb)`,
        [id, clientId, node.manual, node.label, node.x, node.y, JSON.stringify(meta)],
      );
    } else {
      const eq = await findEquipment(clientId, node.family, node.name);
      await pool.query(
        `INSERT INTO v_b_client_impact_nodes (id, client_id, kind, ref_id, node_type, label, x, y, meta)
         VALUES ($1, $2, 'equipment', $3, $4, $5, $6, $7, '{}'::jsonb)`,
        [id, clientId, String(eq.id), NODE_TYPE[node.family], eq.name, node.x, node.y],
      );
    }
  }
  for (const [source, target, label] of IMPACT.edges) {
    await pool.query(
      `INSERT INTO v_b_client_impact_edges (id, client_id, source_node_id, target_node_id, label)
       VALUES ($1, $2, $3, $4, $5)`,
      [crypto.randomUUID(), clientId, nodeIds.get(source), nodeIds.get(target), label || null],
    );
  }
  return { nodes: IMPACT.nodes.length, edges: IMPACT.edges.length };
}

async function heartbeat(secret, inventory) {
  const res = await fetch(`${API_URL}/api/rmm/heartbeat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify({
      inventory,
      agentVersion: AGENT_VERSION,
      hostname: inventory.hostname,
      platform: "windows",
      arch: "x64",
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Heartbeat ${inventory.hostname} refusé (${res.status}) : ${text.slice(0, 200)}`,
    );
  }
}

async function seedRmm(clientIds, techs) {
  try {
    await fetch(`${API_URL}/api/edition`);
  } catch {
    throw new Error(
      `Backend de démo injoignable sur ${API_URL} : démarrez-le (node scripts/demo-db.mjs run server.js) puis relancez.`,
    );
  }
  const scripts = (await pool.query(`SELECT * FROM v_b_rmm_scripts`)).rows;
  const scriptsByName = new Map(scripts.map((s) => [s.name, s]));
  let count = 0;
  let featuredAgent = null;
  for (const [key, cfg] of Object.entries(RMM_CLIENTS)) {
    const clientId = clientIds[key];
    const ad = await findEquipment(clientId, "servers", cfg.servers[0]);
    cfg.dnsIp = ad.data?.ip || "";
    const pcs = (
      await pool.query(
        `SELECT id, name, data FROM v_b_clients_m_ordinateurs WHERE client_id = $1 ORDER BY name`,
        [clientId],
      )
    ).rows.map((row) => ({ ...row, kind: "ordinateurs" }));
    const servers = [];
    for (const name of cfg.servers)
      servers.push({ ...(await findEquipment(clientId, "servers", name)), kind: "servers" });
    for (const [index, row] of [...servers, ...pcs].entries()) {
      const isServer = row.kind === "servers";
      const featured = key === FEATURED_PC.client && row.name === FEATURED_PC.name;
      const secret = crypto.randomBytes(32).toString("hex");
      const agentId = crypto.randomUUID();
      row.machineId = crypto
        .createHash("sha256")
        .update(`veritas-demo:${clientId}:${row.name}`)
        .digest("hex")
        .slice(0, 32);
      await pool.query(
        `INSERT INTO v_b_rmm_agents
           (id, client_id, machine_id, hostname, secret_hash, status, agent_version, config,
            last_seen_at, ordinateur_id, serveur_id, platform, os_arch, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'active', $6, $7::jsonb, NOW(), $8, $9, 'windows', 'x64',
                 NOW() - INTERVAL '41 days', NOW())`,
        [
          agentId,
          clientId,
          row.machineId,
          row.name,
          hashRmmSecret(secret),
          AGENT_VERSION,
          JSON.stringify({ equipmentFamily: isServer ? "serveurs" : "ordinateurs" }),
          isServer ? null : row.id,
          isServer ? row.id : null,
        ],
      );
      const user = isServer
        ? null
        : featured
          ? FEATURED_PC.user
          : FIRST_NAMES[index % FIRST_NAMES.length];
      await heartbeat(
        secret,
        buildInventory({ row, kind: row.kind, clientCfg: cfg, user, index, featured }),
      );
      if (OFFLINE[row.name]) {
        await pool.query(`UPDATE v_b_rmm_agents SET last_seen_at = $2 WHERE id = $1`, [
          agentId,
          ago(OFFLINE[row.name]),
        ]);
      }
      if (featured) featuredAgent = { id: agentId, clientId };
      count += 1;
    }
  }

  let jobs = 0;
  if (featuredAgent) {
    for (const job of featuredJobs(scriptsByName)) {
      const validated = validateJobRequest(job.kind, job.payload, "windows");
      if (validated.error)
        throw new Error(`Action RMM invalide (${job.kind}) : ${validated.error}`);
      const tech = techs.get(job.by);
      const finishedAt = NOW - job.agoMs;
      const startedAt = finishedAt - job.durationS * 1000;
      await pool.query(
        `INSERT INTO v_b_rmm_jobs
           (agent_id, client_id, kind, label, payload, status, timeout_seconds, created_by, created_by_name,
            created_at, expires_at, sent_at, started_at, finished_at, exit_code, output, error, result)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18::jsonb)`,
        [
          featuredAgent.id,
          featuredAgent.clientId,
          validated.kind,
          validated.label,
          JSON.stringify(validated.payload),
          job.status,
          validated.timeoutSeconds,
          tech ? String(tech.id) : null,
          job.by,
          new Date(startedAt - 4000).toISOString(),
          new Date(startedAt + DAY).toISOString(),
          new Date(startedAt - 2000).toISOString(),
          new Date(startedAt).toISOString(),
          new Date(finishedAt).toISOString(),
          job.exitCode,
          job.output,
          job.error || null,
          job.result ? JSON.stringify(job.result) : null,
        ],
      );
      jobs += 1;
    }
  }
  return { agents: count, jobs };
}

function nextSaturday() {
  const d = new Date(NOW);
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7));
  return d;
}

async function seedPortal(clientIds) {
  const clientId = clientIds.transports;
  const contact = (
    await pool.query(
      `SELECT id, prenom, nom, email FROM v_b_contacts WHERE client_id = $1 AND poste = 'CONTACT PRINCIPAL' LIMIT 1`,
      [clientId],
    )
  ).rows[0];
  if (!contact) throw new Error("Contact principal de Transports Garnier introuvable.");
  const email = String(contact.email).toLowerCase();
  const password = `Vp${crypto.randomBytes(18).toString("base64url")}7!`;
  const hash = await bcrypt.hash(password, 10);
  const username = `${contact.prenom} ${contact.nom}`;
  const existing = await pool.query(`SELECT id FROM v_b_users WHERE LOWER(email) = $1`, [email]);
  if (existing.rows[0]) {
    await pool.query(
      `UPDATE v_b_users SET password_hash = $1, role = 'client', is_active = true, client_id = $2,
              contact_id = $3, portal_role = 'supervisor', username = $4, mfa_enabled = false,
              mfa_secret = NULL, password_pending = false
        WHERE id = $5`,
      [hash, clientId, contact.id, username, existing.rows[0].id],
    );
  } else {
    await pool.query(
      `INSERT INTO v_b_users (id, email, username, password_hash, role, client_id, contact_id,
                              is_active, password_pending, portal_role)
       VALUES ($1, $2, $3, $4, 'client', $5, $6, true, false, 'supervisor')`,
      [crypto.randomUUID(), email, username, hash, clientId, contact.id],
    );
  }
  // Visite guidée « Bienvenue » déjà vue : elle ne recouvre pas les captures d'écran.
  await pool.query(
    `INSERT INTO v_b_users_settings (user_id, setting_key, setting_value)
     SELECT id, 'welcome_guide_seen',
            jsonb_build_object('seenAt', NOW(), 'scope', CASE WHEN role = 'client' THEN 'portal' ELSE 'agent' END)
       FROM v_b_users
      WHERE LOWER(email) = ANY($1::text[])
     ON CONFLICT (user_id, setting_key) DO NOTHING`,
    [[email, DEMO_ADMIN_EMAIL]],
  );
  const saturday = nextSaturday();
  const until = new Date(saturday.getTime() + DAY);
  const dayLabel = saturday.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  const branding = normalizePortalBrandingInput({
    accentColor: "#0f766e",
    welcomeTitle: "Bienvenue sur votre espace support",
    welcomeMessage:
      "Suivez vos demandes, l'état de votre parc et nos interventions en temps réel. Une urgence ? Appelez le 01 99 00 12 34.",
    announcement: {
      level: "info",
      text: `Maintenance du pare-feu ${dayLabel} de 7 h à 8 h : coupure Internet de 10 minutes au plus sur la plateforme de Lomme.`,
      until: until.toISOString().slice(0, 10),
    },
  });
  await pool.query(
    `UPDATE v_b_clients
        SET portal_accent_color = $2, portal_welcome_title = $3, portal_welcome_message = $4,
            portal_announcement_text = $5, portal_announcement_level = $6,
            portal_announcement_until = $7, portal_branding_updated_at = NOW()
      WHERE id = $1`,
    [
      clientId,
      branding.portal_accent_color,
      branding.portal_welcome_title,
      branding.portal_welcome_message,
      branding.portal_announcement_text,
      branding.portal_announcement_level,
      branding.portal_announcement_until,
    ],
  );
  fs.mkdirSync(path.dirname(AUTH_FILE), { recursive: true });
  fs.writeFileSync(AUTH_FILE, `${JSON.stringify({ email, password, clientId }, null, 2)}\n`);
  return email;
}

async function main() {
  if (!process.env.VERITAS_DEMO_DB) {
    throw new Error(
      "À lancer via la base de démo : node scripts/demo-db.mjs run scripts/seed-demo-showcase.mjs",
    );
  }
  await initDBConnection();
  const clientIds = await loadClients();
  const techs = await techUsers();
  await resetShowcase(clientIds);
  await seedSettings();
  const mapped = await seedCheckmk(clientIds);
  const alerts = await seedAlerts(clientIds, techs);
  const resolved = await seedResolvedAlerts(clientIds, techs);
  const impact = await seedImpactMap(clientIds);
  const rmm = await seedRmm(clientIds, techs);
  const portalEmail = await seedPortal(clientIds);
  const lifecycle = await seedLifecycleAlerts(clientIds);
  console.log(
    `Vitrine prête : ${mapped} équipements supervisés, ${alerts} alertes ouvertes, ${resolved} réglées dans la journée, ${lifecycle} alertes d'inventaire, cartographie ${impact.nodes} éléments / ${impact.edges} liens, ${rmm.agents} agents RMM, ${rmm.jobs} actions RMM.`,
  );
  console.log(`Portail client : ${portalEmail} (identifiants dans ${AUTH_FILE})`);
}

main()
  .catch((err) => {
    console.error(err?.stack || err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => closeDBConnections());

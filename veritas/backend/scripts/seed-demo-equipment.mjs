/**
 * Matériel et services fictifs pour scripts/seed-demo-data.mjs.
 * Les clés de `data` suivent celles qu'écrit le front (api/equipment.js, buildEquipmentDataPayload).
 */
import crypto from "node:crypto";

const DAY = 24 * 3600 * 1000;
const iso = (d) => d.toISOString().slice(0, 10);

// Profil de parc par entreprise : [serveurs, postes, bornes wifi, switchs]
const SIZE = {
  boulangerie: { servers: 0, pcs: 6, aps: 2, switches: 2, prefix: "MOR" },
  cabinet: { servers: 2, pcs: 9, aps: 2, switches: 1, prefix: "LEF" },
  clinique: { servers: 1, pcs: 7, aps: 2, switches: 2, prefix: "VET" },
  transports: { servers: 3, pcs: 12, aps: 4, switches: 3, prefix: "GAR" },
  archi: { servers: 0, pcs: 4, aps: 1, switches: 1, prefix: "NUA" },
  mairie: { servers: 2, pcs: 10, aps: 3, switches: 2, prefix: "MSA" },
  hotel: { servers: 1, pcs: 5, aps: 6, switches: 2, prefix: "BEL" },
  industrie: { servers: 4, pcs: 11, aps: 3, switches: 3, prefix: "ROU" },
};

const FIREWALLS = {
  boulangerie: ["Fortinet", "FortiGate 40F", "7.2.8"],
  cabinet: ["Fortinet", "FortiGate 60F", "7.4.4"],
  clinique: ["Stormshield", "SN210", "4.8.2"],
  transports: ["Fortinet", "FortiGate 100F", "7.4.4"],
  archi: ["Ubiquiti", "UniFi Dream Machine Pro", "4.0.6"],
  mairie: ["Stormshield", "SN310", "4.8.2"],
  hotel: ["Sophos", "XGS 116", "20.0.1"],
  industrie: ["Fortinet", "FortiGate 200F", "7.2.9"],
};

const ANTIVIRUS = {
  boulangerie: ["Bitdefender GravityZone", 8],
  cabinet: ["ESET PROTECT", 14],
  clinique: ["Bitdefender GravityZone", 10],
  transports: ["SentinelOne Singularity", 45],
  archi: ["ESET PROTECT", 5],
  mairie: ["Bitdefender GravityZone", 25],
  hotel: ["Sophos Intercept X", 10],
  industrie: ["Bitdefender GravityZone", 40],
};

const ANTISPAM = {
  boulangerie: "Vade Secure",
  cabinet: "Mailinblack",
  clinique: "Vade Secure",
  transports: "Mailinblack",
  archi: null,
  mairie: "Altospam",
  hotel: "Vade Secure",
  industrie: "Mailinblack",
};

const ISP = {
  boulangerie: ["Bouygues Telecom Entreprises", "Fibre", "1 Gb/s"],
  cabinet: ["Orange Business", "Fibre", "1 Gb/s"],
  clinique: ["SFR Business", "Fibre", "500 Mb/s"],
  transports: ["Orange Business", "Fibre", "1 Gb/s"],
  archi: ["Bouygues Telecom Entreprises", "Fibre", "1 Gb/s"],
  mairie: ["Orange Business", "Fibre", "500 Mb/s"],
  hotel: ["Bouygues Telecom Entreprises", "Fibre", "2 Gb/s"],
  industrie: ["Orange Business", "SDSL", "20 Mb/s"],
};

const SERVER_TEMPLATES = [
  {
    suffix: "HV-01",
    type: "physique",
    marque: "Dell",
    modele: "PowerEdge R650",
    processeur: "2 × Xeon Silver 4314",
    memoire: "256 Go",
    stockage: "6 × 1,92 To SSD RAID 10",
    systeme: "Proxmox VE 8.2",
    role: ["Hyperviseur"],
  },
  {
    suffix: "AD-01",
    type: "virtuel",
    hypervisor: "Proxmox VE",
    systeme: "Windows Server 2022 Standard",
    memoire: "8 Go",
    processeur: "4 vCPU",
    role: ["Contrôleur de domaine", "DNS", "DHCP"],
  },
  {
    suffix: "FILES-01",
    type: "virtuel",
    hypervisor: "Proxmox VE",
    systeme: "Windows Server 2022 Standard",
    memoire: "16 Go",
    processeur: "4 vCPU",
    role: ["Partage de fichiers"],
  },
  {
    suffix: "APP-01",
    type: "virtuel",
    hypervisor: "Proxmox VE",
    systeme: "Windows Server 2019 Standard",
    memoire: "32 Go",
    processeur: "8 vCPU",
    role: ["SQL Server", "Application"],
  },
];
const SINGLE_SERVER = {
  suffix: "SRV-01",
  type: "physique",
  marque: "HPE",
  modele: "ProLiant ML110 Gen11",
  processeur: "Xeon Bronze 3408U",
  memoire: "32 Go",
  stockage: "2 × 960 Go SSD RAID 1",
  systeme: "Windows Server 2022 Standard",
  role: ["Contrôleur de domaine", "Partage de fichiers", "Application"],
};

const PC_MODELS = [
  ["Dell", "Latitude 5440", "laptop", "Intel Core i5-1345U", "16 Go"],
  ["Dell", "OptiPlex 7010", "desktop", "Intel Core i5-13500", "16 Go"],
  ["Lenovo", "ThinkPad T14 Gen 4", "laptop", "Intel Core i7-1365U", "32 Go"],
  ["HP", "EliteDesk 800 G9 Mini", "mini-pc", "Intel Core i5-12500T", "16 Go"],
  ["HP", "ProBook 450 G10", "laptop", "Intel Core i5-1335U", "16 Go"],
  ["Apple", 'iMac 24" M3', "all-in-one", "Apple M3", "16 Go"],
];
const PC_ROLES = [
  "DIR",
  "COMPTA",
  "ACCUEIL",
  "COMMERCIAL",
  "ADMIN",
  "PROD",
  "RH",
  "QUAI",
  "BE",
  "TECH",
  "ASSIST",
  "RECEP",
];

const serial = (rand, len = 8) =>
  Array.from(
    { length: len },
    () => "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789"[Math.floor(rand() * 34)],
  ).join("");
const mac = (rand) =>
  Array.from({ length: 6 }, () =>
    Math.floor(rand() * 256)
      .toString(16)
      .padStart(2, "0")
      .toUpperCase(),
  ).join(":");

export function DEMO_EQUIPMENT(c, { now, rand }) {
  const size = SIZE[c.key];
  const sites = c.sites.map((s) => s.name);
  const site0 = sites[0];
  const at = (siteName) => ({ site: siteName, location: siteName, emplacement: siteName });
  const date = (days) => iso(new Date(now.getTime() + days * DAY));
  const items = [];
  const add = (family, name, data, extra) =>
    items.push({ family, name, data: { nom: name, ...data }, extra });
  const lan = 10 + Object.keys(SIZE).indexOf(c.key);

  // --- Internet -------------------------------------------------------------
  const [isp, techno, debit] = ISP[c.key];
  sites.forEach((s, i) => {
    add("internet", `${techno} ${isp.split(" ")[0]} - ${s}`, {
      // Plage réservée à la documentation (RFC 5737) : jamais l'adresse d'un vrai client.
      ip: `203.0.113.${(lan - 10) * 10 + 10 + i}`,
      type: techno,
      internetType: techno,
      fournisseur: isp,
      debit,
      categorie: "Primary",
      ipNonFixe: false,
      numeroLigne: `0${Math.floor(100000000 + rand() * 899999999)}`,
      referenceContrat: `${size.prefix}-${2023 + i}-${String(Math.floor(rand() * 9000) + 1000)}`,
      supportTelephone: isp.startsWith("Orange") ? "3901" : "0 800 94 00 00",
      dateMiseEnService: date(-400 - i * 90),
      ...at(s),
    });
  });
  if (["transports", "boulangerie", "industrie", "hotel"].includes(c.key)) {
    add("internet", `4G de secours - ${site0}`, {
      type: "4G",
      internetType: "4G",
      fournisseur: "Bouygues Telecom Entreprises",
      debit: "150 Mb/s",
      categorie: "Backup",
      ipNonFixe: true,
      ip: "",
      ...at(site0),
    });
  }

  // --- Pare-feu ---------------------------------------------------------------
  const [fwBrand, fwModel, fwVer] = FIREWALLS[c.key];
  const fwExp = date(c.key === "industrie" ? 25 : 120 + Math.floor(rand() * 400));
  add("firewall", `FW-${size.prefix}-01`, {
    ip: `192.168.${lan}.254`,
    type: "materiel",
    firewallType: "materiel",
    marque: fwBrand,
    modele: fwModel,
    numeroSerie: `${fwBrand.slice(0, 3).toUpperCase()}${serial(rand, 10)}`,
    version: fwVer,
    firmware: fwVer,
    licences: [
      { nom: "Maintenance license", type: "Maintenance", expiration: fwExp },
      { nom: "UTM Bundle", type: "UTP", expiration: fwExp },
    ],
    modeHA: false,
    expirationGarantie: fwExp,
    purchaseDate: date(-700),
    ...at(site0),
  });

  // --- Switchs ----------------------------------------------------------------
  for (let i = 0; i < size.switches; i++) {
    const s = sites[i % sites.length];
    const brand =
      i === 0 && size.switches > 2
        ? ["HPE", "Aruba 2930F 48G PoE+"]
        : c.key === "archi" || c.key === "hotel"
          ? ["Ubiquiti", "USW-Pro-24-PoE"]
          : ["Netgear", "GS728TP"];
    add("switch", `SW-${size.prefix}-${String(i + 1).padStart(2, "0")}`, {
      ip: `192.168.${lan}.${2 + i}`,
      vlan: "1",
      marque: brand[0],
      modele: brand[1],
      numeroSerie: serial(rand, 12),
      version: brand[0] === "HPE" ? "16.11.0012" : "7.0.1",
      firmware: brand[0] === "HPE" ? "16.11.0012" : "7.0.1",
      adresseMac: mac(rand),
      manageable: true,
      adminUrl: `https://192.168.${lan}.${2 + i}`,
      poeSupport: true,
      empilage: false,
      ...at(s),
    });
  }

  // --- Wi-Fi ------------------------------------------------------------------
  const ssids = [
    { id: "ssid-1", nom: `${size.prefix}-CORP` },
    { id: "ssid-2", nom: c.key === "hotel" ? "Belvedere-Clients" : `${size.prefix}-INVITES` },
  ];
  for (let i = 0; i < size.aps; i++) {
    const s = sites[i % sites.length];
    const name =
      c.key === "hotel"
        ? ["AP-RDC-ACCUEIL", "AP-RDC-RESTO", "AP-1E", "AP-2E", "AP-3E", "AP-SPA"][i]
        : `AP-${size.prefix}-${String(i + 1).padStart(2, "0")}`;
    add("wifi", name, {
      ip: `192.168.${lan + 100}.${11 + i}`,
      vlan: "20",
      marque: "Ubiquiti",
      modele: i % 2 ? "U6 Lite" : "U6 Pro",
      numeroSerie: serial(rand, 12),
      version: "6.6.77",
      firmware: "6.6.77",
      adresseMac: mac(rand),
      alimentationPoE: true,
      ssids,
      ...at(s),
    });
  }

  // --- Onduleur ---------------------------------------------------------------
  add("alimentation", `UPS-${size.prefix}-BAIE`, {
    ip: `192.168.${lan}.50`,
    type: "Onduleur",
    alimentationType: "Onduleur",
    marque: c.key === "mairie" ? "Eaton" : "APC",
    modele: c.key === "mairie" ? "5PX 1500i" : "Smart-UPS 1500",
    numeroSerie: serial(rand, 10),
    capaciteVA: "1500",
    capaciteW: "1000",
    // Date de remplacement prévue : seule la mairie est en retard (une alerte, pas huit).
    dateBatterie: date(c.key === "mairie" ? -1300 : 380 + 45 * Object.keys(SIZE).indexOf(c.key)),
    manageable: true,
    adminUrl: `https://192.168.${lan}.50`,
    ...at(site0),
  });

  // --- Téléphonie -------------------------------------------------------------
  if (["cabinet", "transports", "hotel", "mairie"].includes(c.key)) {
    add("toip", `IPBX-${size.prefix}`, {
      ip: `192.168.${lan + 50}.5`,
      vlan: "30",
      type: "IP-PBX",
      toipType: "IP-PBX",
      marque: "Yeastar",
      modele: "P-Series P550",
      numeroSerie: serial(rand, 12),
      version: "37.14.0.25",
      firmware: "37.14.0.25",
      nombreExtensions: String(size.pcs + 6),
      domaineSip: `sip.${c.domain}`,
      manageable: true,
      adminUrl: `https://192.168.${lan + 50}.5:8088`,
      ...at(site0),
    });
  }

  // --- Serveurs ---------------------------------------------------------------
  const serverNames = [];
  const tpls = size.servers === 1 ? [SINGLE_SERVER] : SERVER_TEMPLATES.slice(0, size.servers);
  for (const [i, t] of tpls.entries()) {
    const name = `${size.prefix}-${t.suffix}`;
    serverNames.push(name);
    const { suffix: _s, ...tpl } = t;
    add("servers", name, {
      ...tpl,
      ip: `192.168.${lan}.${10 + i}`,
      vlan: "10",
      hostServerName: t.type === "virtuel" ? `${size.prefix}-HV-01` : "",
      numeroSerie: t.type === "physique" ? serial(rand, 10) : "",
      expirationGarantie: t.type === "physique" ? date(200 + Math.floor(rand() * 600)) : "",
      purchaseDate: t.type === "physique" ? date(-600) : "",
      remoteAccessSolution: "rdp",
      modeHA: false,
      ...at(site0),
    });
  }

  // --- Stockage ---------------------------------------------------------------
  const nasName = `NAS-${size.prefix}-01`;
  add("stockage", nasName, {
    ip: `192.168.${lan}.20`,
    vlan: "10",
    type: "NAS",
    marque: size.servers ? "QNAP" : "SYNOLOGY",
    modele: size.servers ? "TS-873A" : "DS923+",
    numeroSerie: serial(rand, 12),
    raid: "RAID 5",
    capacite: size.servers ? "32" : "16",
    nbDisquesActuels: "4",
    nbDisquesMax: size.servers ? "8" : "4",
    disques: Array.from({ length: 4 }, () => ({ capacite: size.servers ? "8" : "4" })),
    role: size.servers ? ["Sauvegarde"] : ["Fichiers partagés", "Sauvegarde"],
    modeHA: false,
    luns: [],
    expirationGarantie: date(300),
    ...at(site0),
  });

  // --- Postes -----------------------------------------------------------------
  for (let i = 0; i < size.pcs; i++) {
    const [marque, modele, type, cpu, ram] =
      c.key === "archi" && i < 2 ? PC_MODELS[5] : PC_MODELS[i % 5];
    const role = PC_ROLES[i % PC_ROLES.length];
    const name = `${size.prefix}-${role}-${String(Math.floor(i / PC_ROLES.length) + 1).padStart(2, "0")}`;
    add(
      "ordinateurs",
      name,
      {
        ip: `192.168.${lan + 100}.${100 + i}`,
        vlan: "40",
        type,
        netbios: name,
        marque,
        modele,
        numeroSerie: serial(rand, 7),
        systeme:
          marque === "Apple"
            ? "macOS 15 Sequoia"
            : i % 6 === 5
              ? "Windows 10 Pro"
              : "Windows 11 Pro",
        domaine: size.servers ? `${size.prefix.toLowerCase()}.local` : "",
        adresseMac: mac(rand),
        processeur: cpu,
        memoire: ram,
        source: "manual",
        expirationGarantie: date(-200 + Math.floor(rand() * 1100)),
        purchaseDate: date(-900 + Math.floor(rand() * 600)),
        ...at(sites[i % sites.length]),
      },
      undefined,
    );
    items[items.length - 1].item_key = name;
  }

  // --- Antivirus --------------------------------------------------------------
  const [av, avLic] = ANTIVIRUS[c.key];
  const avUsed = Math.min(avLic, size.pcs + size.servers);
  items.push({
    family: "antivirus",
    name: `${av} #1`,
    item_key: `solution-${av.split(" ")[0].toLowerCase()}-${crypto.randomUUID()}`,
    data: {
      providerId: "manual",
      mappingMode: "manual",
      isManual: true,
      solution: av,
      nom: av,
      name: av,
      licencesTotales: String(avLic),
      licencesUtilisees: String(avUsed),
      paymentPlan: "Annuel",
      expiration: date(c.key === "clinique" ? 18 : 60 + Math.floor(rand() * 300)),
    },
  });

  // --- Antispam ---------------------------------------------------------------
  const as = ANTISPAM[c.key];
  if (as) {
    items.push({
      family: "antispam",
      name: `${as} #1`,
      item_key: `solution-${as.split(" ")[0].toLowerCase()}-${crypto.randomUUID()}`,
      data: {
        providerId: "manual",
        mappingMode: "manual",
        isManual: true,
        solution: as,
        logiciel: as,
        nom: as,
        name: as,
        utilisateursProteges: String(size.pcs + 3),
        domainesSurveilles: c.key === "transports" ? "2" : "1",
        expiration: date(30 + Math.floor(rand() * 330)),
      },
    });
  }

  // --- Noms de domaine --------------------------------------------------------
  const domains = [c.domain];
  if (c.key === "transports") domains.push("garnier-transports.fr");
  if (c.key === "hotel") domains.push("belvedere-annecy.com");
  if (c.key === "mairie") domains.push("mediatheque-saint-aubin.fr");
  domains.forEach((d, i) => {
    const exp = date(i === 1 && c.key === "hotel" ? 9 : 40 + Math.floor(rand() * 500));
    const registrar = i % 2 ? "Gandi" : "OVH";
    items.push({
      family: "ndd",
      name: d,
      item_key: d,
      data: {
        nom: d,
        name: d,
        domaine: d,
        domain: d,
        registrar,
        providerId: "manual",
        isManual: true,
        expiration: exp,
        expirationDate: exp,
        autoRenew: !(i === 1 && c.key === "hotel"),
        auto_renewal: !(i === 1 && c.key === "hotel"),
        renewalMode: i === 1 && c.key === "hotel" ? "manual" : "automatic",
        hasDnsZone: true,
        nameServers:
          registrar === "OVH"
            ? ["dns110.ovh.net", "ns110.ovh.net"]
            : ["ns-1.gandi.net", "ns-2.gandi.net"],
      },
    });
  });

  // --- Certificats SSL --------------------------------------------------------
  const sslHosts = [`www.${c.domain}`];
  if (["cabinet", "transports", "industrie", "mairie"].includes(c.key))
    sslHosts.push(`vpn.${c.domain}`);
  sslHosts.forEach((h, i) => {
    const days = c.key === "mairie" && i === 1 ? 6 : 20 + Math.floor(rand() * 70);
    const exp = new Date(now.getTime() + days * DAY);
    items.push({
      family: "ssl",
      name: h,
      item_key: h,
      data: {
        hostname: h,
        port: 443,
        checkIntervalHours: 24 * 365,
        lastChecked: now.toISOString(),
        subject: `CN=${h}`,
        subjectCN: h,
        issuer: "CN=R11, O=Let's Encrypt, C=US",
        issuerCN: "R11",
        issuerO: "Let's Encrypt",
        validFrom: new Date(exp.getTime() - 90 * DAY).toISOString(),
        expiration: exp.toISOString(),
        daysRemaining: days,
        serialNumber: serial(rand, 32),
        subjectAltNames: `DNS:${h}`,
        protocol: "TLSv1.3",
        authorized: true,
        valid: true,
        error: null,
      },
    });
  });

  // --- Licences ---------------------------------------------------------------
  const lic = [
    [
      "Microsoft 365 Business Standard",
      "Microsoft",
      `${size.pcs + 2} utilisateurs`,
      30 + Math.floor(rand() * 300),
    ],
  ];
  if (c.key === "archi")
    lic.push(
      ["Autodesk AutoCAD LT", "Autodesk", "2 postes", 180],
      ["Adobe Creative Cloud Équipes", "Adobe", "3 postes", 45],
    );
  if (c.key === "industrie")
    lic.push(
      ["SolidWorks Professional", "Dassault Systèmes", "3 postes flottants", 95],
      ["Windows Server CAL", "Microsoft", "50 CAL utilisateurs", 1200],
    );
  if (c.key === "clinique")
    lic.push(["Logiciel vétérinaire VetoPro", "VetoPro", "Abonnement annuel", 14]);
  if (c.key === "cabinet")
    lic.push(["Logiciel de gestion de dossiers JurisDesk", "JurisDesk", "6 utilisateurs", 210]);
  for (const [nom, fournisseur, notes, d] of lic) {
    items.push({
      family: "licences",
      name: nom,
      item_key: nom,
      data: { nom, expiration: date(d), fournisseur, notes },
    });
  }

  // --- Sauvegardes (instance + jobs) ------------------------------------------
  const instanceId = crypto.randomUUID();
  const software = size.servers ? "Veeam" : "Active Backup for Business";
  items.push({
    family: "save",
    name: `${software} Instance`,
    item_key: "instance",
    data: {
      type: "instance",
      instanceId,
      logiciel: software,
      server: size.servers ? serverNames[0] : nasName,
      expiration: date(150 + Math.floor(rand() * 300)),
      version: size.servers ? "12.2" : "2.7",
    },
  });
  const jobs = size.servers
    ? [
        [
          "Sauvegarde VMs",
          "Incrémentale",
          "Quotidienne",
          "22:00",
          "30 jours",
          serverNames.slice(1).length ? serverNames.slice(1) : serverNames,
        ],
        ["Copie hors site", "Complète", "Hebdomadaire", "02:00", "90 jours", serverNames],
      ]
    : [["Sauvegarde postes", "Incrémentale", "Quotidienne", "12:30", "30 jours", []]];
  jobs.forEach(([nom, typeBackup, regularite, horaire, retention, serveurLie], i) => {
    // Clinique : dernier job en échec (> 48 h) pour donner une alerte réaliste ; mairie : retard (24-48 h).
    const ageH =
      c.key === "clinique" && i === 0
        ? 60
        : c.key === "mairie" && i === 0
          ? 30
          : 6 + Math.floor(rand() * 10);
    const last = new Date(now.getTime() - ageH * 3600 * 1000);
    items.push({
      family: "save",
      name: `${software} - ${nom}`,
      item_key: `job-${instanceId}`,
      data: {
        type: "job",
        instanceId,
        nom,
        typeBackup,
        regularite,
        horaire,
        retention,
        serveurLie,
        stockageLie: nasName,
        destination: i === 1 ? "SecuData Cloud" : nasName,
        actif: true,
      },
      extra: {
        checkmk_host_name: size.servers ? serverNames[0] : nasName,
        checkmk_service_name: `Backup ${nom}`,
        last_backup_start: new Date(last.getTime() - 42 * 60000),
        last_backup_date: last,
        last_backup_duration: "00:42:10",
      },
    });
  });

  return items;
}

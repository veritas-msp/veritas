// Textes du rapport de parc (Rapports › Rapport de parc).

const FR = {
  title: "Rapport de parc",
  description:
    "Choisissez une entreprise, cochez les matériels : Veritas génère l'inventaire en PDF.",
  steps: { select: "Matériels", validation: "Validation" },
  select: {
    search: "Filtrer : nom, modèle, n° de série, IP…",
    selectAll: "Tout cocher",
    selectNone: "Tout décocher",
    selectedCount: "{count} sur {total} sélectionné(s)",
    groupAll: "Tout cocher",
    loading: "Chargement du parc…",
    loadError: "Impossible de charger le parc de cette entreprise.",
    empty: "Aucun matériel n'est enregistré pour cette entreprise.",
    noMatch: "Aucun matériel ne correspond au filtre.",
    noneSelected: "Cochez au moins un matériel.",
    generate: "Générer le rapport",
  },
  categories: {
    Servers: "Serveurs",
    Ordinateurs: "Postes de travail",
    NAS: "Stockage / NAS",
    Firewalls: "Pare-feu",
    Routeur: "Routeurs",
    Switch: "Switchs",
    BorneWifi: "Bornes Wi-Fi",
    Alimentation: "Onduleurs / alimentation",
    TOIP: "Téléphonie IP",
    Internet: "Accès Internet",
    other: "Autres",
  },
  columns: {
    name: "Nom",
    model: "Modèle",
    serial: "N° de série",
    ip: "IP",
    os: "Système",
    specs: "Caractéristiques",
    location: "Site",
    warranty: "Garantie",
  },
  preview: {
    summary: "Synthèse",
    total: "{count} matériel(s)",
    generatedOn: "Inventaire au {date}",
  },
};

const EN = {
  title: "Fleet report",
  description: "Pick a company, tick the devices: Veritas builds the inventory as a PDF.",
  steps: { select: "Devices", validation: "Validation" },
  select: {
    search: "Filter: name, model, serial number, IP…",
    selectAll: "Select all",
    selectNone: "Clear selection",
    selectedCount: "{count} of {total} selected",
    groupAll: "Select all",
    loading: "Loading devices…",
    loadError: "Unable to load this company's devices.",
    empty: "No device is recorded for this company.",
    noMatch: "No device matches the filter.",
    noneSelected: "Tick at least one device.",
    generate: "Generate report",
  },
  categories: {
    Servers: "Servers",
    Ordinateurs: "Workstations",
    NAS: "Storage / NAS",
    Firewalls: "Firewalls",
    Routeur: "Routers",
    Switch: "Switches",
    BorneWifi: "Wi-Fi access points",
    Alimentation: "UPS / power",
    TOIP: "IP telephony",
    Internet: "Internet access",
    other: "Other",
  },
  columns: {
    name: "Name",
    model: "Model",
    serial: "Serial number",
    ip: "IP",
    os: "OS",
    specs: "Specs",
    location: "Site",
    warranty: "Warranty",
  },
  preview: {
    summary: "Summary",
    total: "{count} device(s)",
    generatedOn: "Inventory as of {date}",
  },
};

export function getParcReportCopy(locale = "fr") {
  const code = String(locale || "fr")
    .slice(0, 2)
    .toLowerCase();
  return code === "fr" ? FR : EN;
}

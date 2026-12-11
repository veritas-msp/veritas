/** Ordre et clés des familles de matériel du rapport de parc. */
export const PARC_CATEGORIES = [
  "Servers",
  "Ordinateurs",
  "NAS",
  "Firewalls",
  "Routeur",
  "Switch",
  "BorneWifi",
  "Alimentation",
  "TOIP",
  "Internet",
];

export const PARC_REPORT_TYPE = "rapport-parc";

function text(value) {
  return String(value ?? "").trim();
}

export function formatParcDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return text(value);
  return date.toLocaleDateString("fr-FR");
}

/** Ligne du rapport : les seules données affichées (et gardées dans le document). */
export function toParcRow(item) {
  const specs = [item.processeur, item.memoire, item.stockage].map(text).filter(Boolean);
  const model = [item.manufacturer, item.model].map(text).filter(Boolean).join(" ");
  return {
    id: String(item.id),
    category: item.type,
    name: text(item.name),
    model,
    serial: text(item.serial),
    ip: text(item.ip),
    os: text(item.systeme),
    specs: specs.join(" · "),
    location: text(item.location),
    warranty: formatParcDate(item.expirationGarantie),
  };
}

export const PARC_COLUMNS = [
  "name",
  "model",
  "serial",
  "ip",
  "os",
  "specs",
  "location",
  "warranty",
];

/** Groupes par famille, dans l'ordre de PARC_CATEGORIES, triés par nom. */
export function groupParcRows(rows) {
  const byCategory = new Map();
  rows.forEach((row) => {
    const key = PARC_CATEGORIES.includes(row.category) ? row.category : "other";
    if (!byCategory.has(key)) byCategory.set(key, []);
    byCategory.get(key).push(row);
  });
  return [...PARC_CATEGORIES, "other"]
    .filter((key) => byCategory.has(key))
    .map((key) => ({
      category: key,
      rows: byCategory
        .get(key)
        .sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true, sensitivity: "base" })),
    }));
}

/** Colonnes ayant au moins une valeur dans le groupe (le nom est toujours là). */
export function visibleParcColumns(rows) {
  return PARC_COLUMNS.filter((col) => col === "name" || rows.some((row) => row[col]));
}

export function fold(value) {
  return text(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function matchesParcQuery(row, query) {
  const q = fold(query);
  if (!q) return true;
  return [row.name, row.model, row.serial, row.ip, row.os, row.location].some((v) =>
    fold(v).includes(q),
  );
}

export function serializeParcSavePayload({ client, rows }) {
  const clientId = client?.id ?? client?.uuid ?? null;
  const clientName = client?.name || client?.nom || "";
  return {
    config: {
      reportType: PARC_REPORT_TYPE,
      client: clientId ? { id: clientId, name: clientName, nom: clientName } : null,
    },
    data: {
      reportType: PARC_REPORT_TYPE,
      parc: { selectedIds: rows.map((row) => row.id), rows },
    },
  };
}

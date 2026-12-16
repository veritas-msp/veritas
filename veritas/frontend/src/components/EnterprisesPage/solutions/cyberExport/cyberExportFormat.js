/**
 * Mise en forme commune des exports Cyber & Cloud : textes, dates, noms de fichiers et CSV
 * (séparateur « ; » et BOM UTF-8, comme les autres exports CSV de Veritas, pour Excel).
 */

const EMPTY_PLACEHOLDERS = new Set(["", "-", "—", "–"]);
const DAY_MS = 24 * 60 * 60 * 1000;

/** Valeur affichable d'une cellule : texte sur une ligne, vide si l'objet n'a pas de texte. */
export function toExportText(value) {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (value instanceof Date) return formatExportDateTime(value);
  if (typeof value === "object") return "";
  return String(value).replace(/\s+/g, " ").trim();
}

/** « - », « — » et le vide marquent une valeur absente dans les vues. */
export function isEmptyExportValue(value) {
  return EMPTY_PLACEHOLDERS.has(toExportText(value));
}

function toDate(value) {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatExportDateTime(value) {
  const date = toDate(value);
  if (!date) return "";
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatExportDate(value) {
  const date = toDate(value);
  return date ? date.toLocaleDateString("fr-FR") : "";
}

/** Jours restants avant une date (négatif si elle est passée), `null` sans date lisible. */
export function daysUntil(value, now = Date.now()) {
  const date = toDate(value);
  if (!date) return null;
  return Math.ceil((date.getTime() - now) / DAY_MS);
}

/** Date du jour pour les noms de fichiers : 2026-12-16. */
export function exportFileStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Morceau de nom de fichier sans accents ni caractères spéciaux. */
export function exportFileSlug(value, fallback = "export") {
  const slug = String(value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || fallback;
}

const FORMULA_START = /^[=+@\t\r]/;
const SIGNED_NUMBER = /^-\d+([.,]\d+)?$/;

/**
 * Cellule CSV : vide pour une valeur absente, apostrophe devant un texte qu'Excel prendrait
 * pour une formule (données venues des intégrations : objets de mails, noms de fichiers…).
 */
export function csvCell(value) {
  let text = isEmptyExportValue(value) ? "" : toExportText(value);
  if (FORMULA_START.test(text) || (text.startsWith("-") && !SIGNED_NUMBER.test(text))) {
    text = `'${text}`;
  }
  if (/[;"\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvLine(cells) {
  return cells.map(csvCell).join(";");
}

/**
 * Une section en CSV. Un tableau seul (domaines, certificats…) donne un CSV simple : en-têtes
 * puis lignes. Une vue de tableau de bord (antivirus, antispam, tenant) empile ses blocs
 * (synthèse puis chaque liste), chacun précédé de son titre.
 */
export function sectionToCsv(section, { clientName = "", generatedAt = new Date() } = {}) {
  const tables = Array.isArray(section?.tables) ? section.tables : [];
  if (section?.csvTableOnly && tables.length === 1) {
    const [table] = tables;
    return `﻿${[csvLine(table.columns), ...table.rows.map(csvLine)].join("\r\n")}\r\n`;
  }
  const lines = [csvLine([section?.title || ""])];
  if (clientName) lines.push(csvLine(["Entreprise", clientName]));
  if (section?.subtitle) lines.push(csvLine(["Solution", section.subtitle]));
  (section?.meta || []).forEach((entry) => lines.push(csvLine([entry.label, entry.value])));
  lines.push(csvLine(["Export du", formatExportDateTime(generatedAt)]));
  (section?.notes || []).forEach((note) => lines.push(csvLine(["Remarque", note])));
  const kpis = Array.isArray(section?.kpis) ? section.kpis : [];
  if (kpis.length) {
    lines.push("", csvLine(["Synthèse"]), csvLine(["Indicateur", "Valeur", "Détail"]));
    kpis.forEach((kpi) => lines.push(csvLine([kpi.label, kpi.value, kpi.hint])));
  }
  tables.forEach((table) => {
    lines.push("", csvLine([table.title]), csvLine(table.columns));
    if (table.rows.length) table.rows.forEach((row) => lines.push(csvLine(row)));
    else lines.push(csvLine([table.emptyLabel || "Aucune donnée"]));
  });
  return `﻿${lines.join("\r\n")}\r\n`;
}

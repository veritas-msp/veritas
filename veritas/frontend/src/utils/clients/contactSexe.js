const SEXE_LABELS = {
  monsieur: "Mr",
  madame: "Mrs",
};
const SEXE_ICONS = {
  monsieur: "mdi:account-tie-outline",
  madame: "mdi:account-outline",
};
export function normalizeContactSexe(value) {
  if (value === null || value === undefined) return "";
  const raw = String(value).toLowerCase().trim();
  if (!raw) return "";
  if (["monsieur", "mr", "m.", "m", "homme", "masculin", "h"].includes(raw)) return "monsieur";
  if (["madame", "mme", "mme.", "mrs", "mlle", "femme", "féminin", "feminin", "f"].includes(raw)) {
    return "madame";
  }
  if (SEXE_LABELS[raw]) return raw;
  return "";
}
export function getContactSexeIcon(value) {
  const key = normalizeContactSexe(value);
  return key ? SEXE_ICONS[key] || "mdi:account-outline" : null;
}

export const REPORT_TYPE_IDS = {
  SUPERVISION_ETAT: "supervision-etat",
  INTERVENTION: "intervention",
  CAHIER_RECETTE: "cahier-recette",
  ACTIVITE_MENSUELLE: "activite-mensuelle",
  INVENTAIRE_PARC: "inventaire-parc",
  RAPPORT_PARC: "rapport-parc",
  AUDIT: "audit",
  /** @deprecated alias — préférer AUDIT */
  AUDIT_SECURITE: "audit",
};

// Rapports natifs : générés à partir des données et intégrations Veritas.
// Les autres rapports sont construits à partir des modèles personnalisés
// (Administration › Rapports › Modèles). Intervention, audit, cahier de recette, etc. ont
// été retirés : leurs identifiants restent connus pour reconnaître les anciens documents.
export const REPORT_TYPE_DEFS = [
  {
    id: REPORT_TYPE_IDS.RAPPORT_PARC,
    icon: "mdi:clipboard-list-outline",
    key: "rapportParc",
    kind: "native",
  },
  {
    id: REPORT_TYPE_IDS.SUPERVISION_ETAT,
    icon: "mdi:radar",
    key: "supervisionEtat",
    kind: "native",
  },
];

/** Anciens types retirés (documents encore présents dans la bibliothèque). */
export const LEGACY_REPORT_TYPE_IDS = new Set([
  REPORT_TYPE_IDS.INTERVENTION,
  REPORT_TYPE_IDS.AUDIT,
  REPORT_TYPE_IDS.CAHIER_RECETTE,
  REPORT_TYPE_IDS.ACTIVITE_MENSUELLE,
  REPORT_TYPE_IDS.INVENTAIRE_PARC,
]);

export function normalizeReportTypeId(rawType) {
  const value = String(rawType || "")
    .trim()
    .toLowerCase();
  if (!value) return REPORT_TYPE_IDS.SUPERVISION_ETAT;
  if (value === "monitoring" || value.includes("monitoring")) {
    return REPORT_TYPE_IDS.SUPERVISION_ETAT;
  }
  if (value === REPORT_TYPE_IDS.RAPPORT_PARC) return REPORT_TYPE_IDS.RAPPORT_PARC;
  if (value.includes("intervention")) return REPORT_TYPE_IDS.INTERVENTION;
  if (value.includes("recette")) return REPORT_TYPE_IDS.CAHIER_RECETTE;
  if (value.includes("audit")) return REPORT_TYPE_IDS.AUDIT;
  if (value.includes("supervision")) {
    return REPORT_TYPE_IDS.SUPERVISION_ETAT;
  }
  return rawType;
}

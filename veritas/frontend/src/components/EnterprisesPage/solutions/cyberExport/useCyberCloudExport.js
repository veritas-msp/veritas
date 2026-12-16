import { useCallback, useEffect, useRef, useState } from "react";
import { filterBySite } from "../../../../utils/clients/siteFilterUtils";
import { showError, showSuccess } from "../../../../utils/toast";
import {
  hasLiveCyberIntegration,
  loadAntispamExportData,
  loadAntivirusExportData,
  loadMicrosoftTenantExportData,
} from "./cyberExportLoaders";
import {
  buildAntispamSection,
  buildAntivirusSection,
  buildCyberTableSection,
  buildEmptyCyberSection,
  buildManualSolutionSection,
  buildMicrosoftTenantSection,
  cyberSectionTitle,
  isCyberTableExportType,
} from "./cyberExportSections";
import { downloadCyberExport } from "./downloadCyberExport";

/** Rubriques de l'export global, dans l'ordre de la barre latérale. */
export const CYBER_CLOUD_EXPORT_TYPES = [
  "Antivirus",
  "Antispam",
  "TenantMicrosoft",
  "NDD",
  "CertificatsSSL",
  "LicensesAbonnements",
];

export const CYBER_LIVE_LOADERS = {
  Antivirus: loadAntivirusExportData,
  Antispam: loadAntispamExportData,
  TenantMicrosoft: loadMicrosoftTenantExportData,
};

/** Éléments d'une rubrique visibles avec le filtre de site (le tenant n'a pas de site). */
function visibleItems(type, brick, siteFilter) {
  const items = Array.isArray(brick?.items) ? brick.items : [];
  if (type === "TenantMicrosoft") return siteFilter ? [] : items;
  return filterBySite(items, siteFilter);
}

/**
 * Construit toutes les sections de l'export global : une par rubrique (tableaux) ou par
 * solution (antivirus, antispam, tenant), en lisant les intégrations en parallèle.
 * `liveData` (Map élément → données) reprend des lectures déjà faites, sans nouvel appel.
 */
export async function buildCyberCloudSections({
  client,
  bricksByType = {},
  siteFilter = null,
  isCommunity = false,
  signal,
  liveData = null,
}) {
  const jobs = CYBER_CLOUD_EXPORT_TYPES.map((type) => {
    const brick = bricksByType[type];
    if (!brick || brick.comingSoon || (isCommunity && brick.proOnly)) return [];
    const label = brick.label || type;
    const items = visibleItems(type, brick, siteFilter);
    if (isCyberTableExportType(type)) {
      return [Promise.resolve(buildCyberTableSection(type, items, { title: label }))];
    }
    if (!items.length) return [Promise.resolve(buildEmptyCyberSection(type, label))];
    const withItemName = items.length > 1;
    return items.map(async (item, index) => {
      const title = cyberSectionTitle(label, type, item, { withItemName, index });
      if (!hasLiveCyberIntegration(type, item)) {
        return buildManualSolutionSection(type, label, item, { title, index });
      }
      const data = liveData?.has(item)
        ? liveData.get(item)
        : await CYBER_LIVE_LOADERS[type](client, item, { signal });
      if (type === "Antivirus") return buildAntivirusSection({ item, data, title });
      if (type === "Antispam") return buildAntispamSection({ item, data, title });
      return buildMicrosoftTenantSection({ item, data, client, title });
    });
  });
  return Promise.all(jobs.flat());
}

/** Export global « Cyber & Cloud » de la fiche entreprise (PDF ou CSV). */
export function useCyberCloudExport({
  client,
  bricksByType,
  siteFilter = null,
  isCommunity = false,
  copy = {},
}) {
  const [exporting, setExporting] = useState(null);
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const exportAll = useCallback(
    async (format) => {
      if (!client?.id || exporting) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setExporting(format);
      try {
        const sections = await buildCyberCloudSections({
          client,
          bricksByType,
          siteFilter,
          isCommunity,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!sections.length) {
          showError(copy.empty || "Rien à exporter");
          return;
        }
        await downloadCyberExport({
          format,
          sections,
          title: copy.globalTitle || "Cyber & Cloud",
          clientName: client.name || "",
          scopeLabel: siteFilter ? `${copy.siteScope || "Site"} : ${siteFilter}` : "",
          fileBase: "cyber-cloud",
        });
        showSuccess(copy.done || "Export téléchargé");
      } catch (err) {
        if (err?.name === "AbortError") return;
        console.error("Cyber & Cloud export failed:", err);
        showError(copy.error || "Export impossible");
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        setExporting(null);
      }
    },
    [bricksByType, client, copy, exporting, isCommunity, siteFilter],
  );

  return { exporting, exportAll };
}

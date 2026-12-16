import JSZip from "jszip";
import { saveAs } from "file-saver";
import { buildCyberExportPdf } from "./cyberExportPdf";
import { exportFileSlug, exportFileStamp, sectionToCsv } from "./cyberExportFormat";

const CSV_MIME = "text/csv;charset=utf-8";

/**
 * Télécharge un export Cyber & Cloud.
 * - PDF : un seul document avec toutes les sections.
 * - CSV : un fichier pour une vue ; pour plusieurs vues, une archive ZIP avec un CSV par vue.
 */
export async function downloadCyberExport({
  format,
  sections = [],
  title,
  clientName = "",
  scopeLabel = "",
  fileBase = "cyber-cloud",
}) {
  const generatedAt = new Date();
  const baseName = [
    exportFileSlug(fileBase),
    exportFileSlug(clientName, ""),
    exportFileStamp(generatedAt),
  ]
    .filter(Boolean)
    .join("_");
  if (format === "pdf") {
    const doc = buildCyberExportPdf({ title, clientName, scopeLabel, sections, generatedAt });
    doc.save(`${baseName}.pdf`);
    return;
  }
  if (format !== "csv") throw new Error(`Format d'export inconnu : ${format}`);
  if (sections.length === 1) {
    const csv = sectionToCsv(sections[0], { clientName, generatedAt });
    saveAs(new Blob([csv], { type: CSV_MIME }), `${baseName}.csv`);
    return;
  }
  const zip = new JSZip();
  const used = new Set();
  sections.forEach((section, index) => {
    let name = `${String(index + 1).padStart(2, "0")}_${exportFileSlug(section.title, "section")}`;
    while (used.has(name)) name = `${name}-${index + 1}`;
    used.add(name);
    zip.file(`${name}.csv`, sectionToCsv(section, { clientName, generatedAt }));
  });
  const blob = await zip.generateAsync({ type: "blob" });
  saveAs(blob, `${baseName}.zip`);
}

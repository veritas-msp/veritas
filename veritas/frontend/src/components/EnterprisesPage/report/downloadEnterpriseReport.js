import { exportFileSlug, exportFileStamp } from "../solutions/cyberExport/cyberExportFormat";
import { buildEnterpriseReportPdf } from "./enterpriseReportPdf";

/** Nom du fichier : rapport-entreprise_<entreprise>_<date>.pdf */
export function enterpriseReportFileName(report) {
  const client = exportFileSlug(report?.client?.name, "entreprise");
  return `rapport-entreprise_${client}_${exportFileStamp(report?.generatedAt || new Date())}.pdf`;
}

export async function downloadEnterpriseReportPdf(report) {
  const doc = buildEnterpriseReportPdf(report);
  doc.save(enterpriseReportFileName(report));
}

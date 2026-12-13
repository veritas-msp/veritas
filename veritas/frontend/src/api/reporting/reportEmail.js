import API_BASE_URL from "../../config";

/**
 * Envoie un rapport PDF par e-mail à un ou plusieurs destinataires.
 * XHR plutôt que fetch pour suivre la progression de l'envoi du fichier.
 */
export function sendReportPdfByEmail({
  blob,
  fileName,
  recipients,
  subject = "",
  message = "",
  onUploadProgress,
}) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", blob, fileName);
    form.append("fileName", fileName);
    form.append("recipients", JSON.stringify(recipients));
    form.append("subject", subject);
    form.append("message", message);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE_URL}/email/send-report-pdf`);
    xhr.withCredentials = true;
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onUploadProgress?.(event.loaded / Math.max(event.total, 1));
    };
    xhr.onload = () => {
      const payload = xhr.response || {};
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(payload);
        return;
      }
      reject(new Error(payload.error || `HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(form);
  });
}

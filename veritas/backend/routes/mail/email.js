import express from "express";
import multer from "multer";
import { sendMail } from "../../utils/mail/sendMail.js";
import verifyJWT from "../../middleware/auth.js";
const router = express.Router();
router.use(verifyJWT);
const REPORT_PDF_MAX_BYTES = 25 * 1024 * 1024;
const REPORT_MAX_RECIPIENTS = 20;
const EMAIL_PATTERN = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
const reportPdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: REPORT_PDF_MAX_BYTES, files: 1 },
});

function escapeReportHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseReportRecipients(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      list = raw.split(/[\s,;]+/);
    }
  }
  if (!Array.isArray(list)) return [];
  return [
    ...new Set(
      list
        .map((entry) =>
          String(entry || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    ),
  ];
}

function safeReportFileName(raw) {
  const base = String(raw || "rapport")
    .replace(/\.pdf$/i, "")
    .replace(/[\\/:*?"<>|\r\n]+/g, "-")
    .trim()
    .slice(0, 120);
  return `${base || "rapport"}.pdf`;
}

// Envoi d'un rapport (PDF généré côté navigateur) à un ou plusieurs destinataires.
router.post("/send-report-pdf", (req, res) => {
  reportPdfUpload.single("file")(req, res, async (uploadErr) => {
    if (uploadErr) {
      const tooLarge = uploadErr.code === "LIMIT_FILE_SIZE";
      return res.status(tooLarge ? 413 : 400).json({
        error: tooLarge ? "PDF too large." : "Invalid upload.",
      });
    }
    const file = req.file;
    if (!file?.buffer?.length) {
      return res.status(400).json({ error: "PDF file missing." });
    }
    if (file.buffer.subarray(0, 5).toString("latin1") !== "%PDF-") {
      return res.status(400).json({ error: "File is not a PDF." });
    }
    const recipients = parseReportRecipients(req.body?.recipients);
    if (!recipients.length) {
      return res.status(400).json({ error: "At least one recipient is required." });
    }
    if (recipients.length > REPORT_MAX_RECIPIENTS) {
      return res.status(400).json({ error: `At most ${REPORT_MAX_RECIPIENTS} recipients.` });
    }
    const invalid = recipients.filter((email) => !EMAIL_PATTERN.test(email));
    if (invalid.length) {
      return res.status(400).json({ error: "Invalid email address.", invalid });
    }
    const fileName = safeReportFileName(req.body?.fileName);
    const subject =
      String(req.body?.subject || "")
        .replace(/[\r\n]+/g, " ")
        .trim()
        .slice(0, 200) || fileName.replace(/\.pdf$/i, "");
    const message = String(req.body?.message || "").slice(0, 5000);
    const messageHtml = message.trim()
      ? `<p>${escapeReportHtml(message).replace(/\r?\n/g, "<br />")}</p>`
      : "";
    try {
      const info = await sendMail({
        to: recipients,
        subject,
        title: subject,
        htmlContent: `${messageHtml}<p style="color:#64748b;font-size:13px;">📎 ${escapeReportHtml(fileName)}</p>`,
        attachments: [{ filename: fileName, content: file.buffer, contentType: "application/pdf" }],
      });
      res.status(200).json({ success: true, recipients, skipped: Boolean(info?.skipped) });
    } catch (err) {
      console.error("Error sending report PDF:", err);
      res.status(500).json({ error: err?.message || "Error sending email" });
    }
  });
});

router.post("/send-campaign-email", async (req, res) => {
  const { to, subject, content, stepId, campaignId, clientId } = req.body;
  if (!to || !subject || !content || !stepId || !campaignId || !clientId) {
    return res.status(400).json({
      error: "Required fields missing.",
    });
  }
  try {
    await sendMail({
      to: to,
      subject: subject,
      title: subject,
      htmlContent: content.replace(/\n/g, "<br>"),
    });
    res.status(200).json({
      success: true,
      message: "Email sent successfully",
    });
  } catch (err) {
    console.error("Error sending campaign email:", err);
    res.status(500).json({
      error: "Error sending email",
      details: err.message,
    });
  }
});
export default router;

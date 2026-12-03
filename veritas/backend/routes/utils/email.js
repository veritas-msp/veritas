import express from "express";
import multer from "multer";
import { sendMail } from "../../utils/sendMail.js";
import { veritasTemplate } from "./mailer.js";
import verifyJWT from "../../middleware/auth.js";
const router = express.Router();
router.use(verifyJWT);
router.post("/send-monitoring-report", async (req, res) => {
  const { emails, html, infos } = req.body;
  if (!emails || !Array.isArray(emails) || !html) {
    return res.status(400).json({
      error: "Required fields missing.",
    });
  }
  try {
    const subject = `📊 Veritas - Monitoring report`;
    const bodyHTML = veritasTemplate({
      title: ``,
      content: `
        <p>Hello,</p>
        <p>
          Please find attached the monitoring report for the period:
          <strong>${infos?.period || "N/A"}</strong>.
        </p>
        <ul style="padding-left: 1em; line-height: 1.6;">
          <li><strong>🏢 Client:</strong> ${infos?.client || "-"}</li>
          <li><strong>🕒 Frequency:</strong> ${infos?.frequency || "-"}</li>
          <li><strong>🧩 Enabled modules:</strong> ${infos?.modules || "None"}</li>
        </ul>
        <p>
          This document summarizes the status of your monitored equipment. It can be printed, shared, or archived.
        </p>
        <p style="font-weight: bold; color: #b91c1c;">
          ⚠️ This document is confidential and intended solely for the recipient. Unauthorized distribution or reproduction is discouraged.
        </p>
        <p>
          If you have any questions, our team remains at your disposal.
        </p>
        <p>
          Best regards,
        </p>
        <p>
          The Veritas team
        </p>
      `,
    });
    await sendMail({
      to: emails,
      subject,
      title: "Monitoring report",
      htmlContent: bodyHTML,
      attachments: [
        {
          filename: `monitoring-report.html`,
          content: html,
          contentType: "text/html",
        },
      ],
    });
    res.status(200).json({
      success: true,
    });
  } catch (err) {
    res.status(500).json({
      error: "Error sending",
    });
  }
});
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

router.post("/send-crav-report", async (req, res) => {
  const { emails, html, infos } = req.body;
  if (!emails || !Array.isArray(emails) || !html) {
    return res.status(400).json({
      error: "Required fields missing.",
    });
  }
  try {
    const subject = `🛠️ Veritas - Site visit report`;
    const bodyHTML = veritasTemplate({
      title: `Site visit report`,
      content: `
        <p>Hello,</p>
        <p>
          Please find attached the preventive site visit report for <strong>${infos?.client || "-"}</strong>.
        </p>
        <p>
          Visit date: <strong>${infos?.period || "-"}</strong><br />
          Equipment types inspected: <strong>${infos?.modules || "None"}</strong>
        </p>
        <p>
          The document is attached as HTML.
        </p>
        <p>
          Best regards,<br />
          The Veritas team
        </p>
      `,
    });
    await sendMail({
      to: emails,
      subject,
      title: "Site visit report",
      htmlContent: bodyHTML,
      attachments: [
        {
          filename: `site-visit-report.html`,
          content: html,
          contentType: "text/html",
        },
      ],
    });
    res.status(200).json({
      success: true,
    });
  } catch (err) {
    res.status(500).json({
      error: "Error sending CRAV report",
    });
  }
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

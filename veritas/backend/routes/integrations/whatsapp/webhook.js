import crypto from "crypto";
import express from "express";
import {
  getWhatsAppConfig,
  handleWhatsAppWebhookPayload,
  verifyWebhookSignature,
} from "../../../services/mail/whatsappService.js";
const router = express.Router();
function sameSecret(a, b) {
  const left = crypto.createHash("sha256").update(String(a)).digest();
  const right = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}
router.get("/", async (req, res) => {
  try {
    const config = await getWhatsAppConfig();
    const mode = String(req.query["hub.mode"] || "");
    const token = String(req.query["hub.verify_token"] || "");
    const challenge = req.query["hub.challenge"];
    if (
      mode === "subscribe" &&
      token &&
      config.verifyToken &&
      sameSecret(token, config.verifyToken)
    ) {
      return res.status(200).send(challenge);
    }
    return res.status(403).send("Forbidden");
  } catch (error) {
    console.error("WhatsApp webhook verification error:", error);
    return res.status(500).send("Error");
  }
});
router.post("/", async (req, res) => {
  try {
    const config = await getWhatsAppConfig();
    if (!config.enabled) {
      return res.status(200).json({
        success: true,
        skipped: true,
      });
    }
    // Without the Meta app secret nothing proves the message comes from Meta: anyone could
    // open tickets or post on a customer's ticket under any phone number.
    if (!config.appSecret) {
      console.warn(
        "[whatsapp] Webhook refused: set the Meta app secret in the WhatsApp settings to receive messages.",
      );
      return res.status(403).json({
        error: "Webhook signature secret not configured",
      });
    }
    const rawBody = req.rawBody;
    const signature = req.get("x-hub-signature-256");
    if (!verifyWebhookSignature(rawBody, signature, config.appSecret)) {
      return res.status(403).json({
        error: "Invalid Signature",
      });
    }
    await handleWhatsAppWebhookPayload(req.body || {});
    // Meta only needs a 200: the ticket ids stay internal.
    return res.status(200).json({
      success: true,
    });
  } catch (error) {
    console.error("WhatsApp webhook error:", error);
    return res.status(200).json({
      success: false,
    });
  }
});
export default router;

import crypto from "crypto";
import { signSessionToken } from "../auth/authSession.js";
import { getPrimaryFrontendBaseUrl } from "../platform/envFile.js";
import { sendSystemNotification } from "../../services/notifications/systemNotificationService.js";
function passwordFingerprint(passwordHash) {
  return crypto
    .createHash("sha256")
    .update(String(passwordHash || ""))
    .digest("hex")
    .slice(0, 16);
}
function buildPortalInviteLink(userId, email, passwordHash) {
  const token = signSessionToken(
    {
      id: userId,
      email,
      purpose: "portal_invite",
      fp: passwordFingerprint(passwordHash),
    },
    "72h",
  );
  return `${getPrimaryFrontendBaseUrl()}/portail/activation#token=${token}`;
}
export async function sendPortalInviteEmail({ userId, email, contactName, passwordHash }) {
  const activateLink = buildPortalInviteLink(userId, email, passwordHash);
  const [prenom, ...nomParts] = String(contactName || "")
    .trim()
    .split(/\s+/);
  const result = await sendSystemNotification("auth.portal_invite", {
    emails: [email],
    requireSend: true,
    context: {
      activateLink,
      contact: {
        prenom: prenom || "",
        nom: nomParts.join(" "),
        email,
      },
    },
  });
  // L'email peut être désactivé dans l'administration : l'agent reçoit alors le lien à transmettre.
  return { activateLink, emailSent: Number(result?.sent || 0) > 0 };
}

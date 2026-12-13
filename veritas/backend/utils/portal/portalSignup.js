/**
 * Invitation au portail client depuis la fiche entreprise.
 *
 * - Contact existant de l'entreprise : on lui ouvre l'accès (ou on renvoie l'invitation) et il
 *   choisit son mot de passe sur /portail/activation.
 * - Personne sans fiche contact : elle reçoit un email de bienvenue avec un lien d'inscription
 *   (/portail/inscription, valable 7 jours). Elle saisit elle-même ses coordonnées ; sa fiche
 *   contact et son accès sont créés à ce moment-là. Le lien ne sert qu'une fois : l'email est
 *   alors pris.
 */
import { pool } from "../../database/db.js";
import { verifyToken } from "../../middleware/auth.js";
import { signSessionToken } from "../auth/authSession.js";
import { getPrimaryFrontendBaseUrl } from "../platform/envFile.js";
import { sendSystemNotification } from "../../services/notifications/systemNotificationService.js";
import {
  createPortalUserForContact,
  createPortalUserInviteForContact,
  findPortalUserByEmail,
  getPortalUserByContactId,
  resendPortalInviteForContact,
} from "./contactPortal.js";
import {
  addMembership,
  sqlContactLinkedToClientAsync,
} from "../../services/clients/contactClientLinks.js";
import { syncLegacyContactFields } from "../clients/contactCommunications.js";
import { validatePortalPassword } from "../auth/passwordPolicy.js";
import { normalizePortalTicketRole } from "./portalTicketRole.js";
import {
  assertCommunityClientPortalLimit,
  assertCommunityContactsLimit,
} from "../platform/communityLimits.js";

const PORTAL_SIGNUP_PURPOSE = "portal_signup";
const PORTAL_SIGNUP_TTL = "7d";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Erreur métier avec un code lisible par l'interface et un statut HTTP. */
export class PortalSignupError extends Error {
  constructor(code, status = 400, message = code) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function cleanText(value, max) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, max);
}

export function normalizeInviteEmail(value) {
  const email = String(value ?? "")
    .trim()
    .toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

export function buildPortalSignupLink({ clientId, email, portalRole = "user", invitedBy = null }) {
  const token = signSessionToken(
    {
      purpose: PORTAL_SIGNUP_PURPOSE,
      clientId: Number(clientId),
      email,
      portalRole: normalizePortalTicketRole(portalRole),
      invitedBy,
    },
    PORTAL_SIGNUP_TTL,
  );
  return `${getPrimaryFrontendBaseUrl()}/portail/inscription#token=${token}`;
}

export function readPortalSignupToken(token) {
  let decoded;
  try {
    decoded = verifyToken(String(token || ""));
  } catch {
    throw new PortalSignupError("INVALID_LINK");
  }
  const email = normalizeInviteEmail(decoded?.email);
  const clientId = Number(decoded?.clientId);
  if (decoded?.purpose !== PORTAL_SIGNUP_PURPOSE || !email || !Number.isInteger(clientId)) {
    throw new PortalSignupError("INVALID_LINK");
  }
  return {
    email,
    clientId,
    portalRole: normalizePortalTicketRole(decoded.portalRole),
    invitedBy: decoded.invitedBy || null,
  };
}

async function loadClient(clientId) {
  const { rows } = await pool.query("SELECT id, name FROM v_b_clients WHERE id = $1", [clientId]);
  return rows[0] || null;
}

/** Contacts de l'entreprise dont une adresse (principale ou secondaire) correspond. */
async function findClientContactByEmail(clientId, email) {
  const linked = await sqlContactLinkedToClientAsync("c", 1);
  const { rows } = await pool.query(
    `SELECT c.id, c.nom, c.prenom, c.email, c.communications, c.statut, c.client_id
       FROM v_b_contacts c
      WHERE ${linked}
        AND (
          LOWER(c.email) = $2
          OR EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(c.communications, '[]'::jsonb)) e
             WHERE e->>'type' = 'email' AND LOWER(e->>'value') = $2
          )
        )
      ORDER BY c.id
      LIMIT 1`,
    [clientId, email],
  );
  return rows[0] || null;
}

async function loadClientContact(clientId, contactId) {
  const linked = await sqlContactLinkedToClientAsync("c", 1);
  const { rows } = await pool.query(
    `SELECT c.id, c.nom, c.prenom, c.email, c.communications, c.statut, c.client_id
       FROM v_b_contacts c
      WHERE ${linked} AND c.id = $2`,
    [clientId, contactId],
  );
  return rows[0] || null;
}

async function logContactAction(contactId, clientId, userId, action, details) {
  await pool
    .query(
      `INSERT INTO v_b_contacts_logs (contact_id, client_id, user_id, action, details, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW())`,
      [contactId, clientId || null, userId || null, action, JSON.stringify(details || {})],
    )
    .catch((err) => console.warn("[portalSignup] contact log:", err?.message || err));
}

/** Contact existant : ouvre l'accès en attente ou renvoie l'invitation d'activation. */
async function inviteExistingContact(contact, { clientId, email, portalRole, agent }) {
  const portal = await getPortalUserByContactId(contact.id);
  if (portal && !portal.password_pending) {
    throw new PortalSignupError("ALREADY_ACTIVE", 409);
  }
  let invite;
  let mode;
  if (portal) {
    ({ invite } = await resendPortalInviteForContact(contact.id));
    mode = "existing_resent";
  } else {
    await assertCommunityClientPortalLimit(1);
    const emailTaken = await findPortalUserByEmail(email, contact.id);
    if (emailTaken) throw new PortalSignupError("EMAIL_TAKEN", 409);
    ({ invite } = await createPortalUserInviteForContact(
      { ...contact, client_id: contact.client_id || clientId },
      { portalRole, sendEmail: true, email },
    ));
    mode = "existing_created";
  }
  await logContactAction(contact.id, clientId, agent?.id, "portal_invite", { welcome: true });
  return {
    mode,
    contactId: contact.id,
    contactName: [contact.prenom, contact.nom].filter(Boolean).join(" ") || null,
    email,
    emailSent: Boolean(invite?.emailSent),
    link: invite?.activateLink || null,
  };
}

/**
 * Invitation depuis la fiche entreprise : par contact (contactId) ou par adresse email.
 * Une adresse qui correspond à un contact de l'entreprise suit le parcours « contact existant ».
 */
export async function invitePortalUser({
  clientId,
  contactId = null,
  email: rawEmail = null,
  firstName = "",
  portalRole = "user",
  agent = null,
}) {
  const client = await loadClient(clientId);
  if (!client) throw new PortalSignupError("CLIENT_NOT_FOUND", 404);
  const role = normalizePortalTicketRole(portalRole);

  if (contactId) {
    const contact = await loadClientContact(clientId, Number(contactId));
    if (!contact) throw new PortalSignupError("CONTACT_NOT_FOUND", 404);
    const email = normalizeInviteEmail(rawEmail) || normalizeInviteEmail(contact.email);
    if (!email) throw new PortalSignupError("CONTACT_WITHOUT_EMAIL");
    return inviteExistingContact(contact, { clientId, email, portalRole: role, agent });
  }

  const email = normalizeInviteEmail(rawEmail);
  if (!email) throw new PortalSignupError("INVALID_EMAIL");
  const existingContact = await findClientContactByEmail(clientId, email);
  if (existingContact) {
    return inviteExistingContact(existingContact, { clientId, email, portalRole: role, agent });
  }
  if (await findPortalUserByEmail(email)) throw new PortalSignupError("EMAIL_TAKEN", 409);

  const link = buildPortalSignupLink({ clientId, email, portalRole: role, invitedBy: agent?.id });
  let emailSent = false;
  try {
    const result = await sendSystemNotification("auth.portal_welcome", {
      emails: [email],
      context: {
        signupLink: link,
        entreprise: { id: String(client.id), nom: client.name },
        contact: { prenom: cleanText(firstName, 60), email },
        inviter: { username: agent?.username || "" },
      },
    });
    emailSent = Number(result?.sent || 0) > 0;
  } catch (err) {
    console.warn("[portalSignup] welcome email:", err?.message || err);
  }
  return { mode: "signup", contactId: null, email, emailSent, link };
}

/** Ce que la page d'inscription affiche avant que la personne ne remplisse le formulaire. */
export async function describePortalSignup(token) {
  const { email, clientId } = readPortalSignupToken(token);
  if (await findPortalUserByEmail(email)) throw new PortalSignupError("ALREADY_USED", 409);
  const client = await loadClient(clientId);
  if (!client) throw new PortalSignupError("INVALID_LINK");
  return { email, clientName: client.name };
}

export function validateSignupInput(input = {}) {
  const firstName = cleanText(input.firstName, 60);
  const lastName = cleanText(input.lastName, 80);
  const phone = cleanText(input.phone, 40);
  const jobTitle = cleanText(input.jobTitle, 120);
  const password = String(input.password ?? "");
  if (!firstName || !lastName) throw new PortalSignupError("NAME_REQUIRED");
  if (phone && !/^[+()0-9 .-]{6,}$/.test(phone)) throw new PortalSignupError("INVALID_PHONE");
  if (!validatePortalPassword(password).valid) throw new PortalSignupError("WEAK_PASSWORD");
  return { firstName, lastName, phone, jobTitle, password };
}

/**
 * Inscription : crée la fiche contact dans l'entreprise puis l'accès portail (mot de passe choisi).
 * Retourne l'utilisateur portail, pour ouvrir la session.
 */
export async function completePortalSignup(token, input) {
  const { email, clientId, portalRole, invitedBy } = readPortalSignupToken(token);
  const fields = validateSignupInput(input);
  if (await findPortalUserByEmail(email)) throw new PortalSignupError("ALREADY_USED", 409);
  const client = await loadClient(clientId);
  if (!client) throw new PortalSignupError("INVALID_LINK");
  await assertCommunityContactsLimit(1);
  await assertCommunityClientPortalLimit(1);

  const comms = syncLegacyContactFields([
    { type: "email", value: email, isPrimary: true },
    ...(fields.phone ? [{ type: "telephone", value: fields.phone, isPrimary: true }] : []),
  ]);
  const { rows } = await pool.query(
    `INSERT INTO v_b_contacts (nom, prenom, email, telephone, poste, statut, client_id, communications, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'actif', $6, $7::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     RETURNING id, nom, prenom, email, telephone, poste, statut, client_id, communications`,
    [
      fields.lastName,
      fields.firstName,
      comms.email,
      comms.telephone,
      fields.jobTitle || null,
      clientId,
      JSON.stringify(comms.communications),
    ],
  );
  const contact = rows[0];
  try {
    await addMembership(contact.id, { clientId, poste: fields.jobTitle || null });
    const portal = await createPortalUserForContact(contact, fields.password, {
      portalRole,
      email,
    });
    await logContactAction(contact.id, clientId, null, "portal_signup", { invitedBy });
    return { contact, portal };
  } catch (err) {
    // Pas de fiche orpheline si l'accès n'a pas pu être créé.
    await pool.query("DELETE FROM v_b_contacts WHERE id = $1", [contact.id]).catch(() => {});
    throw err;
  }
}

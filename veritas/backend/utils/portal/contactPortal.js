import bcrypt from "bcrypt";
import { randomUUID } from "crypto";
import { pool } from "../../database/db.js";
import { sendPortalInviteEmail } from "./portalInvite.js";
import {
  listMembershipsForContact,
  pickHomeClientId,
  contactBelongsToClient,
} from "../../services/clients/contactClientLinks.js";
import { normalizePortalTicketRole } from "./portalTicketRole.js";
import { ensurePortalTicketRoleSchema } from "../../services/schema/ensurePortalTicketRoleSchema.js";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Adresses e-mail déclarées sur la fiche contact (communications + legacy). */
function listContactEmails(contact) {
  const seen = new Set();
  const out = [];
  const push = (value) => {
    const email = String(value || "").trim();
    if (!email || !EMAIL_RE.test(email)) return;
    const key = email.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(email);
  };
  let communications = contact?.communications;
  if (typeof communications === "string") {
    try {
      communications = JSON.parse(communications);
    } catch {
      communications = [];
    }
  }
  if (Array.isArray(communications)) {
    const emails = communications
      .filter((entry) => entry && entry.type === "email")
      .slice()
      .sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
    emails.forEach((entry) => push(entry.value));
  }
  push(contact?.email);
  return out;
}

function resolvePortalEmailForContact(contact, requestedEmail = null) {
  const emails = listContactEmails(contact);
  if (!emails.length) {
    const err = new Error("A valid email address is required to activate the portal.");
    err.status = 400;
    throw err;
  }
  const requested = String(requestedEmail || "").trim();
  if (requested) {
    const match = emails.find((email) => email.toLowerCase() === requested.toLowerCase());
    if (!match) {
      const err = new Error("Selected email is not registered on this contact.");
      err.status = 400;
      throw err;
    }
    return match;
  }
  return emails[0];
}

function buildPortalUsername(contact) {
  const parts = [contact.prenom, contact.nom].filter(Boolean).map((s) => String(s).trim());
  if (parts.length) return parts.join(" ").slice(0, 50);
  const email = String(contact.email || "").split("@")[0];
  return email.slice(0, 50) || "Contact";
}
export async function getPortalUserByContactId(contactId) {
  await ensurePortalTicketRoleSchema();
  const { rows } = await pool.query(
    `SELECT id, email, username, role, client_id, contact_id, is_active,
            last_login_at, created_at, COALESCE(password_pending, false) AS password_pending,
            COALESCE(portal_role, 'user') AS portal_role
     FROM v_b_users
     WHERE contact_id = $1 AND role = 'client'
     LIMIT 1`,
    [contactId],
  );
  const row = rows[0] || null;
  if (!row) return null;
  return {
    ...row,
    portal_role: normalizePortalTicketRole(row.portal_role),
  };
}
export async function findPortalUserByEmail(email, excludeContactId = null) {
  const params = [email];
  let sql = `SELECT id, contact_id, role FROM v_b_users WHERE LOWER(email) = LOWER($1)`;
  if (excludeContactId) {
    params.push(excludeContactId);
    sql += ` AND (contact_id IS NULL OR contact_id <> $2)`;
  }
  const { rows } = await pool.query(sql, params);
  return rows[0] || null;
}
export async function createPortalUserForContact(
  contact,
  password,
  { passwordPending = false, portalRole = "user", email: requestedEmail = null } = {},
) {
  if (!contact?.id) throw new Error("Invalid contact");
  const memberships =
    Array.isArray(contact.clients) && contact.clients.length
      ? contact.clients
      : await listMembershipsForContact(contact.id);
  const homeClientId = await pickHomeClientId(contact.id, contact.client_id);
  if (!homeClientId && memberships.length === 0 && !contact.client_id) {
    throw new Error("The contact must be linked to a company.");
  }
  const resolvedClientId = homeClientId || Number(contact.client_id) || memberships[0]?.client_id;
  if (!resolvedClientId) throw new Error("The contact must be linked to a company.");
  const email = resolvePortalEmailForContact(contact, requestedEmail);
  const existing = await getPortalUserByContactId(contact.id);
  if (existing) throw new Error("A portal account already exists for this contact.");
  const emailTaken = await findPortalUserByEmail(email, contact.id);
  if (emailTaken) throw new Error("This email address is already used by another account.");
  await ensurePortalTicketRoleSchema();
  const hash = await bcrypt.hash(password, 12);
  const username = buildPortalUsername(contact);
  const contactActive = !String(contact.statut || "")
    .toLowerCase()
    .includes("inact");
  const role = normalizePortalTicketRole(portalRole);
  const { rows } = await pool.query(
    `INSERT INTO v_b_users (id, email, username, password_hash, role, client_id, contact_id, is_active, profile, password_pending, portal_role)
     VALUES ($1, $2, $3, $4, 'client', $5, $6, $7, NULL, $8, $9)
     RETURNING id, email, username, role, client_id, contact_id, is_active, last_login_at, created_at, password_pending, portal_role`,
    [
      randomUUID(),
      email,
      username,
      hash,
      resolvedClientId,
      contact.id,
      contactActive,
      Boolean(passwordPending),
      role,
    ],
  );
  const row = rows[0];
  return row
    ? {
        ...row,
        portal_role: normalizePortalTicketRole(row.portal_role),
      }
    : row;
}
export async function createPortalUserInviteForContact(
  contact,
  { portalRole = "user", sendEmail = false, email = null } = {},
) {
  const pendingPassword = `${randomUUID()}${randomUUID()}`;
  const portal = await createPortalUserForContact(contact, pendingPassword, {
    passwordPending: true,
    portalRole,
    email,
  });
  if (!sendEmail) return portal;
  const { rows } = await pool.query("SELECT password_hash FROM v_b_users WHERE id = $1", [
    portal.id,
  ]);
  const contactName = [contact.prenom, contact.nom].filter(Boolean).join(" ").trim() || null;
  const invite = await sendPortalInviteEmail({
    userId: portal.id,
    email: portal.email,
    contactName,
    passwordHash: rows[0]?.password_hash,
  });
  return { ...portal, invite };
}
export async function resendPortalInviteForContact(contactId) {
  const contact = await pool
    .query(
      `SELECT c.id, c.prenom, c.nom, c.email, u.id AS portal_user_id, u.email AS portal_email
     FROM v_b_contacts c
     JOIN v_b_users u ON u.contact_id = c.id AND u.role = 'client'
     WHERE c.id = $1`,
      [contactId],
    )
    .then((r) => r.rows[0]);
  if (!contact?.portal_user_id) throw new Error("No portal account exists for this contact.");
  const { rows } = await pool.query(
    `SELECT id, email, password_hash, COALESCE(password_pending, false) AS password_pending
     FROM v_b_users WHERE id = $1`,
    [contact.portal_user_id],
  );
  const portal = rows[0];
  if (!portal) throw new Error("No portal account exists for this contact.");
  if (!portal.password_pending) {
    throw new Error(
      "This account is already active. Use “Forgot password” on the client side if needed.",
    );
  }
  const contactName = [contact.prenom, contact.nom].filter(Boolean).join(" ").trim() || null;
  const invite = await sendPortalInviteEmail({
    userId: portal.id,
    email: portal.email,
    contactName,
    passwordHash: portal.password_hash,
  });
  return {
    id: portal.id,
    email: portal.email,
    invite,
  };
}
export async function syncPortalUserFromContact(contact, { syncEmailToPrimary = false } = {}) {
  const portal = await getPortalUserByContactId(contact.id);
  if (!portal) return null;
  const contactEmails = listContactEmails(contact);
  const primary = String(contact.email || "").trim();
  const currentPortalEmail = String(portal.email || "").trim();
  const portalStillValid = contactEmails.some(
    (email) => email.toLowerCase() === currentPortalEmail.toLowerCase(),
  );
  let nextEmail = currentPortalEmail;
  if (syncEmailToPrimary && primary && EMAIL_RE.test(primary)) {
    nextEmail = primary;
  } else if (!portalStillValid) {
    nextEmail =
      primary && EMAIL_RE.test(primary) ? primary : contactEmails[0] || currentPortalEmail;
  }
  if (
    nextEmail &&
    EMAIL_RE.test(nextEmail) &&
    nextEmail.toLowerCase() !== currentPortalEmail.toLowerCase()
  ) {
    const emailTaken = await findPortalUserByEmail(nextEmail, contact.id);
    if (emailTaken) throw new Error("This email address is already used by another account.");
  }
  const username = buildPortalUsername(contact);
  const contactInactive = String(contact.statut || "")
    .toLowerCase()
    .includes("inact");
  const isActive = contactInactive ? false : portal.is_active;
  // Keep active portal company if still a membership; otherwise rehome
  let nextClientId = portal.client_id;
  const stillMember = portal.client_id
    ? await contactBelongsToClient(contact.id, portal.client_id)
    : false;
  if (!stillMember) {
    nextClientId = await pickHomeClientId(contact.id, contact.client_id);
  }
  const { rows } = await pool.query(
    `UPDATE v_b_users
     SET email = COALESCE(NULLIF($1, ''), email),
         username = $2,
         client_id = COALESCE($3, client_id),
         is_active = $4
     WHERE id = $5
     RETURNING id, email, username, role, client_id, contact_id, is_active, last_login_at, created_at`,
    [nextEmail, username, nextClientId, isActive, portal.id],
  );
  return rows[0] || null;
}

export async function setPortalLoginEmail(contactId, requestedEmail) {
  const portal = await getPortalUserByContactId(contactId);
  if (!portal) throw new Error("No portal account exists for this contact.");
  const { rows: contactRows } = await pool.query(
    `SELECT id, email, COALESCE(communications, '[]'::jsonb) AS communications
     FROM v_b_contacts WHERE id = $1`,
    [contactId],
  );
  const contact = contactRows[0];
  if (!contact) throw new Error("Contact not found.");
  const email = resolvePortalEmailForContact(contact, requestedEmail);
  if (email.toLowerCase() === String(portal.email || "").toLowerCase()) {
    return portal;
  }
  const emailTaken = await findPortalUserByEmail(email, contactId);
  if (emailTaken) throw new Error("This email address is already used by another account.");
  const { rows } = await pool.query(
    `UPDATE v_b_users
     SET email = $1
     WHERE id = $2 AND role = 'client'
     RETURNING id, email, username, role, client_id, contact_id, is_active, last_login_at, created_at, password_pending, portal_role`,
    [email, portal.id],
  );
  const row = rows[0];
  if (!row) throw new Error("No portal account exists for this contact.");
  return {
    ...row,
    portal_role: normalizePortalTicketRole(row.portal_role),
  };
}

export async function switchPortalCompany(userId, contactId, clientId) {
  const targetClientId = Number(clientId);
  if (!Number.isInteger(targetClientId) || targetClientId <= 0) {
    throw new Error("Invalid company.");
  }
  const ok = await contactBelongsToClient(contactId, targetClientId);
  if (!ok) throw new Error("This company is not linked to your contact.");
  const { rows } = await pool.query(
    `UPDATE v_b_users
     SET client_id = $1
     WHERE id = $2 AND role = 'client' AND contact_id = $3
     RETURNING id, email, username, role, client_id, contact_id, is_active, last_login_at, created_at`,
    [targetClientId, userId, contactId],
  );
  if (!rows[0]) throw new Error("Portal account not found.");
  return rows[0];
}

export async function listPortalCompaniesForContact(contactId) {
  return listMembershipsForContact(contactId);
}
export async function setPortalActive(contactId, active) {
  const { rows } = await pool.query(
    `UPDATE v_b_users
     SET is_active = $1
     WHERE contact_id = $2 AND role = 'client'
     RETURNING id, email, username, role, client_id, contact_id, is_active, last_login_at, created_at, portal_role`,
    [Boolean(active), contactId],
  );
  if (!rows[0]) throw new Error("No portal account exists for this contact.");
  return {
    ...rows[0],
    portal_role: normalizePortalTicketRole(rows[0].portal_role),
  };
}
export async function setPortalTicketRole(contactId, portalRole) {
  await ensurePortalTicketRoleSchema();
  const role = normalizePortalTicketRole(portalRole);
  const { rows } = await pool.query(
    `UPDATE v_b_users
     SET portal_role = $1
     WHERE contact_id = $2 AND role = 'client'
     RETURNING id, email, username, role, client_id, contact_id, is_active, last_login_at, created_at, portal_role`,
    [role, contactId],
  );
  if (!rows[0]) throw new Error("No portal account exists for this contact.");
  return {
    ...rows[0],
    portal_role: normalizePortalTicketRole(rows[0].portal_role),
  };
}
export async function deletePortalUserForContact(contactId) {
  const { rowCount } = await pool.query(
    `DELETE FROM v_b_users WHERE contact_id = $1 AND role = 'client'`,
    [contactId],
  );
  return rowCount > 0;
}
export async function resetPortalPassword(contactId, newPassword) {
  const hash = await bcrypt.hash(newPassword, 12);
  const { rows } = await pool.query(
    `UPDATE v_b_users SET password_hash = $1, password_pending = false
     WHERE contact_id = $2 AND role = 'client'
     RETURNING id`,
    [hash, contactId],
  );
  if (!rows[0]) throw new Error("No portal account exists for this contact.");
  return true;
}
export const PORTAL_USER_SELECT = `
  u.id AS portal_user_id,
  u.is_active AS portal_active,
  u.last_login_at AS portal_last_login,
  u.email AS portal_email,
  COALESCE(u.password_pending, false) AS portal_pending,
  COALESCE(u.portal_role, 'user') AS portal_role
`;
export const PORTAL_USER_JOIN = `
  LEFT JOIN v_b_users u ON u.contact_id = cts.id AND u.role = 'client'
`;

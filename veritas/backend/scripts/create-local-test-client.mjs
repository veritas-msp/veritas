/**
 * Crée (ou réinitialise) un compte du portail client de test sur la base LOCALE, pour les
 * vérifications visuelles automatisées du portail. Rattaché au premier contact de
 * l'entreprise donnée, avec le rôle « supervisor » (voit tous les tickets de l'entreprise).
 * Le mot de passe est généré aléatoirement et écrit dans e2e/.auth/local-client.json
 * (ignoré par git), jamais affiché.
 *
 *   node scripts/create-local-test-client.mjs <clientId> [email]
 *
 * Refuse de tourner si la base n'est pas locale.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcrypt";
import { closeDBConnections, initDBConnection, pool } from "../database/db.js";

const OUT_FILE = path.resolve(import.meta.dirname, "..", "..", "e2e", ".auth", "local-client.json");

function randomPassword() {
  return `Vc${crypto.randomBytes(18).toString("base64url")}7!`;
}

async function main() {
  const host = String(process.env.DB_HOST || process.env.PGHOST || "localhost").toLowerCase();
  if (!["localhost", "127.0.0.1", "::1", "db", "postgres"].includes(host)) {
    throw new Error(`Base non locale (${host}) : refus.`);
  }
  const clientId = Number(process.argv[2]);
  if (!Number.isInteger(clientId) || clientId <= 0) throw new Error("clientId requis.");
  await initDBConnection();
  const email = String(process.argv[3] || "claude-client@veritas.test")
    .trim()
    .toLowerCase();

  const contact = await pool.query(
    `SELECT id FROM v_b_contacts WHERE client_id = $1 ORDER BY id LIMIT 1`,
    [clientId],
  );
  const contactId = contact.rows[0]?.id;
  if (!contactId) throw new Error(`Aucun contact pour l'entreprise ${clientId}.`);

  const password = randomPassword();
  const hash = await bcrypt.hash(password, 10);
  const existing = await pool.query("SELECT id FROM v_b_users WHERE LOWER(email) = $1", [email]);
  let userId = existing.rows[0]?.id;
  if (userId) {
    await pool.query(
      `UPDATE v_b_users SET password_hash = $1, role = 'client', is_active = true,
              client_id = $2, contact_id = $3, portal_role = 'supervisor',
              mfa_enabled = false, mfa_secret = NULL, password_pending = false
        WHERE id = $4`,
      [hash, clientId, contactId, userId],
    );
  } else {
    userId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO v_b_users (id, email, username, password_hash, role, client_id, contact_id,
                              is_active, password_pending, portal_role)
       VALUES ($1, $2, 'Client (tests)', $3, 'client', $4, $5, true, false, 'supervisor')`,
      [userId, email, hash, clientId, contactId],
    );
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, `${JSON.stringify({ email, password, clientId }, null, 2)}\n`);
  console.log(`Compte client ${existing.rows.length ? "réinitialisé" : "créé"} : ${email}`);
  console.log(`Identifiants écrits dans ${OUT_FILE}`);
}

main()
  .catch((err) => {
    console.error(err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => closeDBConnections());

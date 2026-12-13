/**
 * Crée (ou réinitialise) un compte administrateur de test sur la base LOCALE, pour les
 * vérifications visuelles automatisées. Le mot de passe est généré aléatoirement et
 * écrit dans e2e/.auth/local-admin.json (ignoré par git), jamais affiché.
 *
 *   node scripts/create-local-test-admin.mjs [email]
 *
 * Refuse de tourner si la base n'est pas locale.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcrypt";
import { closeDBConnections, initDBConnection, pool } from "../database/db.js";
import { SUPER_ADMIN_PROFILE_NAME } from "../config/permissionPresets.js";
import { replaceUserProfiles } from "../utils/auth/userProfiles.js";

const OUT_FILE = path.resolve(import.meta.dirname, "..", "..", "e2e", ".auth", "local-admin.json");

function randomPassword() {
  // Majuscule, minuscule, chiffre et caractère spécial garantis (politique de mot de passe).
  return `Va${crypto.randomBytes(18).toString("base64url")}7!`;
}

async function main() {
  const host = String(process.env.DB_HOST || process.env.PGHOST || "localhost").toLowerCase();
  if (!["localhost", "127.0.0.1", "::1", "db", "postgres"].includes(host)) {
    throw new Error(`Base non locale (${host}) : refus.`);
  }
  await initDBConnection();
  const email = String(process.argv[2] || "claude-admin@veritas.test")
    .trim()
    .toLowerCase();
  const password = randomPassword();
  const hash = await bcrypt.hash(password, 10);

  const existing = await pool.query("SELECT id FROM v_b_users WHERE LOWER(email) = $1", [email]);
  let userId = existing.rows[0]?.id;
  if (userId) {
    await pool.query(
      `UPDATE v_b_users SET password_hash = $1, role = 'admin', is_active = true,
              mfa_enabled = false, mfa_secret = NULL, password_pending = false
        WHERE id = $2`,
      [hash, userId],
    );
  } else {
    userId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO v_b_users (id, email, username, profile, password_hash, is_active, role)
       VALUES ($1, $2, 'Claude (tests)', $3, $4, true, 'admin')`,
      [userId, email, SUPER_ADMIN_PROFILE_NAME, hash],
    );
  }
  await replaceUserProfiles(userId, [SUPER_ADMIN_PROFILE_NAME], SUPER_ADMIN_PROFILE_NAME);

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, `${JSON.stringify({ email, password }, null, 2)}\n`);
  console.log(`Compte ${existing.rows.length ? "réinitialisé" : "créé"} : ${email}`);
  console.log(`Identifiants écrits dans ${OUT_FILE}`);
}

main()
  .catch((err) => {
    console.error(err?.message || err);
    process.exitCode = 1;
  })
  .finally(() => closeDBConnections());

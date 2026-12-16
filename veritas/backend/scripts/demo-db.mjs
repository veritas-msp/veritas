#!/usr/bin/env node
/**
 * Base de démonstration SÉPARÉE (« veritas_demo » par défaut) pour les captures d'écran et
 * les démos : mêmes identifiants PostgreSQL que backend/.env, autre nom de base, donc aucune
 * donnée réelle à l'écran. Refuse de tourner si le serveur PostgreSQL n'est pas local.
 *
 *   node scripts/demo-db.mjs init                  crée la base, installe le schéma (comme /setup)
 *                                                  et un compte administrateur de démo
 *   node scripts/demo-db.mjs run <script> [args]   lance un script du backend sur cette base
 *   node scripts/demo-db.mjs run server.js         démarre le backend sur cette base
 *
 * Données de démo, dans l'ordre :
 *   node scripts/demo-db.mjs init
 *   node scripts/demo-db.mjs run scripts/seed-demo-data.mjs --reset
 *   node scripts/demo-db.mjs run scripts/seed-demo-showcase.mjs
 *
 * DEMO_DB_NAME change le nom de la base. Le mot de passe de l'administrateur de démo est
 * généré aléatoirement et écrit dans e2e/.auth/demo-admin.json (ignoré par git), jamais affiché.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const BACKEND_DIR = path.resolve(import.meta.dirname, "..");
const AUTH_DIR = path.resolve(BACKEND_DIR, "..", "e2e", ".auth");
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db", "postgres"]);
export const DEMO_ADMIN = {
  email: "camille.laurent@msp-demo.test",
  username: "Camille Laurent",
  file: path.join(AUTH_DIR, "demo-admin.json"),
};

function demoDatabaseUrl() {
  const envFile = path.join(BACKEND_DIR, ".env");
  const fromFile = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {};
  const base = process.env.DATABASE_URL || fromFile.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL introuvable (backend/.env).");
  const url = new URL(base);
  if (!LOCAL_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error(`Serveur PostgreSQL non local (${url.hostname}) : refus.`);
  }
  const name = String(process.env.DEMO_DB_NAME || "veritas_demo").trim();
  if (!/^[a-z][a-z0-9_]{2,62}$/.test(name)) throw new Error(`Nom de base invalide : ${name}`);
  if (url.pathname.replace(/^\//, "") === name && !process.env.VERITAS_DEMO_DB) {
    throw new Error("backend/.env pointe déjà sur la base de démo : rien à substituer.");
  }
  url.pathname = `/${name}`;
  return { url, name };
}

const { url: DEMO_URL, name: DEMO_NAME } = demoDatabaseUrl();
// dotenv ne remplace pas une variable déjà définie : tout le backend suit cette base.
process.env.DATABASE_URL = DEMO_URL.toString();
process.env.VERITAS_DEMO_DB = DEMO_NAME;

async function createDatabaseIfMissing() {
  const adminUrl = new URL(DEMO_URL);
  adminUrl.pathname = "/postgres";
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [
      DEMO_NAME,
    ]);
    if (rowCount) return false;
    await client.query(`CREATE DATABASE "${DEMO_NAME}"`);
    return true;
  } finally {
    await client.end();
  }
}

function randomPassword() {
  // Majuscule, minuscule, chiffre et caractère spécial garantis (politique de mot de passe).
  return `Vd${crypto.randomBytes(18).toString("base64url")}7!`;
}

async function init() {
  const created = await createDatabaseIfMissing();
  console.log(created ? `Base ${DEMO_NAME} créée.` : `Base ${DEMO_NAME} déjà présente.`);

  const { pool, initDBConnection, closeDBConnections } = await import("../database/db.js");
  const { runPendingMigrations } = await import("../utils/schema/runMigrations.js");
  const { runPostSetupSchemaMigrations } =
    await import("../services/schema/runPostSetupSchemaMigrations.js");
  const { saveDatabaseSettings } = await import("../utils/schema/databaseConfigStore.js");
  const { persistSetupCompletion } = await import("../utils/platform/setupState.js");
  try {
    const migrations = await runPendingMigrations();
    console.log(`Schéma de référence : ${migrations.executed.length} étape(s) appliquée(s).`);
    await saveDatabaseSettings({
      db_host: DEMO_URL.hostname,
      db_port: DEMO_URL.port || "5432",
      db_user: decodeURIComponent(DEMO_URL.username),
      db_password: decodeURIComponent(DEMO_URL.password),
      db_name: DEMO_NAME,
    });
    await initDBConnection();
    await runPostSetupSchemaMigrations();
    // Les autres tables sont créées à la première visite de leur page : on les crée d'avance.
    const schemaDir = path.join(BACKEND_DIR, "services", "schema");
    let lazy = 0;
    for (const file of fs
      .readdirSync(schemaDir)
      .filter((f) => f.endsWith(".js"))
      .sort()) {
      const mod = await import(pathToFileURL(path.join(schemaDir, file)).href);
      for (const [name, fn] of Object.entries(mod)) {
        if (typeof fn !== "function" || !/^ensure\w*Schema$/.test(name)) continue;
        await fn();
        lazy += 1;
      }
    }
    console.log(`Migrations post-installation appliquées (${lazy} schémas vérifiés).`);

    const bcrypt = (await import("bcrypt")).default;
    const { SUPER_ADMIN_PROFILE_NAME } = await import("../config/permissionPresets.js");
    const { replaceUserProfiles } = await import("../utils/auth/userProfiles.js");
    const password = randomPassword();
    const hash = await bcrypt.hash(password, 10);
    const existing = await pool.query("SELECT id FROM v_b_users WHERE LOWER(email) = $1", [
      DEMO_ADMIN.email,
    ]);
    let userId = existing.rows[0]?.id;
    if (userId) {
      await pool.query(
        `UPDATE v_b_users SET password_hash = $1, role = 'admin', is_active = true,
                mfa_enabled = false, mfa_secret = NULL, password_pending = false, username = $3
          WHERE id = $2`,
        [hash, userId, DEMO_ADMIN.username],
      );
    } else {
      userId = crypto.randomUUID();
      await pool.query(
        `INSERT INTO v_b_users (id, email, username, profile, password_hash, is_active, role)
         VALUES ($1, $2, $3, $4, $5, true, 'admin')`,
        [userId, DEMO_ADMIN.email, DEMO_ADMIN.username, SUPER_ADMIN_PROFILE_NAME, hash],
      );
    }
    await replaceUserProfiles(userId, [SUPER_ADMIN_PROFILE_NAME], SUPER_ADMIN_PROFILE_NAME);
    await persistSetupCompletion();
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    fs.writeFileSync(
      DEMO_ADMIN.file,
      `${JSON.stringify({ email: DEMO_ADMIN.email, password }, null, 2)}\n`,
    );
    console.log(
      `Administrateur de démo : ${DEMO_ADMIN.email} (identifiants dans ${DEMO_ADMIN.file})`,
    );
  } finally {
    await closeDBConnections();
  }
}

async function run(target, args) {
  if (!target) throw new Error("Indiquez le script à lancer, ex. : run server.js");
  const file = path.resolve(BACKEND_DIR, target);
  if (!file.startsWith(BACKEND_DIR + path.sep) || !fs.existsSync(file)) {
    throw new Error(`Script introuvable dans le backend : ${target}`);
  }
  // Le script lancé lit ses arguments comme s'il avait été appelé directement.
  process.argv = [process.argv[0], file, ...args];
  if (path.basename(file) === "server.js") process.chdir(BACKEND_DIR);
  await import(pathToFileURL(file).href);
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] || "").href;
if (isMain) {
  const [command, target, ...rest] = process.argv.slice(2);
  const task =
    command === "init"
      ? init()
      : command === "run"
        ? run(target, rest)
        : Promise.reject(new Error("Usage : node scripts/demo-db.mjs init | run <script> [args]"));
  task.catch((err) => {
    console.error(err?.stack || err?.message || err);
    process.exitCode = 1;
  });
}

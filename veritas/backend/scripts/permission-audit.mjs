/**
 * Permission audit against a running local backend (default http://localhost:3001).
 *
 *  1. Creates a test admin directly in the database (role admin, profile Super Admin).
 *  2. As that admin, uses the real admin API to create test profiles (page access +
 *     permission matrix) and test collaborators assigned to them.
 *  3. Logs in as each collaborator and calls every API route, recording the status.
 *  4. Writes a JSON report and prints routes a profile can reach without the right.
 *
 * Test accounts use @veritas.test addresses and random passwords, saved to
 * .permission-test-accounts.json (gitignored) so they can be used in the UI too.
 * Never run this against a production database.
 *
 * Usage: node scripts/permission-audit.mjs [--mutations] [--base http://localhost:3001]
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";
import { pool } from "../database/db.js";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const BASE = args.includes("--base") ? args[args.indexOf("--base") + 1] : "http://localhost:3001";
const RUN_MUTATIONS = args.includes("--mutations");
const ACCOUNTS_FILE = path.join(backendDir, ".permission-test-accounts.json");
const REPORT_FILE = path.join(backendDir, "reports", "permission-audit.json");

if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error("Refusing to run against a non-local backend:", BASE);
  process.exit(1);
}

const PAGE_FLAGS = [
  "monitoring_enabled",
  "infrastructure_enabled",
  "cybersecurite_enabled",
  "campaigns_enabled",
  "planning_enabled",
  "service_enabled",
  "prestataire_enabled",
  "configurateur_enabled",
  "tickets_enabled",
  "sales_enabled",
  "projects_enabled",
  "dashboard_enabled",
  "documents_enabled",
  "equipment_inventory_enabled",
  "knowledge_base_enabled",
  "administration_enabled",
];

/** Test profiles created through the admin API. `permissions: null` keeps the preset. */
const TEST_PROFILES = [
  {
    name: "Test Aucun droit",
    label: "Profil de test : aucune page, aucune permission.",
    pages: [],
    permissions: [],
  },
  {
    name: "Test Tickets",
    label: "Profil de test : support uniquement (voir, créer, répondre).",
    pages: ["tickets_enabled"],
    permissions: ["tickets.view", "tickets.create", "tickets_detail.public_reply"],
  },
];

const TEST_USERS = [
  { key: "zero", email: "perm-zero@veritas.test", profile: "Test Aucun droit" },
  { key: "tickets", email: "perm-tickets@veritas.test", profile: "Test Tickets" },
  { key: "lecture", email: "perm-lecture@veritas.test", profile: "Lecture" },
  { key: "agent", email: "perm-agent@veritas.test", profile: "Agent" },
];

const ADMIN = { key: "admin", email: "perm-admin@veritas.test", profile: "Super Admin" };

function loadAccounts() {
  try {
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
  } catch {
    return {};
  }
}
const accounts = loadAccounts();
function passwordFor(email) {
  accounts[email] ??= `Pa!${crypto.randomBytes(12).toString("base64url")}9`;
  return accounts[email];
}

async function http(method, url, { cookie, body } = {}) {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
  });
  let data = null;
  const text = await res.text();
  try {
    data = JSON.parse(text);
  } catch {
    data = text.slice(0, 200);
  }
  return { status: res.status, data, setCookie: res.headers.get("set-cookie") };
}

async function login(email) {
  const res = await http("POST", "/api/auth/login", {
    body: { email, password: passwordFor(email) },
  });
  const token = res.setCookie?.match(/(?:^|,\s*)token=([^;]+)/)?.[1];
  if (res.status !== 200 || !token) {
    throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.data)}`);
  }
  return `token=${token}`;
}

async function ensureAdmin() {
  const hash = await bcrypt.hash(passwordFor(ADMIN.email), 10);
  const { rows } = await pool.query(`SELECT id FROM v_b_users WHERE email = $1`, [ADMIN.email]);
  if (rows[0]) {
    await pool.query(
      `UPDATE v_b_users SET password_hash = $1, role = 'admin', profile = $2, is_active = TRUE,
              mfa_enabled = FALSE, mfa_secret = NULL WHERE id = $3`,
      [hash, ADMIN.profile, rows[0].id],
    );
  } else {
    await pool.query(
      `INSERT INTO v_b_users (id, username, email, password_hash, role, profile, is_active)
       VALUES (gen_random_uuid(), 'perm-admin', $1, $2, 'admin', $3, TRUE)`,
      [ADMIN.email, hash, ADMIN.profile],
    );
  }
}

async function setupProfilesAndUsers(adminCookie) {
  const log = [];
  for (const profile of TEST_PROFILES) {
    const flags = Object.fromEntries(PAGE_FLAGS.map((f) => [f, profile.pages.includes(f)]));
    const existing = await http("GET", `/api/profiles/${encodeURIComponent(profile.name)}`, {
      cookie: adminCookie,
    });
    const res =
      existing.status === 200
        ? await http("PATCH", `/api/profiles/${encodeURIComponent(profile.name)}`, {
            cookie: adminCookie,
            body: { label: profile.label, ...flags },
          })
        : await http("POST", "/api/profiles", {
            cookie: adminCookie,
            body: { name: profile.name, label: profile.label, ...flags },
          });
    log.push(`profil ${profile.name}: ${existing.status === 200 ? "PATCH" : "POST"} ${res.status}`);
    const perms = await http(
      "PUT",
      `/api/permissions/profiles/${encodeURIComponent(profile.name)}`,
      {
        cookie: adminCookie,
        body: { permissions: Object.fromEntries(profile.permissions.map((k) => [k, true])) },
      },
    );
    log.push(`permissions ${profile.name}: PUT ${perms.status}`);
  }
  const list = await http("GET", "/api/users", { cookie: adminCookie });
  const users = Array.isArray(list.data) ? list.data : list.data?.users || [];
  for (const user of TEST_USERS) {
    const found = users.find((u) => u.email === user.email);
    if (found) {
      const res = await http("PATCH", `/api/users/${found.id}`, {
        cookie: adminCookie,
        body: {
          profile: user.profile,
          profiles: [user.profile],
          is_active: true,
          role: "utilisateur",
        },
      });
      // Reset the password directly so the stored test password always matches.
      const hash = await bcrypt.hash(passwordFor(user.email), 10);
      await pool.query(
        `UPDATE v_b_users SET password_hash = $1, mfa_enabled = FALSE WHERE id = $2`,
        [hash, found.id],
      );
      log.push(`utilisateur ${user.email}: PATCH ${res.status}`);
    } else {
      const res = await http("POST", "/api/users", {
        cookie: adminCookie,
        body: {
          email: user.email,
          username: user.email.split("@")[0],
          password: passwordFor(user.email),
          profile: user.profile,
          is_active: true,
        },
      });
      log.push(
        `utilisateur ${user.email}: POST ${res.status} ${res.status >= 300 ? JSON.stringify(res.data) : ""}`,
      );
    }
  }
  return log;
}

const SAMPLE_UUID = "00000000-0000-4000-8000-000000000000";
function fillParams(routePath) {
  return routePath.replace(/:(\w+)\??/g, (_, name) =>
    /id$|Id$|uuid/i.test(name) ? SAMPLE_UUID : "test",
  );
}

// Endpoints every signed-in collaborator may legitimately call (own account, app shell).
const SELF_SERVICE = [
  /^\/api\/auth\//,
  /^\/api\/users\/me(\/|$)/,
  /^\/api\/user-settings(\/|$)/,
  /^\/api\/permissions\/me$/,
  /^\/api\/edition$/,
  /^\/api\/setup\/status$/,
  /^\/api\/general-settings$/,
  /^\/api\/login-branding$/,
  /^\/api\/maintenance\/status$/,
  /^\/api\/notifications(\/|$)/,
  /^\/api\/public\//,
  /^\/api\/client-portal\//, // portal routes reject agent tokens themselves
];
const SKIP_ALWAYS = [/\/logout$/, /^\/api\/setup\//, /\/me\/active-profile$/];

async function main() {
  const routes = JSON.parse(
    execFileSync(process.execPath, [path.join(backendDir, "scripts", "list-routes.mjs")], {
      cwd: backendDir,
      maxBuffer: 50 * 1024 * 1024,
    }).toString(),
  );

  await ensureAdmin();
  const adminCookie = await login(ADMIN.email);
  const setupLog = await setupProfilesAndUsers(adminCookie);
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));

  const sessions = { admin: adminCookie };
  for (const user of TEST_USERS) sessions[user.key] = await login(user.email);

  const permsByUser = {};
  for (const [key, cookie] of Object.entries(sessions)) {
    const me = await http("GET", "/api/permissions/me", { cookie });
    permsByUser[key] = me.data?.permissions || [];
  }

  const results = [];
  let done = 0;
  for (const route of routes) {
    if (++done % 50 === 0) console.error(`… ${done}/${routes.length}`);
    if (SKIP_ALWAYS.some((re) => re.test(route.path))) continue;
    const isRead = route.method === "GET";
    if (!isRead && !RUN_MUTATIONS) continue;
    const url = fillParams(route.path);
    const row = { method: route.method, path: route.path, status: {} };
    for (const [key, cookie] of Object.entries(sessions)) {
      // Mutations only run for the no-permission profile: a guarded route answers 403
      // before touching anything, an unguarded one hits a nonexistent id.
      if (!isRead && key !== "zero") continue;
      try {
        row.status[key] = (
          await http(route.method, url, { cookie, body: isRead ? undefined : {} })
        ).status;
      } catch (err) {
        row.status[key] = `ERR ${err.message}`;
      }
    }
    results.push(row);
  }

  const denied = (s) => s === 401 || s === 403 || s === 402;
  const leaks = results.filter(
    (r) => !denied(r.status.zero) && !SELF_SERVICE.some((re) => re.test(r.path)),
  );
  fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
  fs.writeFileSync(
    REPORT_FILE,
    JSON.stringify({ base: BASE, setupLog, permsByUser, results, leaks }, null, 1),
  );

  console.log(setupLog.join("\n"));
  for (const [key, perms] of Object.entries(permsByUser))
    console.log(`permissions ${key}: ${perms.length}`);
  console.log(
    `\n${results.length} routes testées, ${leaks.length} accessibles au profil « aucun droit » :`,
  );
  for (const r of leaks)
    console.log(`  ${String(r.status.zero).padEnd(4)} ${r.method.padEnd(6)} ${r.path}`);
  // Compare with a previous run: access a profile had before and lost now.
  const baselineFile = REPORT_FILE.replace(/\.json$/, ".baseline.json");
  if (fs.existsSync(baselineFile)) {
    const before = JSON.parse(fs.readFileSync(baselineFile, "utf8"));
    const prev = new Map(before.results.map((r) => [`${r.method} ${r.path}`, r.status]));
    const ok = (s) => typeof s === "number" && s < 400;
    console.log(`\nAccès perdus depuis ${path.basename(baselineFile)} :`);
    for (const r of results) {
      const old = prev.get(`${r.method} ${r.path}`);
      if (!old) continue;
      const lost = Object.keys(r.status).filter((k) => ok(old[k]) && denied(r.status[k]));
      if (lost.length) console.log(`  ${r.method.padEnd(6)} ${r.path}  ← ${lost.join(", ")}`);
    }
  }
  console.log(`\nRapport : ${path.relative(backendDir, REPORT_FILE)}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end().then(() => process.exit()));

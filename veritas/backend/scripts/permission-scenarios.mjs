/**
 * Targeted permission scenarios against a running local backend (run
 * scripts/permission-audit.mjs first: it creates the test profiles and accounts).
 * Every change it makes is undone at the end. Exits 1 if a scenario fails.
 *
 * Usage: node scripts/permission-scenarios.mjs [--base http://localhost:3001]
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import bcrypt from "bcrypt";
import { fileURLToPath } from "url";
import { pool } from "../database/db.js";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const BASE = args.includes("--base") ? args[args.indexOf("--base") + 1] : "http://localhost:3001";
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error("Refusing to run against a non-local backend:", BASE);
  process.exit(1);
}
const ACCOUNTS_FILE = path.join(backendDir, ".permission-test-accounts.json");
const accounts = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));

async function http(method, url, { cookie, body } = {}) {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text.slice(0, 200);
  }
  return { status: res.status, data, setCookie: res.headers.get("set-cookie") };
}
async function login(email) {
  const res = await http("POST", "/api/auth/login", { body: { email, password: accounts[email] } });
  const token = res.setCookie?.match(/(?:^|,\s*)token=([^;]+)/)?.[1];
  if (!token) throw new Error(`Login failed for ${email}: ${res.status}`);
  return `token=${token}`;
}
async function userId(email) {
  const { rows } = await pool.query(`SELECT id FROM v_b_users WHERE email = $1`, [email]);
  return rows[0]?.id;
}
async function ensureUser(email, profile) {
  accounts[email] ??= `Pa!${crypto.randomBytes(12).toString("base64url")}9`;
  const hash = await bcrypt.hash(accounts[email], 10);
  const id = await userId(email);
  if (id) {
    await pool.query(
      `UPDATE v_b_users SET password_hash = $1, role = 'utilisateur', profile = $2, is_active = TRUE,
              mfa_enabled = FALSE WHERE id = $3`,
      [hash, profile, id],
    );
  } else {
    await pool.query(
      `INSERT INTO v_b_users (id, username, email, password_hash, role, profile, is_active)
       VALUES (gen_random_uuid(), $1, $2, $3, 'utilisateur', $4, TRUE)`,
      [email.split("@")[0], email, hash, profile],
    );
  }
  await pool.query(`DELETE FROM v_b_user_profiles WHERE user_id = $1`, [await userId(email)]);
  await pool.query(`INSERT INTO v_b_user_profiles (user_id, profile_name) VALUES ($1, $2)`, [
    await userId(email),
    profile,
  ]);
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));
}

const results = [];
function expect(name, actual, expected) {
  const ok = Array.isArray(expected) ? expected.includes(actual) : actual === expected;
  results.push({ name, ok, actual, expected });
  console.log(`${ok ? "OK  " : "FAIL"} ${name} → ${actual}${ok ? "" : ` (attendu ${expected})`}`);
}
// The backend caches matrices for up to 60 s; profile routes invalidate it, but direct
// DB edits below do not, so they go through the API.

async function main() {
  const admin = await login("perm-admin@veritas.test");
  const zero = await login("perm-zero@veritas.test");
  const tickets = await login("perm-tickets@veritas.test");
  const zeroId = await userId("perm-zero@veritas.test");
  const adminId = await userId("perm-admin@veritas.test");

  // 1. Nobody grants themself access by editing their own account.
  for (const body of [
    { profile: "Super Admin" },
    { role: "admin" },
    { profile: "Agent" },
    { profiles: ["Agent"] },
  ]) {
    const r = await http("PATCH", `/api/users/${zeroId}`, { cookie: zero, body });
    expect(`auto-modification ${JSON.stringify(body)}`, r.status, 403);
  }
  expect(
    "modifier son propre nom reste permis",
    (await http("PATCH", `/api/users/${zeroId}`, { cookie: zero, body: { username: "perm-zero" } }))
      .status,
    200,
  );

  // 2. A user manager (admin_panel.users only) cannot take over an administrator.
  await http("POST", "/api/profiles", {
    cookie: admin,
    body: {
      name: "Test Gestion utilisateurs",
      label: "Profil de test",
      administration_enabled: true,
    },
  });
  await http("PATCH", `/api/profiles/${encodeURIComponent("Test Gestion utilisateurs")}`, {
    cookie: admin,
    body: { administration_enabled: true },
  });
  await http(
    "PUT",
    `/api/permissions/profiles/${encodeURIComponent("Test Gestion utilisateurs")}`,
    {
      cookie: admin,
      body: { permissions: { "admin_panel.users": true } },
    },
  );
  await ensureUser("perm-manager@veritas.test", "Test Gestion utilisateurs");
  const manager = await login("perm-manager@veritas.test");
  expect(
    "gestionnaire : liste des collaborateurs",
    (await http("GET", "/api/users", { cookie: manager })).status,
    200,
  );
  expect(
    "gestionnaire : changer le mot de passe d'un admin",
    (
      await http("PATCH", `/api/users/${adminId}/password`, {
        cookie: manager,
        body: { newPassword: "x".repeat(12) },
      })
    ).status,
    403,
  );
  expect(
    "gestionnaire : changer l'email d'un admin",
    (
      await http("PATCH", `/api/users/${adminId}/email`, {
        cookie: manager,
        body: { email: "pirate@veritas.test" },
      })
    ).status,
    403,
  );
  expect(
    "gestionnaire : supprimer un admin",
    (await http("DELETE", `/api/users/${adminId}`, { cookie: manager })).status,
    403,
  );
  expect(
    "gestionnaire : donner le profil Super Admin",
    (
      await http("PATCH", `/api/users/${zeroId}`, {
        cookie: manager,
        body: { profile: "Super Admin" },
      })
    ).status,
    403,
  );
  expect(
    "gestionnaire : changer le profil d'un collaborateur",
    (
      await http("PATCH", `/api/users/${zeroId}`, {
        cookie: manager,
        body: { profiles: ["Test Tickets"], profile: "Test Tickets" },
      })
    ).status,
    200,
  );
  await http("PATCH", `/api/users/${zeroId}`, {
    cookie: admin,
    body: { profiles: ["Test Aucun droit"], profile: "Test Aucun droit" },
  });
  expect(
    "gestionnaire : voir les profils de permissions",
    (await http("GET", "/api/permissions/matrix", { cookie: manager })).status,
    403,
  );
  expect(
    "gestionnaire : appliquer une config base de données",
    (await http("POST", "/api/db-apply", { cookie: manager, body: {} })).status,
    403,
  );

  // 3. Page access bounds the matrix, and turning a page back on restores the rights.
  const name = encodeURIComponent("Test Tickets");
  expect(
    "Tickets : liste des tickets",
    (await http("GET", "/api/tickets/categories", { cookie: tickets })).status,
    200,
  );
  await http("PATCH", `/api/profiles/${name}`, { cookie: admin, body: { tickets_enabled: false } });
  const off = await http("GET", "/api/permissions/me", { cookie: tickets });
  expect("Tickets, page désactivée : droits effectifs", off.data?.permissions?.length, 0);
  expect(
    "Tickets, page désactivée : API tickets",
    (await http("GET", "/api/tickets/categories", { cookie: tickets })).status,
    403,
  );
  await http("PATCH", `/api/profiles/${name}`, { cookie: admin, body: { tickets_enabled: true } });
  const on = await http("GET", "/api/permissions/me", { cookie: tickets });
  expect(
    "Tickets, page réactivée : droits restaurés",
    (on.data?.permissions || []).sort().join(","),
    "tickets.create,tickets.view,tickets_detail.public_reply",
  );

  // 4. An "Administrateur" profile follows its matrix (only Super Admin bypasses it).
  await ensureUser("perm-administrateur@veritas.test", "Administrateur");
  const administrateur = await login("perm-administrateur@veritas.test");
  const before = await http("GET", `/api/permissions/profiles/Administrateur`, { cookie: admin });
  const saved = before.data?.permissions || {};
  expect(
    "Administrateur : liste des collaborateurs",
    (await http("GET", "/api/users", { cookie: administrateur })).status,
    200,
  );
  await http("PUT", `/api/permissions/profiles/Administrateur`, {
    cookie: admin,
    body: { permissions: { ...saved, "admin_panel.users": false } },
  });
  expect(
    "Administrateur sans admin_panel.users : liste des collaborateurs",
    (await http("GET", "/api/users", { cookie: administrateur })).status,
    403,
  );
  await http("PUT", `/api/permissions/profiles/Administrateur`, {
    cookie: admin,
    body: { permissions: saved },
  });
  expect(
    "Administrateur restauré",
    (await http("GET", "/api/users", { cookie: administrateur })).status,
    200,
  );

  // 5. Misc.
  expect(
    "aucun droit : envoyer un email libre",
    (
      await http("POST", "/api/notifications/email-preview-test", {
        cookie: zero,
        body: { to: "x@veritas.test", htmlContent: "x" },
      })
    ).status,
    403,
  );
  expect(
    "aucun droit : envoyer un rapport par email",
    (
      await http("POST", "/api/email/send-monitoring-report", {
        cookie: zero,
        body: { emails: ["x@veritas.test"], html: "x" },
      })
    ).status,
    403,
  );
  expect(
    "supprimer un profil encore attribué",
    (await http("DELETE", `/api/profiles/${name}`, { cookie: admin })).status,
    400,
  );
  expect(
    "Super Admin reste non modifiable",
    (
      await http("PATCH", `/api/profiles/${encodeURIComponent("Super Admin")}`, {
        cookie: admin,
        body: { label: "x" },
      })
    ).status,
    403,
  );

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} scénarios OK`);
  process.exitCode = failed.length ? 1 : 0;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

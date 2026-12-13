/**
 * Prepares the instance before the tests:
 * - a blank instance (CI) is installed through the setup API, MFA included;
 * - an installed instance (local) uses E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD
 *   (and E2E_ADMIN_TOTP_SECRET when that admin has MFA);
 * - a restricted "E2E Support" profile and user are (re)created;
 * - the admin session is saved for the browser (storage state).
 */
import fs from "node:fs";
import {
  ACCOUNTS_FILE,
  ADMIN_STATE,
  AUTH_DIR,
  BASE_URL,
  api,
  randomPassword,
  signIn,
  totp,
} from "./lib/instance.ts";
import type { Account, Accounts } from "./lib/instance.ts";

export const SUPPORT_PROFILE = "E2E Support";
const SUPPORT_EMAIL = "e2e-support@veritas.test";
export const VIEWER_PROFILE = "E2E Supervision lecture";
const VIEWER_EMAIL = "e2e-viewer@veritas.test";

async function install(): Promise<Account> {
  const admin: Account = {
    email: process.env.E2E_ADMIN_EMAIL || "e2e-admin@veritas.test",
    password: process.env.E2E_ADMIN_PASSWORD || randomPassword(),
  };
  const migrate = await api("POST", "/api/setup/migrate", { body: {} });
  if (migrate.status !== 200) throw new Error(`Setup migrate failed: ${migrate.status}`);
  const created = await api("POST", "/api/setup/admin", {
    body: { email: admin.email, password: admin.password, username: "e2e-admin" },
  });
  const setupToken = created.data?.setupToken;
  if (!setupToken) throw new Error(`Setup admin failed: ${created.status}`);
  const headers = { "x-setup-token": setupToken };
  const mfa = await api("POST", "/api/setup/admin/mfa/setup", { headers, body: {} });
  admin.totpSecret = mfa.data?.secret;
  if (!admin.totpSecret) throw new Error(`Setup MFA failed: ${mfa.status}`);
  const verified = await api("POST", "/api/setup/admin/mfa/verify", {
    headers,
    body: { code: totp(admin.totpSecret) },
  });
  if (verified.status !== 200) throw new Error(`Setup MFA verify failed: ${verified.status}`);
  return admin;
}

function adminFromEnv(): Account {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "The instance is already installed: set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD " +
        "(and E2E_ADMIN_TOTP_SECRET if that administrator uses MFA).",
    );
  }
  return { email, password, totpSecret: process.env.E2E_ADMIN_TOTP_SECRET || undefined };
}

/** (Re)creates a custom profile limited to one page flag and the given permissions (Pro). */
async function ensureProfile(
  cookie: string,
  name: string,
  pageFlag: string,
  permissions: Record<string, boolean>,
): Promise<void> {
  const profile = encodeURIComponent(name);
  await api("POST", "/api/profiles", { cookie, body: { name, label: "Profil de test E2E" } });
  const flags = await api("GET", `/api/profiles/${profile}`, { cookie });
  const pageFlags = Object.keys(flags.data || {}).filter((k) => k.endsWith("_enabled"));
  await api("PATCH", `/api/profiles/${profile}`, {
    cookie,
    body: Object.fromEntries(pageFlags.map((k) => [k, k === pageFlag])),
  });
  const saved = await api("PUT", `/api/permissions/profiles/${profile}`, {
    cookie,
    body: { permissions },
  });
  if (saved.status !== 200) throw new Error(`Saving the profile ${name} failed: ${saved.status}`);
}

async function ensureSupportUser(cookie: string, edition: string): Promise<Account> {
  // Custom profiles are a Pro feature: Community uses the built-in "Agent" profile.
  if (edition !== "pro") return ensureUser(cookie, "Agent", SUPPORT_EMAIL, "e2e-support");
  // Only the Support page, and only the right to view tickets.
  await ensureProfile(cookie, SUPPORT_PROFILE, "tickets_enabled", { "tickets.view": true });
  return ensureUser(cookie, SUPPORT_PROFILE, SUPPORT_EMAIL, "e2e-support");
}

/** Pro: a collaborator who may look at the supervision centre but act on nothing. */
async function ensureViewerUser(cookie: string, edition: string): Promise<Account | undefined> {
  if (edition !== "pro") return undefined;
  await ensureProfile(cookie, VIEWER_PROFILE, "infrastructure_enabled", {
    "supervision.view": true,
  });
  return ensureUser(cookie, VIEWER_PROFILE, VIEWER_EMAIL, "e2e-viewer");
}

/** Creates the E2E collaborator with that profile, or resets it from a previous run. */
async function ensureUser(
  cookie: string,
  profileName: string,
  email: string,
  username: string,
): Promise<Account> {
  const support: Account = { email, password: randomPassword() };
  const created = await api("POST", "/api/users", {
    cookie,
    body: {
      email: support.email,
      password: support.password,
      username,
      profile: profileName,
      profiles: [profileName],
    },
  });
  if (created.status >= 300) {
    // Already there from a previous run: reset its password and profile.
    const users = await api<any[]>("GET", "/api/users", { cookie });
    const list = Array.isArray(users.data) ? users.data : (users.data as any)?.users || [];
    const existing = list.find((u: any) => u.email === support.email);
    if (!existing) throw new Error(`Creating the E2E user ${email} failed: ${created.status}`);
    await api("PATCH", `/api/users/${existing.id}`, {
      cookie,
      body: { profile: profileName, profiles: [profileName], is_active: true },
    });
    const pwd = await api("PATCH", `/api/users/${existing.id}/password`, {
      cookie,
      body: { newPassword: support.password },
    });
    if (pwd.status !== 200)
      throw new Error(`Resetting the E2E password of ${email} failed: ${pwd.status}`);
  }
  return support;
}

export default async function globalSetup(): Promise<void> {
  const status = await api("GET", "/api/setup/status");
  if (status.status !== 200) throw new Error(`${BASE_URL} is not reachable (${status.status}).`);
  const admin = status.data?.needsSetup ? await install() : adminFromEnv();
  const cookie = await signIn(admin);
  // The "premiers pas" wizard opens once per instance; the tests start after it.
  await api("PATCH", "/api/general-settings", {
    cookie,
    body: { app_onboarding_completed: "true" },
  });
  const edition = String((await api("GET", "/api/edition")).data?.edition || "community");
  const support = await ensureSupportUser(cookie, edition);
  const viewer = await ensureViewerUser(cookie, edition);

  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const accounts: Accounts = { admin, support, viewer, edition };
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));
  const { hostname } = new URL(BASE_URL);
  fs.writeFileSync(
    ADMIN_STATE,
    JSON.stringify({
      cookies: [
        {
          name: "token",
          value: cookie.slice("token=".length),
          domain: hostname,
          path: "/",
          expires: -1,
          httpOnly: true,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [],
    }),
  );
}

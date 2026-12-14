/**
 * Talks to the Veritas instance under test through its API: install, sign-in, seed data.
 * Tests only run against a local instance unless E2E_ALLOW_REMOTE=true.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { generateSync } from "otplib";

export const BASE_URL = (process.env.E2E_BASE_URL || "http://localhost:3001").replace(/\/+$/, "");

if (
  !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE_URL) &&
  process.env.E2E_ALLOW_REMOTE !== "true"
) {
  throw new Error(
    `E2E tests create and delete data: refusing ${BASE_URL}. Set E2E_ALLOW_REMOTE=true for a test server.`,
  );
}

export const AUTH_DIR = path.resolve(import.meta.dirname, "..", ".auth");
export const ACCOUNTS_FILE = path.join(AUTH_DIR, "accounts.json");
export const ADMIN_STATE = path.join(AUTH_DIR, "admin.json");

export interface Account {
  email: string;
  password: string;
  /** Base32 TOTP secret when the account has MFA. */
  totpSecret?: string;
}

export interface Accounts {
  admin: Account;
  support: Account;
  /** Pro only: a collaborator who may only view the supervision centre. */
  viewer?: Account;
  /** "pro" or "community": custom permissions are a Pro feature. */
  edition: string;
}

export interface ApiResponse<T = unknown> {
  status: number;
  data: T;
  cookie: string | null;
}

export async function api<T = any>(
  method: string,
  url: string,
  options: { cookie?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<ApiResponse<T>> {
  const res = await fetch(`${BASE_URL}${url}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    redirect: "manual",
    signal: AbortSignal.timeout(300_000),
  });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {}
  const token = res.headers.get("set-cookie")?.match(/(?:^|,\s*)token=([^;]+)/)?.[1];
  return { status: res.status, data: data as T, cookie: token ? `token=${token}` : null };
}

export function totp(secret: string): string {
  return generateSync({ secret });
}

const sessions = new Map<string, string>();

/**
 * Signs in through the API (with the MFA step when needed) and returns the session cookie.
 * Sessions are reused within a worker: the login rate limit allows 20 attempts per 15 min.
 */
export async function signIn(account: Account): Promise<string> {
  const key = `${account.email}:${account.password}`;
  const cached = sessions.get(key);
  if (cached) return cached;
  const cookie = await freshSignIn(account);
  sessions.set(key, cookie);
  return cookie;
}

async function freshSignIn(account: Account): Promise<string> {
  const res = await api("POST", "/api/auth/login", {
    body: { email: account.email, password: account.password },
  });
  if (res.cookie) return res.cookie;
  if (res.data?.mfaRequired && account.totpSecret) {
    const mfa = await api("POST", "/api/auth/mfa/login", {
      body: { mfaToken: res.data.mfaToken, code: totp(account.totpSecret) },
    });
    if (mfa.cookie) return mfa.cookie;
    throw new Error(`MFA sign-in failed for ${account.email}: ${mfa.status}`);
  }
  throw new Error(`Sign-in failed for ${account.email}: ${res.status} ${JSON.stringify(res.data)}`);
}

export function randomPassword(): string {
  return `E2e!${crypto.randomBytes(12).toString("base64url")}9a`;
}

export function readAccounts(): Accounts {
  return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, "utf8"));
}

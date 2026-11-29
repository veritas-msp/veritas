/** Payload of a Veritas session token (see utils/authSession.js). */
export interface SessionUser {
  id?: string;
  role?: string | null;
  profile?: string | null;
  /** Empty for a normal session; impersonation or one-off tokens otherwise. */
  purpose?: string;
  [key: string]: unknown;
}

/** One row of the profile table, as returned by resolveEffectiveProfile. */
export interface ProfileRow {
  name: string;
  [flag: string]: unknown;
}

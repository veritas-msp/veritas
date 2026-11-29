/** Signed-in collaborator or portal user, as returned by /auth/me. */
export interface AuthUser {
  id?: string;
  username?: string;
  email?: string;
  role?: string | null;
  profile?: string | null;
  [key: string]: unknown;
}

/** Value of AuthContext (contexts/AuthContext.js). */
export interface AuthContextValue {
  user: AuthUser | null;
  userRole: string | null;
  loading: boolean;
  [key: string]: unknown;
}

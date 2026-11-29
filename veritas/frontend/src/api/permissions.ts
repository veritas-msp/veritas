import API_BASE_URL from "../config";

/** GET /permissions/me */
export interface MyPermissions {
  isAdmin: boolean;
  permissions: string[];
}

/** Permission key → granted, as stored in a profile matrix. */
export type PermissionGrants = Record<string, boolean>;

/** GET /permissions/profiles/:name */
export interface ProfilePermissions {
  profile?: string;
  permissions: PermissionGrants;
  [key: string]: unknown;
}

const BASE_URL = `${API_BASE_URL}/permissions`;
const jsonHeaders = {
  "Content-Type": "application/json",
};

// Error bodies are { error } or { message }; success bodies depend on the route.
async function handleJsonResponse<T>(response: Response, fallbackMessage: string): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || data.message || fallbackMessage);
  }
  return data;
}

export async function fetchPermissionsCatalog(): Promise<unknown> {
  const response = await fetch(`${BASE_URL}/catalog`, {
    method: "GET",
    credentials: "include",
    headers: jsonHeaders,
  });
  return handleJsonResponse(response, "Error loading permissions catalog");
}

export async function fetchMyPermissions(): Promise<MyPermissions> {
  const response = await fetch(`${BASE_URL}/me`, {
    method: "GET",
    credentials: "include",
    headers: jsonHeaders,
  });
  return handleJsonResponse(response, "Error loading permissions");
}

export async function fetchPermissionsMatrix(): Promise<unknown> {
  const response = await fetch(`${BASE_URL}/matrix`, {
    method: "GET",
    credentials: "include",
    headers: jsonHeaders,
  });
  return handleJsonResponse(response, "Error loading permissions matrix");
}

export async function updatePermissionsMatrix(
  permissionsByProfile: Record<string, PermissionGrants>,
): Promise<unknown> {
  const response = await fetch(`${BASE_URL}/matrix`, {
    method: "PUT",
    credentials: "include",
    headers: jsonHeaders,
    body: JSON.stringify({
      permissionsByProfile,
    }),
  });
  return handleJsonResponse(response, "Error saving permissions matrix");
}

export async function fetchProfilePermissions(profileName: string): Promise<ProfilePermissions> {
  const name = encodeURIComponent(String(profileName || "").trim());
  const response = await fetch(`${BASE_URL}/profiles/${name}`, {
    method: "GET",
    credentials: "include",
    headers: jsonHeaders,
  });
  return handleJsonResponse(response, "Error loading profile permissions");
}

export async function updateProfilePermissions(
  profileName: string,
  permissions: PermissionGrants,
): Promise<unknown> {
  const name = encodeURIComponent(String(profileName || "").trim());
  const response = await fetch(`${BASE_URL}/profiles/${name}`, {
    method: "PUT",
    credentials: "include",
    headers: jsonHeaders,
    body: JSON.stringify({
      permissions,
    }),
  });
  return handleJsonResponse(response, "Error saving profile permissions");
}

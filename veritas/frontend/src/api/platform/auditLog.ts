import API_BASE_URL from "../../config";

const BASE_URL = `${API_BASE_URL}/audit-log`;

export type AuditOperation = "INSERT" | "UPDATE" | "DELETE";

/** Who wrote: an agent, a portal user, a background job or an outside caller. */
export type AuditSource =
  | "user"
  | "portal"
  | "system"
  | "webhook"
  | "public"
  | "rmm_agent"
  | "auth"
  | "setup"
  | "anonymous";

export type AuditOrigin = "agents" | "portal" | "system" | "external";

export interface AuditPerson {
  id: string;
  email: string | null;
  name: string | null;
  role?: string | null;
}

export interface AuditEntry {
  id: string;
  occurredAt: string;
  operation: AuditOperation;
  table: string;
  rowId: string | null;
  rowLabel: string | null;
  clientId: string | null;
  clientName: string | null;
  source: AuditSource;
  task: string | null;
  actor: AuditPerson | null;
  impersonator: AuditPerson | null;
  method: string | null;
  path: string | null;
  ip: string | null;
  requestId: string | null;
  /** First changed fields (list only). */
  fields?: string[];
  fieldCount?: number;
  /** field → [before, after] (detail only). */
  changes?: Record<string, [unknown, unknown]>;
}

export interface AuditFilters {
  from?: string;
  to?: string;
  actor?: string;
  origin?: AuditOrigin | "";
  table?: string;
  operation?: AuditOperation | "";
  clientId?: string;
  rowId?: string;
  q?: string;
}

export interface AuditPage {
  items: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AuditFacets {
  tables: string[];
  actors: AuditPerson[];
}

export interface AuditSettings {
  retentionDays: number;
  retentionChoices: number[];
  total: number;
  oldest: string | null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    credentials: "include",
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) throw new Error("Session expired. Please sign in again.");
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

function filterParams(filters: AuditFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      params.set(key, String(value).trim());
    }
  }
  return params;
}

export function listAuditEntries(filters: AuditFilters, page: number, pageSize: number) {
  const params = filterParams(filters);
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  return request<AuditPage>(`?${params}`);
}

export const getAuditEntry = (id: string) =>
  request<{ entry: AuditEntry; related: AuditEntry[] }>(`/${encodeURIComponent(id)}`);

export const getAuditFacets = () => request<AuditFacets>("/facets");

export const getAuditSettings = () => request<AuditSettings>("/settings");

export const saveAuditSettings = (retentionDays: number) =>
  request<{ retentionDays: number }>("/settings", {
    method: "PUT",
    body: JSON.stringify({ retentionDays }),
  });

export function auditExportUrl(filters: AuditFilters): string {
  const params = filterParams(filters);
  const query = params.toString();
  return `${BASE_URL}/export.csv${query ? `?${query}` : ""}`;
}

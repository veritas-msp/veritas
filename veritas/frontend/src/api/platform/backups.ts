import API_BASE_URL from "../../config";

const BASE_URL = `${API_BASE_URL}/maintenance`;

export interface BackupFile {
  filename: string;
  size: number;
  created_at: string;
  modified_at: string;
  /** Made by the schedule (pruned after the retention) rather than by hand. */
  automatic: boolean;
}

export interface BackupRun {
  at: string;
  trigger: "schedule" | "manual";
  status: "success" | "error";
  filename?: string;
  size?: number;
  error?: string;
}

export interface BackupPlan {
  enabled: boolean;
  /** Cron expression, server time zone. */
  schedule: string;
  retention_days: number;
  last_run: BackupRun | null;
  backups_dir?: string;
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

export const listBackups = () => request<BackupFile[]>("/backups");

export const createBackup = () => request<BackupFile>("/backup", { method: "POST" });

export const deleteBackup = (filename: string) =>
  request<{ success: boolean }>(`/backup/${encodeURIComponent(filename)}`, { method: "DELETE" });

export const restoreBackup = (filename: string) =>
  request<{ success: boolean }>("/restore", {
    method: "POST",
    body: JSON.stringify({ filename }),
  });

export const getBackupPlan = () => request<BackupPlan>("/backup/plan");

export const saveBackupPlan = (plan: Pick<BackupPlan, "enabled" | "schedule" | "retention_days">) =>
  request<{ success: boolean }>("/backup/plan", {
    method: "POST",
    body: JSON.stringify(plan),
  });

export function backupDownloadUrl(filename: string): string {
  return `${BASE_URL}/backup/${encodeURIComponent(filename)}/download`;
}

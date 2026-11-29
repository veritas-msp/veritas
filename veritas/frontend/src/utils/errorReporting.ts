/**
 * Sends browser errors to the backend (/api/client-errors), which writes them to the
 * server logs. Reports are de-duplicated and capped so a looping error cannot flood them.
 */
import API_BASE_URL from "../config";

export type ErrorSource = "error" | "unhandledrejection" | "react";

const MAX_REPORTS_PER_PAGE = 20;
const SAME_ERROR_INTERVAL_MS = 60_000;
/** Noise that says nothing about Veritas itself. */
const IGNORED = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  /chrome-extension:|moz-extension:|safari-extension:/i,
];

let sent = 0;
const lastSentAt = new Map<string, number>();

function describe(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) return { message: error.message || error.name, stack: error.stack };
  if (typeof error === "string") return { message: error };
  try {
    return { message: JSON.stringify(error) };
  } catch {
    return { message: String(error) };
  }
}

export function reportError(
  error: unknown,
  { source = "error", componentStack }: { source?: ErrorSource; componentStack?: string } = {},
): void {
  const { message, stack } = describe(error);
  if (!message || IGNORED.some((re) => re.test(message) || (stack && re.test(stack)))) return;
  if (sent >= MAX_REPORTS_PER_PAGE) return;
  const now = Date.now();
  const key = `${source}:${message}`;
  if (now - (lastSentAt.get(key) ?? 0) < SAME_ERROR_INTERVAL_MS) return;
  lastSentAt.set(key, now);
  sent += 1;
  try {
    void fetch(`${API_BASE_URL}/client-errors`, {
      method: "POST",
      credentials: "include",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        stack,
        componentStack,
        source,
        path: window.location.pathname,
        release: import.meta.env.VITE_APP_VERSION,
      }),
    }).catch(() => {});
  } catch {
    // Reporting must never break the page.
  }
}

let installed = false;

/** Reports uncaught exceptions and unhandled promise rejections. */
export function installGlobalErrorReporting(): void {
  if (installed) return;
  installed = true;
  window.addEventListener("error", (event) => {
    reportError(event.error ?? event.message, { source: "error" });
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportError(event.reason, { source: "unhandledrejection" });
  });
}

/** For tests. */
export function resetErrorReporting(): void {
  sent = 0;
  lastSentAt.clear();
}

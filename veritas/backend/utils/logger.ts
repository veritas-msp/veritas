/**
 * Structured logs.
 *
 * LOG_FORMAT=json (default in production) turns every console.* call into one JSON line
 * ({time, level, msg, ...}) that log collectors (Docker, Loki, Datadog…) can parse.
 * LOG_FORMAT=pretty (default elsewhere) keeps the usual console output.
 * LOG_LEVEL (debug | info | warn | error, default info) drops the lower levels.
 */
import util from "util";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

const LEVELS: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const CONSOLE_LEVEL = {
  debug: "debug",
  log: "info",
  info: "info",
  warn: "warn",
  error: "error",
} as const satisfies Record<string, LogLevel>;

function isLogLevel(value: string): value is LogLevel {
  return value in LEVELS;
}

const format = String(
  process.env.LOG_FORMAT || (process.env.NODE_ENV === "production" ? "json" : "pretty"),
)
  .trim()
  .toLowerCase();
const requestedLevel = String(process.env.LOG_LEVEL || "info").toLowerCase();
const minLevel = isLogLevel(requestedLevel) ? LEVELS[requestedLevel] : LEVELS.info;

const original = {
  debug: console.debug.bind(console),
  log: console.log.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
};

export const isJsonLogs = format === "json";

function serializeError(err: Error & { code?: unknown }) {
  return { name: err.name, message: err.message, code: err.code, stack: err.stack };
}

function write(level: LogLevel, fields: LogFields | undefined, args: unknown[]): void {
  if (LEVELS[level] < minLevel) return;
  if (!isJsonLogs) {
    const out =
      level === "error" ? original.error : level === "warn" ? original.warn : original.log;
    const extra = fields && Object.keys(fields).length ? [fields] : [];
    out(...args, ...extra);
    return;
  }
  const errors = args.filter((a): a is Error => a instanceof Error);
  const entry: LogFields = {
    time: new Date().toISOString(),
    level,
    msg: util.format(...args.map((a) => (a instanceof Error ? a.message : a))),
  };
  if (errors[0]) entry.err = serializeError(errors[0]);
  Object.assign(entry, fields);
  const line = JSON.stringify(entry);
  (level === "error" || level === "warn" ? process.stderr : process.stdout).write(`${line}\n`);
}

export const logger = {
  debug: (msg: string, fields?: LogFields) => write("debug", fields, [msg]),
  info: (msg: string, fields?: LogFields) => write("info", fields, [msg]),
  warn: (msg: string, fields?: LogFields) => write("warn", fields, [msg]),
  error: (msg: string, fields?: LogFields) => write("error", fields, [msg]),
};

/** Routes console.* through the logger, so existing calls get the JSON format too. */
export function installConsoleLogger(): void {
  if (!isJsonLogs) return;
  for (const [method, level] of Object.entries(CONSOLE_LEVEL)) {
    console[method as keyof typeof CONSOLE_LEVEL] = (...args: unknown[]) =>
      write(level, undefined, args);
  }
}

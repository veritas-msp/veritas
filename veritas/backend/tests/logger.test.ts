import { afterEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

/** First line written to a mocked stream. */
const firstLine = (spy: MockInstance) => String(spy.mock.calls[0]?.[0]);

async function loadLogger(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("../utils/logger.ts");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("logs JSON", () => {
  it("écrit une ligne JSON par entrée, avec les champs", async () => {
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const { logger } = await loadLogger({ LOG_FORMAT: "json" });
    logger.info("GET /api/x 200", { status: 200 });
    const entry = JSON.parse(firstLine(out));
    expect(entry).toMatchObject({ level: "info", msg: "GET /api/x 200", status: 200 });
    expect(Number.isNaN(Date.parse(entry.time))).toBe(false);
  });

  it("envoie les erreurs sur stderr avec la pile", async () => {
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const { installConsoleLogger } = await loadLogger({ LOG_FORMAT: "json" });
    const original = console.error;
    installConsoleLogger();
    try {
      console.error("[x] failed:", new Error("boom"));
    } finally {
      console.error = original;
    }
    const entry = JSON.parse(firstLine(err));
    expect(entry.level).toBe("error");
    expect(entry.msg).toBe("[x] failed: boom");
    expect(entry.err.stack).toContain("boom");
  });

  it("respecte LOG_LEVEL", async () => {
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const { logger } = await loadLogger({ LOG_FORMAT: "json", LOG_LEVEL: "warn" });
    logger.info("ignored");
    expect(out).not.toHaveBeenCalled();
  });

  it("ne remplace pas console en mode pretty", async () => {
    const { installConsoleLogger } = await loadLogger({ LOG_FORMAT: "pretty" });
    const before = console.log;
    installConsoleLogger();
    expect(console.log).toBe(before);
  });
});

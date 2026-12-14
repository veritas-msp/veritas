import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));

const { RMM_SCRIPT_PRESETS, addRmmScriptPresets, seedRmmScriptPresetsOnce } =
  await import("../utils/rmm/rmmScriptPresets.js");

const SHELLS: Record<string, string[]> = {
  windows: ["powershell", "cmd"],
  linux: ["bash", "sh"],
  macos: ["zsh", "bash", "sh"],
  any: ["sh", "bash"],
};

/** Fake database answering the few queries the seeding runs. */
function fakeDb({ flagged = false, scripts = [] as string[] } = {}) {
  const inserted: string[] = [];
  let flagWritten = false;
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes("FROM v_b_settings")) return { rows: flagged ? [{ "?column?": 1 }] : [] };
    if (sql.includes("COUNT(*)")) return { rows: [{ n: scripts.length + inserted.length }] };
    if (sql.includes("lower(trim(name))")) {
      return { rows: scripts.map((name) => ({ name: name.toLowerCase() })) };
    }
    if (sql.includes("INSERT INTO v_b_rmm_scripts")) inserted.push(String(params[0]));
    if (sql.includes("INSERT INTO v_b_settings")) flagWritten = true;
    return { rows: [] };
  });
  return { db: { query }, inserted, flagWritten: () => flagWritten };
}

describe("ready-made RMM scripts", () => {
  it("are valid for the script library", () => {
    expect(RMM_SCRIPT_PRESETS.length).toBeGreaterThanOrEqual(10);
    const names = new Set<string>();
    for (const preset of RMM_SCRIPT_PRESETS) {
      expect(SHELLS[preset.platform]).toContain(preset.shell);
      expect(preset.name.length).toBeLessThanOrEqual(120);
      expect(preset.body.trim()).not.toBe("");
      // PowerShell 5.1 reads a .ps1 without BOM as ANSI: bodies must stay plain ASCII.
      expect(preset.body).toMatch(/^[\t\n\r\x20-\x7e]*$/);
      names.add(preset.name.toLowerCase());
    }
    expect(names.size).toBe(RMM_SCRIPT_PRESETS.length);
  });

  it("fill an empty library on first start, then never again", async () => {
    const first = fakeDb();
    expect(await seedRmmScriptPresetsOnce(first.db)).toBe(RMM_SCRIPT_PRESETS.length);
    expect(first.flagWritten()).toBe(true);

    const later = fakeDb({ flagged: true });
    expect(await seedRmmScriptPresetsOnce(later.db)).toBe(0);
    expect(later.inserted).toEqual([]);
  });

  it("leave a library that already has scripts untouched", async () => {
    const run = fakeDb({ scripts: ["Mon script"] });
    expect(await seedRmmScriptPresetsOnce(run.db)).toBe(0);
    expect(run.inserted).toEqual([]);
    expect(run.flagWritten()).toBe(true);
  });

  it("skip names already in the library when added from the button", async () => {
    const first = RMM_SCRIPT_PRESETS[0]?.name ?? "";
    const taken = first.toUpperCase();
    const run = fakeDb({ scripts: [taken] });
    const result = await addRmmScriptPresets({ queryable: run.db });
    expect(result).toEqual({ created: RMM_SCRIPT_PRESETS.length - 1, skipped: 1 });
    expect(run.inserted).not.toContain(first);
  });
});

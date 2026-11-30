import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// The fleet helpers only touch the database in their async SQL helpers, not tested here.
vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../utils/rmmSettings.js", () => ({ fetchRmmSettingsForAgent: vi.fn() }));

const fleet = await import("../utils/rmmFleetSync.js");
const packages = await import("../utils/rmmAgentPackage.js");

describe("synchro RMM du parc", () => {
  it("étale une synchro groupée selon la taille du parc, plafonnée à 15 min", () => {
    expect(fleet.bulkSpreadSeconds(1)).toBe(0);
    expect(fleet.bulkSpreadSeconds(3)).toBe(0);
    expect(fleet.bulkSpreadSeconds(100)).toBe(150);
    expect(fleet.bulkSpreadSeconds(5000)).toBe(900);
  });

  it("ne lance la synchro qu'une fois l'heure prévue passée", () => {
    const now = Date.parse("2026-11-30T12:00:00Z");
    expect(fleet.syncDue({}, now)).toBe(false);
    expect(fleet.syncDue({ syncRequestedAt: "2026-11-30 12:00:00+01" }, now)).toBe(true);
    expect(
      fleet.syncDue({ syncRequestedAt: "x", syncNotBefore: "2026-11-30T12:05:00.000Z" }, now),
    ).toBe(false);
    expect(
      fleet.syncDue({ syncRequestedAt: "x", syncNotBefore: "2026-11-30T11:59:00.000Z" }, now),
    ).toBe(true);
  });

  it("limite les inventaires complets simultanés et libère les places", () => {
    const { max } = fleet.fullSyncLoad();
    const releases: Array<(() => void) | null> = [];
    for (let i = 0; i < max; i += 1) releases.push(fleet.tryAcquireFullSyncSlot());
    expect(releases.every(Boolean)).toBe(true);
    expect(fleet.tryAcquireFullSyncSlot()).toBeNull();
    const retry = fleet.busyRetryAfterSeconds();
    expect(retry).toBeGreaterThanOrEqual(20);
    expect(retry).toBeLessThanOrEqual(300);
    releases[0]!();
    releases[0]!(); // double release must not free two slots
    const again = fleet.tryAcquireFullSyncSlot();
    expect(again).not.toBeNull();
    expect(fleet.tryAcquireFullSyncSlot()).toBeNull();
    again!();
    releases.slice(1).forEach((release) => release!());
    expect(fleet.fullSyncLoad().inFlight).toBe(0);
  });
});

describe("paquets d'agents", () => {
  let root: string;
  const previousRoot = process.env.VERITAS_RMM_AGENT_ROOT;

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "veritas-agents-"));
    fs.mkdirSync(path.join(root, "unix/dist"), { recursive: true });
    fs.mkdirSync(path.join(root, "windows/dist"), { recursive: true });
    fs.writeFileSync(path.join(root, "unix/dist/VeritasAgent-linux-x64.tar.gz"), "linux-x64");
    fs.writeFileSync(path.join(root, "unix/dist/VeritasAgent-macos-arm64.tar.gz"), "macos-arm64");
    // BOM, as written by Windows PowerShell 5.1.
    fs.writeFileSync(
      path.join(root, "unix/dist/manifest.json"),
      "﻿" +
        JSON.stringify({
          packages: [
            {
              platform: "linux",
              arch: "x64",
              version: "1.2.0",
              file: "VeritasAgent-linux-x64.tar.gz",
              sha256: "ABC",
            },
            {
              platform: "macos",
              arch: "arm64",
              version: "1.2.0",
              file: "VeritasAgent-macos-arm64.tar.gz",
            },
            { platform: "linux", arch: "arm64", version: "1.2.0", file: "missing.tar.gz" },
          ],
        }),
    );
    fs.writeFileSync(path.join(root, "windows/dist/VeritasAgent-Windows-Setup.msi"), "msi");
    process.env.VERITAS_RMM_AGENT_ROOT = root;
  });

  afterAll(() => {
    if (previousRoot === undefined) delete process.env.VERITAS_RMM_AGENT_ROOT;
    else process.env.VERITAS_RMM_AGENT_ROOT = previousRoot;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("lit le manifeste et calcule le SHA-256 manquant", () => {
    const linux = packages.getAgentPackage("linux", "amd64");
    expect(linux?.version).toBe("1.2.0");
    expect(linux?.sha256).toBe("abc");
    const mac = packages.getAgentPackage("darwin", "aarch64");
    // sha256("macos-arm64"), computed by the server when the manifest omits it.
    expect(mac?.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(mac?.size).toBe("macos-arm64".length);
  });

  it("ne propose rien quand le fichier annoncé est absent", () => {
    expect(packages.getAgentPackage("linux", "arm64")).toBeNull();
    expect(packages.getLatestAgentVersion("linux", "arm64")).toBeNull();
    expect(packages.getLatestAgentVersion("macos", "x64")).toBeNull();
  });

  it("garde l'ancien MSI Windows sans manifeste, à sa version d'origine", () => {
    const win = packages.getAgentPackage("windows", "x64");
    expect(win?.version).toBe(packages.LEGACY_WINDOWS_INSTALLER_VERSION);
    expect(win?.format).toBe("msi");
  });

  it("liste les paquets publiés", () => {
    const list = packages.listAgentPackages().map((p) => `${p.platform}/${p.arch}@${p.version}`);
    expect(list).toEqual(["windows/x64@1.0.16", "linux/x64@1.2.0", "macos/arm64@1.2.0"]);
  });

  it("compare les versions", () => {
    expect(packages.isAgentVersionOlderThan("1.0.16", "1.1.0")).toBe(true);
    expect(packages.isAgentVersionOlderThan("1.1.0", "1.1.0")).toBe(false);
    expect(packages.isAgentVersionOlderThan("1.10.0", "1.9.9")).toBe(false);
    expect(packages.isAgentVersionOlderThan("1.0.0", null)).toBe(false);
  });

  it("normalise plateformes et architectures", () => {
    expect(packages.normalizePlatform("Darwin")).toBe("macos");
    expect(packages.normalizePlatform("linux")).toBe("linux");
    expect(packages.normalizePlatform(undefined)).toBe("windows");
    expect(packages.normalizeArch("x86_64")).toBe("x64");
    expect(packages.normalizeArch("aarch64", "linux")).toBe("arm64");
    expect(packages.normalizeArch(null, "macos")).toBe("arm64");
  });
});

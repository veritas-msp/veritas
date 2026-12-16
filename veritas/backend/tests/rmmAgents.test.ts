import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sha256 = (text: string) => crypto.createHash("sha256").update(text).digest("hex");

// The fleet helpers only touch the database in their async SQL helpers, not tested here.
vi.mock("../database/db.js", () => ({ pool: { query: vi.fn() } }));
vi.mock("../utils/rmm/rmmSettings.js", () => ({ fetchRmmSettingsForAgent: vi.fn() }));

const fleet = await import("../utils/rmm/rmmFleetSync.js");
const packages = await import("../utils/rmm/rmmAgentPackage.js");
const msi = await import("../utils/platform/msiVersion.js");
const { buildFakeMsi } = await import("./fixtures/fakeMsi.ts");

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
    // Old MSI copied without manifest.json, built when the agent was 1.0.13.
    fs.writeFileSync(
      path.join(root, "windows/dist/VeritasAgent-Windows-Setup.msi"),
      buildFakeMsi({ agentVersion: "1.0.13.0", productVersion: "1.0.13.0" }),
    );
    process.env.VERITAS_RMM_AGENT_ROOT = root;
  });

  afterAll(() => {
    if (previousRoot === undefined) delete process.env.VERITAS_RMM_AGENT_ROOT;
    else process.env.VERITAS_RMM_AGENT_ROOT = previousRoot;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("lit le manifeste et annonce le SHA-256 du fichier servi", () => {
    const linux = packages.getAgentPackage("linux", "amd64");
    expect(linux?.version).toBe("1.2.0");
    // The manifest says "ABC": the agent would refuse the download. The file's own hash wins.
    expect(linux?.sha256).toBe(sha256("linux-x64"));
    const mac = packages.getAgentPackage("darwin", "aarch64");
    // Computed by the server when the manifest omits it.
    expect(mac?.sha256).toBe(sha256("macos-arm64"));
    expect(mac?.size).toBe("macos-arm64".length);
  });

  it("ignore le SHA-256 d'un autre build de même taille", () => {
    const file = path.join(root, "unix/dist/VeritasAgent-linux-x64.tar.gz");
    const manifest = path.join(root, "unix/dist/manifest.json");
    const previous = fs.readFileSync(manifest);
    // Rebuild of the same version: same size, other bytes; only the package was copied.
    fs.writeFileSync(
      manifest,
      JSON.stringify({
        packages: [
          {
            platform: "linux",
            arch: "x64",
            version: "1.2.0",
            file: "VeritasAgent-linux-x64.tar.gz",
            sha256: sha256("linux-x64"),
            size: "linux-x64".length,
          },
        ],
      }),
    );
    const before = fs.statSync(file);
    fs.writeFileSync(file, "linux-X64");
    // Copy that keeps the original modification time (cp -p, WinSCP): still re-hashed.
    fs.utimesSync(file, before.atime, before.mtime);
    try {
      const linux = packages.getAgentPackage("linux", "x64");
      expect(linux?.size).toBe("linux-x64".length);
      expect(linux?.sha256).toBe(sha256("linux-X64"));
    } finally {
      fs.writeFileSync(file, "linux-x64");
      fs.writeFileSync(manifest, previous);
    }
  });

  it("dit quel côté a tort quand un agent refuse le paquet", () => {
    const pkg = { sha256: sha256("linux-x64") };
    const error = (expected: string, got: string) =>
      `Package checksum mismatch (expected ${expected.slice(0, 12)}…, got ${got.slice(0, 12)}…)`;
    const other = sha256("autre build");
    expect(packages.diagnoseChecksumMismatch(error(other, pkg.sha256), pkg)).toBe("stale-hash");
    expect(packages.diagnoseChecksumMismatch(error(pkg.sha256, other), pkg)).toBe(
      "altered-download",
    );
    expect(packages.diagnoseChecksumMismatch(error(other, sha256("x")), pkg)).toBe(
      "package-changed",
    );
    expect(packages.diagnoseChecksumMismatch("msiexec exit code 1603", pkg)).toBeNull();
    expect(packages.diagnoseChecksumMismatch(error(other, pkg.sha256), null)).toBeNull();
  });

  it("ne propose rien quand le fichier annoncé est absent", () => {
    expect(packages.getAgentPackage("linux", "arm64")).toBeNull();
    expect(packages.getLatestAgentVersion("linux", "arm64")).toBeNull();
    expect(packages.getLatestAgentVersion("macos", "x64")).toBeNull();
  });

  it("lit la vraie version d'un MSI sans manifeste au lieu d'annoncer 1.0.16", () => {
    const win = packages.getAgentPackage("windows", "x64");
    expect(win?.version).toBe("1.0.13");
    expect(packages.getLatestAgentVersion("windows", "x64")).toBe("1.0.13");
    expect(win?.format).toBe("msi");
  });

  it("liste les paquets publiés", () => {
    const list = packages.listAgentPackages().map((p) => `${p.platform}/${p.arch}@${p.version}`);
    expect(list).toEqual(["windows/x64@1.0.13", "linux/x64@1.2.0", "macos/arm64@1.2.0"]);
  });

  it("met la version dans le nom du fichier téléchargé", () => {
    const names = packages.listAgentPackages().map((p) => p.downloadName);
    expect(names).toEqual([
      "VeritasAgent-Windows-Setup-1.0.13.msi",
      "VeritasAgent-linux-x64-1.2.0.tar.gz",
      "VeritasAgent-macos-arm64-1.2.0.tar.gz",
    ]);
    expect(
      packages.agentDownloadFilename({
        file: "VeritasAgent-linux-x64-1.2.0.tar.gz",
        version: "1.2.0",
      }),
    ).toBe("VeritasAgent-linux-x64-1.2.0.tar.gz");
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

describe("version lue dans le MSI", () => {
  let root: string;
  const previousRoot = process.env.VERITAS_RMM_AGENT_ROOT;
  const msiPath = () => path.join(root, "windows/dist/VeritasAgent-Windows-Setup.msi");

  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "veritas-msi-"));
    fs.mkdirSync(path.join(root, "windows/dist"), { recursive: true });
    process.env.VERITAS_RMM_AGENT_ROOT = root;
  });

  afterAll(() => {
    if (previousRoot === undefined) delete process.env.VERITAS_RMM_AGENT_ROOT;
    else process.env.VERITAS_RMM_AGENT_ROOT = previousRoot;
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("prend la version de VeritasAgent.exe, sinon ProductVersion", () => {
    expect(
      msi.readMsiVersions(buildFakeMsi({ agentVersion: "1.2.0.0", productVersion: "1.1.0.0" })),
    ).toEqual({ agentVersion: "1.2.0", productVersion: "1.1.0" });
    expect(msi.readMsiVersions(buildFakeMsi({ productVersion: "1.0.16.0" }))).toEqual({
      agentVersion: null,
      productVersion: "1.0.16",
    });
    expect(msi.readMsiVersions(Buffer.from("pas un msi"))).toBeNull();
    expect(msi.normalizeMsiVersion("1.2.0.3")).toBe("1.2.0.3");
  });

  it("ignore un manifest.json resté d'un autre build", () => {
    fs.writeFileSync(
      msiPath(),
      buildFakeMsi({ agentVersion: "1.0.13.0", productVersion: "1.0.13.0" }),
    );
    fs.writeFileSync(
      path.join(root, "windows/dist/manifest.json"),
      JSON.stringify({
        packages: [
          {
            platform: "windows",
            arch: "x64",
            version: "1.2.0",
            file: "VeritasAgent-Windows-Setup.msi",
            sha256: "abc",
            size: 49711363,
          },
        ],
      }),
    );
    const win = packages.getAgentPackage("windows", "x64");
    expect(win?.version).toBe("1.0.13");
    expect(win?.size).toBe(fs.statSync(msiPath()).size);
    expect(win?.sha256).toMatch(/^[0-9a-f]{64}$/);
    fs.rmSync(path.join(root, "windows/dist/manifest.json"));
  });

  it("n'invente pas de version quand le MSI est illisible", () => {
    fs.writeFileSync(msiPath(), "msi");
    const win = packages.getAgentPackage("windows", "x64");
    expect(win?.version).toBeNull();
    expect(packages.getLatestAgentVersion("windows", "x64")).toBeNull();
    expect(packages.agentDownloadFilename(win)).toBe("VeritasAgent-Windows-Setup.msi");
  });
});

const codes = await import("../utils/rmm/rmmEnrollmentCode.js");
const { hashRmmSecret, generateRmmToken } = await import("../utils/rmm/rmmCrypto.js");
const { createFailureLimiter } = await import("../middleware/rateLimit.js");

describe("codes d'enrôlement courts", () => {
  it("génère des codes ABCD-EFGH-JKLM sans caractères ambigus", () => {
    const seen = new Set();
    for (let i = 0; i < 500; i += 1) {
      const code = codes.generateEnrollmentCode();
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(code).not.toMatch(/[01OI]/);
      seen.add(code);
    }
    expect(seen.size).toBe(500);
    expect(codes.ENROLLMENT_CODE_ALPHABET).toHaveLength(32);
  });

  it("accepte la saisie quelle que soit la casse, les tirets ou les espaces", () => {
    const code = "ABCD-EFGH-JKLM";
    const stored = codes.hashEnrollmentCode(code);
    for (const typed of ["abcd-efgh-jklm", "ABCDEFGHJKLM", " abcd efgh jklm ", "AbCd_EfGh.JkLm"]) {
      expect(codes.normalizeEnrollmentCode(typed)).toBe("ABCDEFGHJKLM");
      expect(codes.enrollmentTokenHashCandidates(typed)).toContain(stored);
    }
    expect(codes.normalizeEnrollmentCode("ABCD-EFGH-JKL")).toBeNull();
    expect(codes.normalizeEnrollmentCode("ABCD-EFGH-JKL0")).toBeNull();
    expect(codes.enrollmentTokenHashCandidates("  ")).toEqual([]);
  });

  it("reste compatible avec les anciens tokens hexadécimaux", () => {
    const legacy = generateRmmToken(24);
    expect(codes.normalizeEnrollmentCode(legacy)).toBeNull();
    expect(codes.enrollmentTokenHashCandidates(legacy)).toContain(hashRmmSecret(legacy));
    expect(codes.enrollmentTokenHashCandidates(` ${legacy.toUpperCase()} `)).toContain(
      hashRmmSecret(legacy),
    );
  });

  it("bloque une IP après trop de codes invalides, sans compter les succès", () => {
    const limiter = createFailureLimiter({ name: "test-enroll-fail", max: 3, windowMs: 60_000 });
    const req = { ip: "203.0.113.7" };
    const other = { ip: "203.0.113.8" };
    expect(limiter.isBlocked(req)).toBe(0);
    limiter.fail(req);
    limiter.fail(req);
    expect(limiter.isBlocked(req)).toBe(0);
    limiter.fail(req);
    expect(limiter.isBlocked(req)).toBeGreaterThan(0);
    expect(limiter.isBlocked(other)).toBe(0);
    limiter.reset(req);
    expect(limiter.isBlocked(req)).toBe(0);
  });

  it("verrou levé à la fin de la fenêtre", () => {
    vi.useFakeTimers();
    try {
      const limiter = createFailureLimiter({ name: "test-enroll-window", max: 1, windowMs: 1_000 });
      const req = { ip: "203.0.113.9" };
      limiter.fail(req);
      expect(limiter.isBlocked(req)).toBe(1);
      vi.advanceTimersByTime(1_001);
      expect(limiter.isBlocked(req)).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

import { describe, expect, it } from "vitest";

// The modules are plain JS: their inferred parameter types are narrower than what they accept.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Loose = (...args: any[]) => any;
/* eslint-enable @typescript-eslint/no-explicit-any */
const loose = <K extends string>(mod: unknown, ..._keys: K[]) => mod as Record<K, Loose>;

const {
  parseCvrfDocument,
  parseExploitStatus,
  parseFixedBuild,
  parseKevCatalog,
  selectCvrfDocuments,
  windowsProductEdition,
} = loose(
  await import("../utils/patches/msrcCvrf.js"),
  "parseCvrfDocument",
  "parseExploitStatus",
  "parseFixedBuild",
  "parseKevCatalog",
  "selectCvrfDocuments",
  "windowsProductEdition",
);
const { readDeviceWindowsOs, classifyExposure, compareDeviceExposure } = loose(
  await import("../utils/patches/patchExposure.js"),
  "readDeviceWindowsOs",
  "classifyExposure",
  "compareDeviceExposure",
);
const {
  validateDeploymentInput,
  decideDeploymentStep,
  targetUpdateFromJob,
  nextLocalTime,
  summarizeTargets,
} = loose(
  await import("../utils/patches/patchDeploymentRules.js"),
  "validateDeploymentInput",
  "decideDeploymentStep",
  "targetUpdateFromJob",
  "nextLocalTime",
  "summarizeTargets",
);

/** A monthly document shaped like api.msrc.microsoft.com/cvrf/v3.0/cvrf/{id}, cut down. */
function cvrfDoc() {
  return {
    ProductTree: {
      FullProductName: [
        { ProductID: "12390", Value: "Windows 11 Version 24H2 for x64-based Systems" },
        { ProductID: "20438", Value: "Windows 11 Version 25H2 for x64-based Systems" },
        { ProductID: "12436", Value: "Windows Server 2025" },
        { ProductID: "12437", Value: "Windows Server 2025 (Server Core installation)" },
        { ProductID: "11655", Value: "Microsoft Office LTSC 2024" },
        { ProductID: "251", Value: "Windows Defender" },
      ],
    },
    Vulnerability: [
      {
        CVE: "CVE-2026-1001",
        Title: { Value: "Windows Kernel Elevation of Privilege Vulnerability" },
        RevisionHistory: [{ Date: "2026-12-08T08:00:00" }],
        Threats: [
          { Type: 0, ProductID: ["12390"], Description: { Value: "Elevation of Privilege" } },
          { Type: 3, ProductID: ["12390"], Description: { Value: "Important" } },
          { Type: 3, ProductID: ["12436"], Description: { Value: "Critical" } },
          {
            Type: 1,
            ProductID: ["12390"],
            Description: {
              Value:
                "Publicly Disclosed:No;Exploited:Yes;Latest Software Release:Exploitation Detected",
            },
          },
        ],
        CVSSScoreSets: [
          { BaseScore: 7.8, ProductID: ["12390"] },
          { BaseScore: 8.8, ProductID: ["12436"] },
        ],
        Remediations: [
          // Cumulative update of 24H2 / 25H2 (same revision, two builds).
          {
            Type: 2,
            SubType: "Security Update",
            Description: { Value: "5135566" },
            ProductID: ["12390"],
            FixedBuild: "10.0.26100.10248",
          },
          {
            Type: 2,
            SubType: "Security Update",
            Description: { Value: "5135566" },
            ProductID: ["20438"],
            FixedBuild: "10.0.26200.10248",
          },
          // An out-of-band update listed later fixes it at a lower revision: any of them will do.
          {
            Type: 2,
            SubType: "Security Update",
            Description: { Value: "5141820" },
            ProductID: ["12390"],
            FixedBuild: "10.0.26100.10229",
          },
          // Hotpatch revisions are numbered apart: ignored.
          {
            Type: 2,
            SubType: "Security Hotpatch Update",
            Description: { Value: "5135659" },
            ProductID: ["12390"],
            FixedBuild: "10.0.26100.10185",
          },
          // Server 2025 shares build 26100 with another update.
          {
            Type: 2,
            SubType: "Security Update",
            Description: { Value: "5135570" },
            ProductID: ["12436", "12437"],
            FixedBuild: "10.0.26100.34034",
          },
          // Knowledge base article and release notes: not fixes.
          { Type: 3, SubType: "5135566", ProductID: ["12390"] },
          { Type: 6, Description: { Value: "5135566" }, ProductID: ["12390"] },
        ],
      },
      {
        CVE: "CVE-2026-1002",
        Title: { Value: "Microsoft Office Remote Code Execution Vulnerability" },
        Threats: [{ Type: 3, ProductID: ["11655"], Description: { Value: "Critical" } }],
        Remediations: [
          {
            Type: 2,
            SubType: "Security Update",
            Description: { Value: "5002700" },
            ProductID: ["11655"],
          },
        ],
      },
      {
        CVE: "CVE-2026-1003",
        Title: { Value: "Defender update" },
        Remediations: [
          { Type: 2, SubType: "Security Update", ProductID: ["251"], FixedBuild: "1.1.26100.4" },
        ],
      },
    ],
  };
}

describe("MSRC monthly document", () => {
  it("keeps Windows CVEs fixed by a build, per build and edition", () => {
    const { cves, fixes } = parseCvrfDocument(cvrfDoc(), { releasedAt: "2026-12-08T08:00:00Z" });
    expect(cves.map((c: { cveId: string }) => c.cveId)).toEqual(["CVE-2026-1001"]);
    const cve = cves[0];
    expect(cve).toMatchObject({
      title: "Windows Kernel Elevation of Privilege Vulnerability",
      impact: "Elevation of Privilege",
      severity: "critical",
      cvss: 8.8,
      exploited: true,
      publiclyDisclosed: false,
    });
    expect(cve.releasedAt).toBe("2026-12-08T08:00:00.000Z");
    const byKey = Object.fromEntries(
      fixes.map((f: { build: number; edition: string }) => [`${f.build}|${f.edition}`, f]),
    );
    expect(Object.keys(byKey).sort()).toEqual(["26100|client", "26100|server", "26200|client"]);
    expect(byKey["26100|client"]).toMatchObject({
      fixedUbr: 10229,
      kb: "KB5141820",
      kbs: ["KB5135566", "KB5141820"],
    });
    expect(byKey["26200|client"]).toMatchObject({ fixedUbr: 10248, kb: "KB5135566" });
    expect(byKey["26100|server"]).toMatchObject({ fixedUbr: 34034, kb: "KB5135570" });
    expect(byKey["26100|server"].products).toEqual([
      "Windows Server 2025",
      "Windows Server 2025 (Server Core installation)",
    ]);
  });

  it("reads builds, editions and exploit status", () => {
    expect(parseFixedBuild("10.0.19045.7943")).toEqual({
      major: 10,
      minor: 0,
      build: 19045,
      ubr: 7943,
    });
    expect(parseFixedBuild("Release Notes")).toBeNull();
    expect(windowsProductEdition("Windows Server 2022 (Server Core installation)")).toEqual({
      edition: "server",
    });
    expect(windowsProductEdition("Windows 10 Version 22H2 for 32-bit Systems")).toEqual({
      edition: "client",
    });
    expect(windowsProductEdition("Windows Admin Center")).toBeNull();
    expect(
      parseExploitStatus("Publicly Disclosed:Yes;Exploited:No;Latest Software Release:N/A"),
    ).toEqual({
      exploited: false,
      publiclyDisclosed: true,
    });
  });

  it("selects the documents of the period", () => {
    const index = {
      value: [
        {
          ID: "2025-Nov",
          InitialReleaseDate: "2025-11-11T08:00:00Z",
          CurrentReleaseDate: "2026-12-08T08:00:00Z",
        },
        {
          ID: "2026-Jan",
          InitialReleaseDate: "2026-01-13T08:00:00Z",
          CurrentReleaseDate: "2026-12-15T08:00:00Z",
        },
        {
          ID: "2026-Dec",
          InitialReleaseDate: "2026-12-08T08:00:00Z",
          CurrentReleaseDate: "2026-12-17T01:00:00Z",
        },
        { ID: "../evil", InitialReleaseDate: "2026-12-08T08:00:00Z" },
      ],
    };
    const docs = selectCvrfDocuments(index, {
      months: 12,
      now: Date.parse("2026-12-17T12:00:00Z"),
    });
    expect(docs.map((d: { id: string }) => d.id)).toEqual(["2026-Jan", "2026-Dec"]);
    expect(docs[1]).toMatchObject({
      revisedAt: "2026-12-17T01:00:00.000Z",
      url: "https://api.msrc.microsoft.com/cvrf/v3.0/cvrf/2026-Dec",
    });
  });

  it("reads the CISA KEV feed", () => {
    const kev = parseKevCatalog({
      catalogVersion: "2026.12.17",
      vulnerabilities: [
        {
          cveID: "CVE-2026-1001",
          dateAdded: "2026-12-10",
          dueDate: "2026-12-31",
          knownRansomwareCampaignUse: "Known",
        },
        { cveID: "not a cve" },
      ],
    });
    expect(kev.version).toBe("2026.12.17");
    expect([...kev.entries.keys()]).toEqual(["CVE-2026-1001"]);
    expect(kev.entries.get("CVE-2026-1001")).toMatchObject({
      dueDate: "2026-12-31",
      ransomware: true,
    });
  });
});

describe("Exposure of a machine", () => {
  it("reads the Windows build from the agent inventory", () => {
    expect(
      readDeviceWindowsOs({
        os: {
          name: "Microsoft Windows 11 Professionnel",
          build: "26200",
          ubr: 9974,
          displayVersion: "25H2",
        },
      }),
    ).toEqual({
      name: "Microsoft Windows 11 Professionnel",
      displayVersion: "25H2",
      build: 26200,
      ubr: 9974,
      edition: "client",
      version: "10.0.26200.9974",
    });
    expect(
      readDeviceWindowsOs(
        { os: { name: "Microsoft Windows Server 2025 Standard", version: "10.0.26100" } },
        { family: "serveurs" },
      ),
    ).toMatchObject({ build: 26100, ubr: null, edition: "server", version: null });
    expect(readDeviceWindowsOs({ os: { name: "Ubuntu 24.04" } }, { platform: "linux" })).toBeNull();
  });

  it("classifies against the catalog", () => {
    const serviced = new Set(["26200|client"]);
    const os = { build: 26200, ubr: 9974, edition: "client" };
    expect(
      classifyExposure({ os, counts: { total: 3 }, catalogReady: true, servicedBuilds: serviced })
        .status,
    ).toBe("vulnerable");
    expect(
      classifyExposure({ os, counts: null, catalogReady: true, servicedBuilds: serviced }).status,
    ).toBe("ok");
    expect(
      classifyExposure({ os, counts: null, catalogReady: false, servicedBuilds: serviced }),
    ).toEqual({
      status: "unknown",
      reason: "catalog",
    });
    expect(
      classifyExposure({ os: { ...os, ubr: null }, catalogReady: true, servicedBuilds: serviced })
        .reason,
    ).toBe("noBuild");
    expect(
      classifyExposure({
        os: { ...os, build: 22631 },
        catalogReady: true,
        servicedBuilds: serviced,
      }).status,
    ).toBe("unsupported");
  });

  it("sorts the most exposed machines first", () => {
    const rows = [
      { name: "b", exposure: { status: "ok" } },
      { name: "c", exposure: { status: "vulnerable", cves: 10, critical: 1, exploited: 0 } },
      { name: "a", exposure: { status: "vulnerable", cves: 2, critical: 0, exploited: 1 } },
      { name: "d", exposure: { status: "unknown" } },
    ];
    expect(rows.sort(compareDeviceExposure).map((r) => r.name)).toEqual(["a", "c", "d", "b"]);
  });
});

const ID1 = "029c6ffb-a559-4fba-8fa7-cb9db126e438";
const ID2 = "11111111-2222-4333-8444-555555555555";
const ID3 = "66666666-7777-4888-9999-000000000000";

describe("Deployment input", () => {
  const now = Date.parse("2026-12-17T10:00:00Z");

  it("normalises a deployment with a pilot wave", () => {
    const result = validateDeploymentInput(
      {
        name: "  Décembre  ",
        scope: "security",
        kbs: ["5143579", "kb5143579", "KB5135566"],
        targets: [
          { family: "ordinateurs", id: ID1 },
          { family: "ordinateurs", id: ID1 },
          { family: "serveurs", id: ID2 },
          { family: "ordinateurs", id: ID3 },
        ],
        pilotKeys: [`ordinateurs:${ID1}`],
        waveDelayHours: 48,
        reboot: "scheduled",
        rebootTime: "7:30",
        timeZone: "Europe/Paris",
      },
      { now },
    );
    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      name: "Décembre",
      content: { scope: "security", kbs: ["KB5143579", "KB5135566"] },
      waves: [
        { index: 1, delayHours: 0 },
        { index: 2, delayHours: 48 },
      ],
      haltOnFailure: true,
      reboot: "scheduled",
      rebootTime: "07:30",
      jobExpiryHours: 24,
      startAt: "2026-12-17T10:00:00.000Z",
    });
    expect(result.value.targets.map((t: { key: string; wave: number }) => [t.key, t.wave])).toEqual(
      [
        [`ordinateurs:${ID1}`, 1],
        [`serveurs:${ID2}`, 2],
        [`ordinateurs:${ID3}`, 2],
      ],
    );
  });

  it("refuses what cannot run", () => {
    const base = { targets: [{ family: "ordinateurs", id: ID1 }] };
    expect(validateDeploymentInput({ ...base, targets: [] }, { now }).field).toBe("targets");
    expect(
      validateDeploymentInput({ targets: [{ family: "imprimantes", id: ID1 }] }, { now }).field,
    ).toBe("targets");
    expect(validateDeploymentInput({ ...base, kbs: ["KB12"] }, { now }).field).toBe("kbs");
    expect(validateDeploymentInput({ ...base, scope: "drivers" }, { now }).field).toBe("scope");
    expect(
      validateDeploymentInput({ ...base, startAt: "2026-12-16T10:00:00Z" }, { now }).field,
    ).toBe("startAt");
    expect(
      validateDeploymentInput({ ...base, reboot: "scheduled", rebootTime: "25:00" }, { now }).field,
    ).toBe("rebootTime");
    expect(
      validateDeploymentInput({ ...base, pilotKeys: [`ordinateurs:${ID1}`] }, { now }).field,
    ).toBe("pilotKeys");
    expect(validateDeploymentInput({ ...base, jobExpiryHours: 500 }, { now }).field).toBe(
      "jobExpiryHours",
    );
  });
});

describe("Deployment dispatcher", () => {
  const now = Date.parse("2026-12-17T10:00:00Z");
  const twoWaves = {
    status: "running",
    start_at: "2026-12-16T10:00:00Z",
    current_wave: 1,
    wave_started_at: "2026-12-16T10:00:00Z",
    halt_on_failure: true,
    waves: [
      { index: 1, delayHours: 0 },
      { index: 2, delayHours: 48 },
    ],
  };

  it("waits for the start date, then dispatches the first wave", () => {
    const scheduled = { ...twoWaves, status: "scheduled", start_at: "2026-12-18T10:00:00Z" };
    expect(decideDeploymentStep(scheduled, [{ wave: 1, status: "pending" }], { now }).action).toBe(
      "wait",
    );
    expect(
      decideDeploymentStep(
        { ...scheduled, start_at: "2026-12-17T09:00:00Z" },
        [{ wave: 1, status: "pending" }],
        { now },
      ),
    ).toEqual({ action: "dispatch", wave: 1 });
  });

  it("moves to the next wave after the delay, or pauses on a pilot failure", () => {
    const pilotDone = [
      { wave: 1, status: "succeeded" },
      { wave: 1, status: "offline" },
      { wave: 2, status: "pending" },
    ];
    expect(decideDeploymentStep(twoWaves, pilotDone, { now }).action).toBe("wait");
    expect(decideDeploymentStep(twoWaves, pilotDone, { now: now + 24 * 3_600_000 })).toEqual({
      action: "advance",
      wave: 2,
    });
    const pilotFailed = [{ wave: 1, status: "partial" }, ...pilotDone.slice(1)];
    expect(decideDeploymentStep(twoWaves, pilotFailed, { now })).toEqual({
      action: "pause",
      wave: 1,
      failures: 1,
    });
    expect(
      decideDeploymentStep({ ...twoWaves, halt_on_failure: false }, pilotFailed, { now }).action,
    ).toBe("wait");
    expect(
      decideDeploymentStep(
        twoWaves,
        [
          { wave: 1, status: "queued" },
          { wave: 2, status: "pending" },
        ],
        { now },
      ).action,
    ).toBe("wait");
  });

  it("completes once the last wave and the scheduled reboots are done", () => {
    const last = { ...twoWaves, current_wave: 2 };
    const done = [
      { wave: 1, status: "succeeded" },
      { wave: 2, status: "failed" },
    ];
    expect(decideDeploymentStep(last, done, { now }).action).toBe("complete");
    expect(decideDeploymentStep(last, done, { now, pendingReboots: 1 }).action).toBe("wait");
    expect(decideDeploymentStep({ ...last, status: "paused" }, done, { now }).action).toBe("none");
  });

  it("reads the outcome of the RMM job", () => {
    expect(
      targetUpdateFromJob({ status: "queued", expires_at: "2026-12-18T00:00:00Z" }, { now }),
    ).toBeNull();
    expect(
      targetUpdateFromJob({ status: "queued", expires_at: "2026-12-17T09:00:00Z" }, { now }),
    ).toMatchObject({
      status: "offline",
      expireJob: true,
    });
    expect(
      targetUpdateFromJob(
        { status: "sent", sent_at: "2026-12-17T09:55:00Z", timeout_seconds: 7200 },
        { now },
      ),
    ).toEqual({
      status: "running",
    });
    expect(
      targetUpdateFromJob(
        { status: "sent", sent_at: "2026-12-17T05:00:00Z", timeout_seconds: 7200 },
        { now },
      ),
    ).toMatchObject({
      status: "failed",
      loseJob: true,
    });
    expect(
      targetUpdateFromJob(
        { status: "succeeded", result: { installed: 2, failed: 0, rebootRequired: true } },
        { now },
      ),
    ).toMatchObject({ status: "succeeded", installed: 2, rebootRequired: true });
    expect(
      targetUpdateFromJob({ status: "succeeded", result: { installed: 1, failed: 1 } }, { now })
        .status,
    ).toBe("partial");
    expect(
      targetUpdateFromJob({ status: "succeeded", result: { installed: 0, failed: 0 } }, { now })
        .status,
    ).toBe("not_needed");
    expect(
      targetUpdateFromJob(
        { status: "failed", error: "None of the requested updates is pending." },
        { now },
      ).status,
    ).toBe("not_needed");
    expect(targetUpdateFromJob({ status: "expired" }, { now }).status).toBe("offline");
  });

  it("finds the next scheduled reboot in the deployment's time zone", () => {
    // 10:00 UTC = 11:00 in Paris: 22:00 Paris is 21:00 UTC the same day.
    expect(nextLocalTime(now, "22:00", "Europe/Paris").toISOString()).toBe(
      "2026-12-17T21:00:00.000Z",
    );
    // Already past 07:00 in Paris: the next morning.
    expect(nextLocalTime(now, "07:00", "Europe/Paris").toISOString()).toBe(
      "2026-12-18T06:00:00.000Z",
    );
    // Summer time: 22:00 Paris is 20:00 UTC.
    expect(
      nextLocalTime(Date.parse("2026-07-01T10:00:00Z"), "22:00", "Europe/Paris").toISOString(),
    ).toBe("2026-07-01T20:00:00.000Z");
  });

  it("counts targets per state", () => {
    expect(
      summarizeTargets([{ status: "succeeded" }, { status: "queued" }, { status: "failed" }]),
    ).toEqual({
      total: 3,
      succeeded: 1,
      queued: 1,
      failed: 1,
      done: 2,
    });
  });
});

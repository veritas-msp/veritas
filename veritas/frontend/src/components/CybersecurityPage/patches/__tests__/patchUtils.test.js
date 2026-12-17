import { describe, expect, it } from "vitest";
import { PATCHES_COPY, getPatchesCopy } from "../patchesI18n";
import {
  affectedDevicesForCve,
  buildDeploymentPayload,
  contentLabel,
  deploymentDraftError,
  filterCves,
  filterDevices,
  parseKbList,
  parsePausedReason,
  rebootLabel,
  sortDevices,
  wavesLabel,
} from "../patchUtils";

const fr = getPatchesCopy("fr");

const device = (over = {}) => ({
  key: `ordinateurs:${over.id || "a"}`,
  family: "ordinateurs",
  id: "a",
  name: "PC-A",
  clientId: 1,
  clientName: "Dupont LTD",
  os: {
    name: "Windows 11 Pro",
    displayVersion: "25H2",
    build: 26200,
    ubr: 8737,
    edition: "client",
  },
  pending: { total: 0, security: 0, kbs: [] },
  exposure: { status: "ok", cves: 0, critical: 0, exploited: 0 },
  ...over,
});

const draft = (over = {}) => ({
  name: "",
  targetKeys: new Set(["ordinateurs:a", "serveurs:b"]),
  scope: "security",
  kbsText: "",
  startMode: "now",
  startAt: "",
  pilot: false,
  pilotKeys: new Set(),
  waveDelayHours: 24,
  haltOnFailure: true,
  jobExpiryHours: 24,
  reboot: "never",
  rebootTime: "22:00",
  ...over,
});

describe("patches i18n", () => {
  it("has every key in every language", () => {
    const keys = (obj, prefix = "") =>
      Object.entries(obj).flatMap(([k, v]) =>
        v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
      );
    const reference = keys(PATCHES_COPY.fr).sort();
    for (const locale of ["en", "de", "it", "es"]) {
      expect(keys(PATCHES_COPY[locale]).sort()).toEqual(reference);
    }
  });
});

describe("filterDevices", () => {
  const list = [
    device({ id: "a", name: "PC-A", exposure: { status: "vulnerable", exploited: 2, cves: 9 } }),
    device({
      id: "b",
      name: "SRV-B",
      clientId: 2,
      clientName: "Martin",
      exposure: { status: "ok" },
    }),
    device({ id: "c", name: "PC-Ç", exposure: { status: "unknown", reason: "noBuild" } }),
  ].map((d) => ({ ...d, key: `ordinateurs:${d.id}` }));

  it("filters by state, exploited CVEs, company and accent-free search", () => {
    expect(filterDevices(list, { status: "vulnerable" }).map((d) => d.id)).toEqual(["a"]);
    expect(filterDevices(list, { status: "exploited" }).map((d) => d.id)).toEqual(["a"]);
    expect(filterDevices(list, { clientId: "2" }).map((d) => d.id)).toEqual(["b"]);
    expect(filterDevices(list, { q: "pc-c" }).map((d) => d.id)).toEqual(["c"]);
    expect(filterDevices(list, { q: "martin" }).map((d) => d.id)).toEqual(["b"]);
  });

  it("keeps the most exposed first by default", () => {
    expect(sortDevices(list).map((d) => d.id)).toEqual(["a", "c", "b"]);
    expect(sortDevices(list, "name", "desc").map((d) => d.id)).toEqual(["b", "c", "a"]);
  });
});

describe("affectedDevicesForCve", () => {
  it("matches build and edition, below the fixed revision", () => {
    const cve = { fixes: [{ build: 26100, edition: "server", fixedUbr: 6000 }] };
    const list = [
      device({ id: "a", os: { build: 26100, ubr: 5000, edition: "server" } }),
      device({ id: "b", os: { build: 26100, ubr: 5000, edition: "client" } }),
      device({ id: "c", os: { build: 26100, ubr: 6000, edition: "server" } }),
      device({ id: "d", os: { build: 26100, ubr: null, edition: "server" } }),
    ];
    expect(affectedDevicesForCve(cve, list).map((d) => d.id)).toEqual(["a"]);
  });
});

describe("filterCves", () => {
  const cves = [
    {
      cveId: "CVE-2026-1",
      title: "Kernel",
      severity: "critical",
      exploited: false,
      kev: false,
      kbs: [],
    },
    {
      cveId: "CVE-2026-2",
      title: "SMB",
      severity: "important",
      exploited: true,
      kev: false,
      kbs: ["KB1"],
    },
    {
      cveId: "CVE-2026-3",
      title: "Hyper-V",
      severity: "important",
      exploited: false,
      kev: true,
      kbs: [],
    },
  ];
  it("filters exploited (or CISA listed), critical and text", () => {
    expect(filterCves(cves, { filter: "exploited" }).map((c) => c.cveId)).toEqual([
      "CVE-2026-2",
      "CVE-2026-3",
    ]);
    expect(filterCves(cves, { filter: "critical" }).map((c) => c.cveId)).toEqual(["CVE-2026-1"]);
    expect(filterCves(cves, { q: "kb1" }).map((c) => c.cveId)).toEqual(["CVE-2026-2"]);
  });
});

describe("parseKbList", () => {
  it("normalizes and rejects what is not a KB", () => {
    expect(parseKbList("KB5143579, 5135566 kb5135566")).toEqual(["KB5143579", "KB5135566"]);
    expect(parseKbList("")).toEqual([]);
    expect(parseKbList("KB12, KB5143579")).toBeNull();
  });
});

describe("deployment dialog", () => {
  it("reports the first problem", () => {
    expect(deploymentDraftError(draft({ targetKeys: new Set() }))).toBe("targets");
    expect(deploymentDraftError(draft({ scope: "kbs", kbsText: "" }))).toBe("kbs");
    expect(deploymentDraftError(draft({ scope: "kbs", kbsText: "nope" }))).toBe("kbs");
    expect(deploymentDraftError(draft({ pilot: true }))).toBe("pilot");
    expect(
      deploymentDraftError(
        draft({ pilot: true, pilotKeys: new Set(["ordinateurs:a", "serveurs:b"]) }),
      ),
    ).toBe("pilot");
    expect(deploymentDraftError(draft({ startMode: "at", startAt: "2020-01-01T10:00" }))).toBe(
      "startAt",
    );
    expect(deploymentDraftError(draft({ reboot: "scheduled", rebootTime: "" }))).toBe("rebootTime");
    expect(deploymentDraftError(draft())).toBeNull();
  });

  it("builds the request body", () => {
    const body = buildDeploymentPayload(
      draft({
        name: "  Décembre ",
        scope: "kbs",
        kbsText: "5143579",
        pilot: true,
        pilotKeys: new Set(["ordinateurs:a", "ordinateurs:zz"]),
        waveDelayHours: "12",
        reboot: "scheduled",
        rebootTime: "23:30",
      }),
      { locale: "fr", timeZone: "Europe/Paris" },
    );
    expect(body).toEqual({
      name: "Décembre",
      scope: "security",
      kbs: ["KB5143579"],
      targets: [
        { family: "ordinateurs", id: "a" },
        { family: "serveurs", id: "b" },
      ],
      reboot: "scheduled",
      rebootTime: "23:30",
      jobExpiryHours: 24,
      timeZone: "Europe/Paris",
      locale: "fr",
      pilotKeys: ["ordinateurs:a"],
      waveDelayHours: 12,
      haltOnFailure: true,
    });
    const now = buildDeploymentPayload(draft({ scope: "all" }), { locale: "en", timeZone: "UTC" });
    expect(now.scope).toBe("all");
    expect(now.startAt).toBeUndefined();
    expect(now.pilotKeys).toBeUndefined();
  });
});

describe("labels", () => {
  it("describes content, reboot, waves and pauses", () => {
    expect(contentLabel(fr, { scope: "security" })).toBe("Mises à jour de sécurité");
    expect(contentLabel(fr, { scope: "security", kbs: ["KB1", "KB2"] })).toBe("KB : KB1, KB2");
    expect(rebootLabel(fr, { reboot: "scheduled", rebootTime: "22:00" })).toBe(
      "Si nécessaire, à 22:00",
    );
    expect(wavesLabel(fr, { waves: [{ index: 1 }] })).toBe("Une seule vague");
    expect(
      wavesLabel(fr, { waves: [{ index: 1 }, { index: 2, delayHours: 24 }], haltOnFailure: true }),
    ).toBe("Pilote, puis le reste 24 h après · arrêt si le pilote échoue");
    expect(parsePausedReason("wave_failed:1:3")).toEqual({ wave: 1, failures: 3 });
    expect(parsePausedReason(null)).toBeNull();
  });
});

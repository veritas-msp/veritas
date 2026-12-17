import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock("../middleware/permissions.js", () => ({
  requireAnyPermission: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const {
  validateJobRequest: validateJobRequestRaw,
  stripNulChars,
  sanitizeJobProgress,
} = await import("../routes/rmm/rmmJobs.js");
// The function returns either a job or { error }: tests read both shapes.
type JobCheck = {
  kind?: string;
  timeoutSeconds?: number;
  error?: string;
  payload: Record<string, unknown>;
};
const validateJobRequest = validateJobRequestRaw as (...args: unknown[]) => JobCheck;

describe("actions RMM à distance : validation", () => {
  it("accepte un script dans un interpréteur de la plateforme", () => {
    const ok = validateJobRequest(
      "script",
      { shell: "powershell", body: "Get-Date", timeoutSeconds: 99999 },
      "windows",
    );
    expect(ok.kind).toBe("script");
    expect(ok.timeoutSeconds).toBe(3600);
    expect(ok.payload.body).toBe("Get-Date");
  });

  it("refuse un interpréteur absent de la plateforme et un script vide", () => {
    expect(validateJobRequest("script", { shell: "bash", body: "ls" }, "windows").error).toMatch(
      /not available/,
    );
    expect(
      validateJobRequest("script", { shell: "powershell", body: "ls" }, "linux").error,
    ).toMatch(/not available/);
    expect(validateJobRequest("script", { shell: "bash", body: "   " }, "linux").error).toMatch(
      /empty/,
    );
    expect(
      validateJobRequest("script", { shell: "zsh", body: "x".repeat(70_000) }, "macos").error,
    ).toMatch(/too long/);
  });

  it("prend l'interpréteur par défaut de la plateforme", () => {
    expect(validateJobRequest("script", { body: "uptime" }, "macos").payload.shell).toBe("zsh");
    expect(validateJobRequest("script", { body: "uptime" }, "linux").payload.shell).toBe("bash");
  });

  it("borne le redémarrage et l'arrêt", () => {
    const r = validateJobRequest("power", { action: "reboot", delaySeconds: 999999 }, "linux");
    expect(r.payload).toEqual({ action: "reboot", delaySeconds: 3600, message: null });
    expect(validateJobRequest("power", { action: "format" }, "linux").error).toBeTruthy();
  });

  it("refuse les noms de service et de paquet qui pourraient injecter une commande", () => {
    expect(
      validateJobRequest("service.control", { name: "nginx; rm -rf /", action: "restart" }, "linux")
        .error,
    ).toBeTruthy();
    expect(
      validateJobRequest("service.control", { name: "Spooler", action: "delete" }, "windows").error,
    ).toBeTruthy();
    expect(
      validateJobRequest("service.control", { name: "Spooler", action: "restart" }, "windows")
        .payload.name,
    ).toBe("Spooler");
    expect(
      validateJobRequest("software.install", { id: "7zip.7zip && calc" }, "windows").error,
    ).toBeTruthy();
    expect(validateJobRequest("software.install", { id: "$(reboot)" }, "linux").error).toBeTruthy();
    expect(
      validateJobRequest("software.install", { id: "Mozilla.Firefox" }, "windows").payload.id,
    ).toBe("Mozilla.Firefox");
    expect(
      validateJobRequest("software.uninstall", { id: "Google Chrome" }, "macos").payload.id,
    ).toBe("Google Chrome");
  });

  it("limite les mises à jour et les PID", () => {
    expect(
      validateJobRequest("updates.install", { scope: "everything" }, "windows").payload.scope,
    ).toBe("security");
    expect(
      validateJobRequest("updates.install", { scope: "all", reboot: "if_required" }, "linux")
        .payload,
    ).toEqual({
      scope: "all",
      reboot: "if_required",
    });
    expect(validateJobRequest("process.kill", { pid: 0 }, "linux").error).toBeTruthy();
    expect(validateJobRequest("process.kill", { pid: 1 }, "linux").error).toBeTruthy();
    expect(validateJobRequest("process.kill", { pid: "12abc" }, "linux").error).toBeTruthy();
    expect(
      validateJobRequest("process.kill", { pid: 4242, name: "chrome" }, "linux").payload.pid,
    ).toBe(4242);
    expect(validateJobRequest("unknown.kind", {}, "linux").error).toMatch(/Unknown/);
  });
});

describe("logiciels : installation et désinstallation", () => {
  it("désinstalle un programme de l'inventaire sous son nom affiché, parenthèses comprises", () => {
    for (const name of [
      "7-Zip 24.08 (x64)",
      "Microsoft Visual C++ 2015-2022 Redistributable (x64) - 14.40.33810",
      "Mozilla Firefox (x64 fr)",
      "Notepad++ (64-bit x64)",
      "Adobe Acrobat Reader DC – Français",
      "AnyDesk, Inc. Client & Viewer®",
    ]) {
      const job = validateJobRequest(
        "software.uninstall",
        { id: name, name, version: "1.0" },
        "windows",
      );
      expect(job.error).toBeUndefined();
      expect(job.payload).toMatchObject({ id: name, name, version: "1.0" });
    }
  });

  it("refuse en désinstallation les caractères de contrôle, un tiret initial et un chemin sur Mac", () => {
    expect(
      validateJobRequest("software.uninstall", { id: "App\nrm" }, "windows").error,
    ).toBeTruthy();
    expect(validateJobRequest("software.uninstall", { id: "--purge" }, "linux").error).toBeTruthy();
    expect(
      validateJobRequest("software.uninstall", { id: "../System" }, "macos").error,
    ).toBeTruthy();
    expect(validateJobRequest("software.uninstall", { id: "Foo/Bar" }, "macos").error).toBeTruthy();
    // Windows names may hold a slash ("… Visual Studio/.NET Log Collection Tool").
    expect(
      validateJobRequest("software.uninstall", { id: "Studio/.NET Tool" }, "windows").error,
    ).toBeUndefined();
  });

  it("refuse en installation un ID coupé par winget et nomme l'action d'après le logiciel", () => {
    expect(
      validateJobRequest(
        "software.install",
        { id: "Microsoft.VisualStudio.2022.Build…" },
        "windows",
      ).error,
    ).toBeTruthy();
    const job = validateJobRequest(
      "software.install",
      { id: "Mozilla.Firefox", name: "Mozilla Firefox", manager: "winget" },
      "windows",
    ) as JobCheck & { label?: string };
    expect(job.payload).toEqual({
      id: "Mozilla.Firefox",
      name: "Mozilla Firefox",
      manager: "winget",
    });
    expect(job.label).toBe("Install Mozilla Firefox");
  });
});

describe("progression envoyée par l'agent", () => {
  const sanitize = sanitizeJobProgress as (body: unknown) => {
    phase: string;
    percent: number | null;
    detail: string | null;
  } | null;

  it("garde l'étape, borne le pourcentage et coupe le détail", () => {
    expect(sanitize({ phase: "download", percent: 45.67, detail: "22.8 MB / 50.0 MB" })).toEqual({
      phase: "download",
      percent: 45.7,
      detail: "22.8 MB / 50.0 MB",
    });
    expect(sanitize({ phase: "INSTALL", percent: 180 })?.percent).toBe(100);
    expect(sanitize({ phase: "install", percent: -3 })?.percent).toBe(0);
    expect(sanitize({ phase: "uninstall", percent: null })?.percent).toBeNull();
    expect(sanitize({ phase: "install", percent: "abc" })?.percent).toBeNull();
    expect(sanitize({ phase: "install", detail: "x".repeat(500) })?.detail).toHaveLength(120);
  });

  it("ignore une étape inconnue ou absente", () => {
    expect(sanitize({ phase: "format-disk", percent: 10 })).toBeNull();
    expect(sanitize({})).toBeNull();
    expect(sanitize(null)).toBeNull();
  });
});

describe("agent results PostgreSQL can store", () => {
  it("drops NUL characters anywhere in a listing", () => {
    const nul = String.fromCharCode(0);
    const cleaned = stripNulChars({
      services: [{ name: `Svc${nul}`, displayName: `Driver${nul}x`, canStop: true }],
    });
    expect(cleaned).toEqual({ services: [{ name: "Svc", displayName: "Driverx", canStop: true }] });
    expect(JSON.stringify(cleaned)).not.toContain("\u0000");
  });
});

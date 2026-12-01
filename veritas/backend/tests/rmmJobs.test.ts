import { describe, expect, it, vi } from "vitest";

vi.mock("../database/db.js", () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock("../middleware/permissions.js", () => ({
  requireAnyPermission: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));

const { validateJobRequest: validateJobRequestRaw, stripNulChars } =
  await import("../routes/rmm/rmmJobs.js");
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

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getSetupStatus } from "../../../api/platform/setup";
import SetupAvailabilityScreen from "../SetupAvailabilityScreen";
import { databaseUnavailable, diagnoseSetupStatusFailure } from "../setupAvailability";
import { setupTranslations } from "../setupTranslations";

const REASONS = [
  "offline",
  "refused",
  "timeout",
  "gateway",
  "unavailable",
  "crashed",
  "notFound",
  "notApi",
  "unexpected",
  "database",
];

function respond(body, { status = 200, contentType = "application/json" } = {}) {
  return new Response(body, { status, headers: { "content-type": contentType } });
}

async function failureOf(promise) {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error("getSetupStatus aurait dû échouer");
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("getSetupStatus", () => {
  it("renvoie l'état quand l'API répond en JSON", async () => {
    vi.stubGlobal("fetch", async () => respond(JSON.stringify({ needsSetup: false })));
    await expect(getSetupStatus()).resolves.toEqual({ needsSetup: false });
  });

  it("signale l'absence de réponse", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const err = await failureOf(getSetupStatus());
    expect(err.failure).toBe("network");
  });

  it("signale l'attente trop longue", async () => {
    vi.stubGlobal(
      "fetch",
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const err = await failureOf(getSetupStatus({ timeoutMs: 5 }));
    expect(err.failure).toBe("timeout");
  });

  it("garde le code HTTP d'une réponse en erreur", async () => {
    vi.stubGlobal("fetch", async () =>
      respond("<html>Bad Gateway</html>", { status: 502, contentType: "text/html" }),
    );
    const err = await failureOf(getSetupStatus());
    expect(err.failure).toBe("http");
    expect(err.status).toBe(502);
  });

  it("repère une page web servie à la place de l'API", async () => {
    vi.stubGlobal("fetch", async () =>
      respond("<!doctype html><html></html>", { contentType: "text/html; charset=utf-8" }),
    );
    const err = await failureOf(getSetupStatus());
    expect(err.failure).toBe("notJson");
  });
});

describe("diagnoseSetupStatusFailure", () => {
  it.each([
    [{ failure: "network" }, "refused"],
    [{ failure: "timeout" }, "timeout"],
    [{ failure: "notJson", status: 200 }, "notApi"],
    [{ failure: "http", status: 502 }, "gateway"],
    [{ failure: "http", status: 504 }, "gateway"],
    [{ failure: "http", status: 503 }, "unavailable"],
    [{ failure: "http", status: 500 }, "crashed"],
    [{ failure: "http", status: 404 }, "notFound"],
    [{ failure: "http", status: 418 }, "unexpected"],
  ])("%o → %s", (err, reason) => {
    expect(diagnoseSetupStatusFailure(err).reason).toBe(reason);
  });

  it("dit d'abord que le navigateur est hors ligne", () => {
    const diagnosis = diagnoseSetupStatusFailure({ failure: "network" }, { online: false });
    expect(diagnosis.reason).toBe("offline");
  });
});

describe("textes de l'écran d'indisponibilité", () => {
  it.each(Object.keys(setupTranslations))(
    "%s : un titre et une petite phrase par cas",
    (locale) => {
      const copy = setupTranslations[locale].availability;
      for (const reason of REASONS) {
        expect(copy.reasons[reason]?.title, `${locale}.${reason}.title`).toBeTruthy();
        const body = copy.reasons[reason]?.body || "";
        expect(body, `${locale}.${reason}.body`).toBeTruthy();
        expect(body.length, `${locale}.${reason}.body reste court`).toBeLessThanOrEqual(80);
      }
      expect(copy.hint).toBeUndefined();
    },
  );
});

describe("SetupAvailabilityScreen", () => {
  it("affiche le titre et la phrase du cas rencontré, sans détail technique", () => {
    const copy = setupTranslations.fr.availability;
    const { container } = render(
      <SetupAvailabilityScreen
        diagnosis={diagnoseSetupStatusFailure({ failure: "http", status: 502 })}
        copy={copy}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByRole("heading").textContent).toBe(copy.reasons.gateway.title);
    expect(screen.getByText(copy.reasons.gateway.body)).toBeTruthy();
    expect(container.textContent).not.toMatch(/HTTP|GET|setup\/status/);
  });

  it("indique la base de données quand seul PostgreSQL manque", () => {
    const copy = setupTranslations.en.availability;
    render(
      <SetupAvailabilityScreen diagnosis={databaseUnavailable()} copy={copy} onRetry={() => {}} />,
    );
    expect(screen.getByRole("heading").textContent).toBe(copy.reasons.database.title);
  });
});

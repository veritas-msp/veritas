import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getSetupStatus } from "../../../api/platform/setup";
import SetupAvailabilityScreen from "../SetupAvailabilityScreen";
import {
  databaseUnavailable,
  describeSetupFailure,
  diagnoseSetupStatusFailure,
} from "../setupAvailability";
import { interpolate, setupTranslations } from "../setupTranslations";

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
    expect(err.url).toMatch(/\/setup\/status$/);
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
    expect(err.contentType).toBe("text/html");
  });
});

describe("diagnoseSetupStatusFailure", () => {
  const url = "http://localhost:3001/api/setup/status";

  it.each([
    [{ failure: "network" }, "refused"],
    [{ failure: "timeout" }, "timeout"],
    [{ failure: "notJson", status: 200, contentType: "text/html" }, "notApi"],
    [{ failure: "http", status: 502 }, "gateway"],
    [{ failure: "http", status: 504 }, "gateway"],
    [{ failure: "http", status: 503 }, "unavailable"],
    [{ failure: "http", status: 500 }, "crashed"],
    [{ failure: "http", status: 404 }, "notFound"],
    [{ failure: "http", status: 418 }, "unexpected"],
  ])("%o → %s", (err, reason) => {
    expect(diagnoseSetupStatusFailure({ ...err, url }).reason).toBe(reason);
  });

  it("dit d'abord que le navigateur est hors ligne", () => {
    const diagnosis = diagnoseSetupStatusFailure({ failure: "network", url }, { online: false });
    expect(diagnosis.reason).toBe("offline");
  });

  it("décrit la requête et ce qu'elle a donné", () => {
    const copy = setupTranslations.en.availability;
    const gateway = diagnoseSetupStatusFailure({ failure: "http", status: 502, url });
    expect(describeSetupFailure(gateway, copy, interpolate)).toBe(
      `GET ${url} → HTTP 502 Bad Gateway`,
    );
    const timeout = diagnoseSetupStatusFailure({ failure: "timeout", url });
    expect(describeSetupFailure(timeout, copy, interpolate)).toBe(
      `GET ${url} → no answer after 15 s`,
    );
  });
});

describe("textes de l'écran d'indisponibilité", () => {
  it.each(Object.keys(setupTranslations))("%s : un titre et un texte pour chaque cas", (locale) => {
    const copy = setupTranslations[locale].availability;
    for (const reason of REASONS) {
      expect(copy.reasons[reason]?.title, `${locale}.${reason}.title`).toBeTruthy();
      expect(copy.reasons[reason]?.body, `${locale}.${reason}.body`).toBeTruthy();
    }
    expect(copy.detailNoResponse).toContain("{{request}}");
    expect(copy.detailTimeout).toContain("{{seconds}}");
    expect(copy.detailNotJson).toContain("{{contentType}}");
    expect(copy.hint).toBeUndefined();
  });
});

describe("SetupAvailabilityScreen", () => {
  it("affiche le message du cas rencontré et la requête en échec", () => {
    const copy = setupTranslations.fr.availability;
    render(
      <SetupAvailabilityScreen
        diagnosis={diagnoseSetupStatusFailure({
          failure: "http",
          status: 502,
          url: "https://veritas.test/api/setup/status",
        })}
        copy={copy}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByRole("heading").textContent).toBe(copy.reasons.gateway.title);
    expect(
      screen.getByText("GET https://veritas.test/api/setup/status → HTTP 502 Bad Gateway"),
    ).toBeTruthy();
  });

  it("indique la base de données quand seul PostgreSQL manque", () => {
    const copy = setupTranslations.en.availability;
    render(
      <SetupAvailabilityScreen diagnosis={databaseUnavailable()} copy={copy} onRetry={() => {}} />,
    );
    expect(screen.getByRole("heading").textContent).toBe(copy.reasons.database.title);
  });
});

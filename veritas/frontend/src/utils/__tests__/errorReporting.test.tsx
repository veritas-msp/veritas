import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppErrorBoundary from "../../components/Misc/ErrorBoundary/AppErrorBoundary";
import { reportError, resetErrorReporting } from "../errorReporting";

const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));

beforeEach(() => {
  resetErrorReporting();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function sentBodies(): Record<string, unknown>[] {
  return fetchMock.mock.calls.map((call) => {
    const init = (call as unknown as [string, RequestInit])[1];
    return JSON.parse(String(init.body));
  });
}

describe("reportError", () => {
  it("envoie le message, la pile et la page", () => {
    reportError(new Error("boom"));
    const [body] = sentBodies();
    expect(body).toMatchObject({ message: "boom", source: "error", path: "/" });
    expect(String(body?.stack)).toContain("boom");
  });

  it("n'envoie la même erreur qu'une fois par minute", () => {
    reportError(new Error("boucle"));
    reportError(new Error("boucle"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("plafonne le nombre de rapports par page", () => {
    for (let i = 0; i < 50; i += 1) reportError(new Error(`erreur ${i}`));
    expect(fetchMock).toHaveBeenCalledTimes(20);
  });

  it("ignore le bruit des extensions et de ResizeObserver", () => {
    reportError("ResizeObserver loop completed with undelivered notifications.");
    reportError(Object.assign(new Error("x"), { stack: "at chrome-extension://abc/x.js" }));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("AppErrorBoundary", () => {
  function Crash(): never {
    throw new Error("rendu cassé");
  }

  it("affiche un message avec une issue au lieu d'une page blanche, et signale l'erreur", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AppErrorBoundary>
        <Crash />
      </AppErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Recharger|Reload/ })).toBeTruthy();
    const [body] = sentBodies();
    expect(body).toMatchObject({ message: "rendu cassé", source: "react" });
    expect(String(body?.componentStack)).toContain("Crash");
  });

  it("n'affiche rien de particulier quand tout va bien", () => {
    render(
      <AppErrorBoundary>
        <p>contenu</p>
      </AppErrorBoundary>,
    );
    expect(screen.getByText("contenu")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

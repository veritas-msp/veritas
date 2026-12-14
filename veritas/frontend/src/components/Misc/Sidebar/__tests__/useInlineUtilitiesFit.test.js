import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { INLINE_UTILITIES_EXTRA_PX, useInlineUtilitiesFit } from "../useInlineUtilitiesFit";

// La barre : `width` est la largeur de la zone des icônes, `contentEnd` la position du repère après la dernière icône.
let layout;
let resizeCallbacks;
let frames;

function makeRefs() {
  const nav = document.createElement("div");
  Object.defineProperty(nav, "clientWidth", { get: () => layout.width });
  nav.scrollLeft = 0;
  nav.getBoundingClientRect = () => ({ left: 0 });
  const end = document.createElement("span");
  end.getBoundingClientRect = () => ({ left: layout.contentEnd });
  nav.appendChild(end);
  return { navRef: { current: nav }, endRef: { current: end } };
}

function resizeTo(width) {
  layout.width = width;
  act(() => {
    resizeCallbacks.forEach((callback) => callback());
    const pending = frames.splice(0);
    pending.forEach((callback) => callback());
  });
}

beforeEach(() => {
  layout = { width: 1000, contentEnd: 600 };
  resizeCallbacks = [];
  frames = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback) {
        resizeCallbacks.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("requestAnimationFrame", (callback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useInlineUtilitiesFit", () => {
  it("affiche Recherche et Aide quand il reste la place d'un bouton", () => {
    const { navRef, endRef } = makeRefs();
    const { result } = renderHook(() => useInlineUtilitiesFit(true, navRef, endRef));
    expect(result.current).toBe(true);
  });

  it("garde le menu « … » quand la place manque", () => {
    layout.width = layout.contentEnd + INLINE_UTILITIES_EXTRA_PX - 1;
    const { navRef, endRef } = makeRefs();
    const { result } = renderHook(() => useInlineUtilitiesFit(true, navRef, endRef));
    expect(result.current).toBe(false);
  });

  it("repasse au menu dès que les icônes débordent, et n'en ressort qu'avec la place d'un bouton", () => {
    const { navRef, endRef } = makeRefs();
    const { result } = renderHook(() => useInlineUtilitiesFit(true, navRef, endRef));
    expect(result.current).toBe(true);

    resizeTo(layout.contentEnd + 5);
    expect(result.current).toBe(true);

    resizeTo(layout.contentEnd - 1);
    expect(result.current).toBe(false);

    resizeTo(layout.contentEnd + 20);
    expect(result.current).toBe(false);

    resizeTo(layout.contentEnd + INLINE_UTILITIES_EXTRA_PX);
    expect(result.current).toBe(true);
  });

  it("ne sort rien du menu hors de la barre horizontale", () => {
    const { navRef, endRef } = makeRefs();
    const { result } = renderHook(() => useInlineUtilitiesFit(false, navRef, endRef));
    expect(result.current).toBe(false);
  });
});

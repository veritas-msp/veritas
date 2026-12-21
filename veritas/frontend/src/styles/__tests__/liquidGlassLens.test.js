import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const CHROMIUM_BRANDS = [{ brand: "Chromium", version: "140" }];

async function loadLens({ chromium }) {
  vi.resetModules();
  Object.defineProperty(navigator, "userAgentData", {
    configurable: true,
    value: chromium ? { brands: CHROMIUM_BRANDS } : undefined,
  });
  return import("../liquidGlassLens");
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function sized(el, width, height) {
  Object.defineProperty(el, "offsetWidth", { configurable: true, value: width });
  Object.defineProperty(el, "offsetHeight", { configurable: true, value: height });
  return el;
}

describe("liquidGlassLens", () => {
  let uninstall = () => {};

  beforeEach(() => {
    document.documentElement.setAttribute("data-skin", "liquidglass");
    document.documentElement.className = "light";
    document.body.innerHTML = "";
  });

  afterEach(() => {
    uninstall();
    uninstall = () => {};
    delete navigator.userAgentData;
    delete navigator.userAgent;
  });

  it("construit la loupe sans image, à l'échelle de chaque surface", async () => {
    const { lensFilterMarkup } = await loadLens({ chromium: true });
    const markup = lensFilterMarkup({ id: "t", bevel: 14, depth: 20, frost: 10, chroma: 0.07 });
    expect(markup).toContain('<filter id="t" x="0" y="0" width="1" height="1"');
    expect(markup).not.toContain("feImage");
    expect(markup).toContain('color-interpolation-filters="sRGB"');
    // Décalage maximal de 20 px de chaque côté, frange : vert et bleu un peu moins décalés.
    expect(markup).toContain('scale="40.00"');
    expect(markup).toContain('scale="37.20"');
    expect(markup).toContain('scale="34.40"');
  });

  it("ne pose rien hors de Chromium (backdrop-filter: url() n'y est pas rendu)", async () => {
    const { installLiquidGlassLens } = await loadLens({ chromium: false });
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Firefox/140" });
    uninstall = installLiquidGlassLens();
    expect(document.documentElement.hasAttribute("data-lg-lens")).toBe(false);
    expect(document.getElementById("lg-lens-defs")).toBeNull();
  });

  it("pose la loupe sur les fenêtres et les menus flottants, pas sur les listes à plat", async () => {
    const { installLiquidGlassLens } = await loadLens({ chromium: true });

    const dialog = sized(document.createElement("div"), 600, 400);
    dialog.setAttribute("role", "dialog");
    dialog.style.background = "rgba(255, 255, 255, 0.42)";
    const inlineList = sized(document.createElement("div"), 560, 300);
    inlineList.setAttribute("role", "listbox");
    dialog.appendChild(inlineList);

    const menu = sized(document.createElement("div"), 220, 120);
    menu.setAttribute("role", "menu");
    menu.style.position = "absolute";
    menu.style.background = "rgba(255, 255, 255, 0.5)";

    document.body.append(dialog, menu);
    uninstall = installLiquidGlassLens();
    await nextFrame();

    expect(document.documentElement.hasAttribute("data-lg-lens")).toBe(true);
    expect(document.querySelectorAll("#lg-lens-defs filter")).toHaveLength(2);

    expect(dialog.getAttribute("data-lg-glass")).toBe("before");
    expect(dialog.style.getPropertyValue("--lg-lens")).toBe("url(#lg-lens-dialog)");
    expect(dialog.style.getPropertyValue("--lg-tint")).toBe("rgba(255, 255, 255, 0.42)");

    expect(menu.getAttribute("data-lg-glass")).toBe("direct");
    expect(menu.style.getPropertyValue("--lg-lens")).toBe("url(#lg-lens-float)");

    expect(inlineList.hasAttribute("data-lg-glass")).toBe(false);
    expect(inlineList.hasAttribute("data-lg-flat")).toBe(true);

    // Autre thème : tout est retiré.
    document.documentElement.setAttribute("data-skin", "classic");
    await Promise.resolve();
    expect(document.documentElement.hasAttribute("data-lg-lens")).toBe(false);
    expect(dialog.hasAttribute("data-lg-glass")).toBe(false);
    expect(dialog.style.getPropertyValue("--lg-tint")).toBe("");
    expect(inlineList.hasAttribute("data-lg-flat")).toBe(false);
    expect(document.getElementById("lg-lens-defs")).toBeNull();
  });

  it("laisse les surfaces opaques et les enveloppes transparentes", async () => {
    const { installLiquidGlassLens } = await loadLens({ chromium: true });
    const opaque = sized(document.createElement("div"), 400, 300);
    opaque.setAttribute("role", "dialog");
    opaque.style.background = "rgb(255, 255, 255)";
    const wrapper = sized(document.createElement("div"), 400, 300);
    wrapper.setAttribute("role", "dialog");
    document.body.append(opaque, wrapper);
    uninstall = installLiquidGlassLens();
    await nextFrame();
    expect(opaque.hasAttribute("data-lg-glass")).toBe(false);
    expect(wrapper.hasAttribute("data-lg-glass")).toBe(false);
  });
});

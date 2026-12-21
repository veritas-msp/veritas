import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  collectStickySelectors,
  fillingLayers,
  installLiquidGlassLayers,
  splitSelectorList,
} from "../liquidGlassLayers";

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function boxed(el, width, height) {
  el.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width,
    height,
    right: width,
    bottom: height,
  });
  return el;
}

describe("liquidGlassLayers", () => {
  let uninstall = () => {};

  beforeEach(() => {
    document.documentElement.setAttribute("data-skin", "liquidglass");
    document.head.innerHTML = "";
    document.body.innerHTML = "";
  });

  afterEach(() => {
    uninstall();
    uninstall = () => {};
  });

  it("sépare les sélecteurs aux virgules de premier niveau", () => {
    expect(splitSelectorList(".a, .b:is(.x, .y) td, [data-x='1,2']")).toEqual([
      ".a",
      ".b:is(.x, .y) td",
      "[data-x='1,2']",
    ]);
  });

  it("relève les règles collantes, dans les @media aussi, sans les pseudo-éléments", () => {
    const sheets = [
      {
        cssRules: [
          { selectorText: ".a, .b::before", style: { position: "sticky" } },
          { selectorText: ".d", style: { position: "relative" } },
          { cssRules: [{ selectorText: ".c th", style: { position: "sticky" } }] },
        ],
      },
      {
        get cssRules() {
          throw new Error("feuille d'une autre origine");
        },
      },
    ];
    expect(collectStickySelectors(sheets)).toEqual([".a", ".c th"]);
  });

  it("ne garde que les calques qui remplissent la zone de contenu", () => {
    const host = boxed(document.createElement("div"), 800, 600);
    const wrapper = boxed(document.createElement("section"), 800, 600);
    const card = boxed(document.createElement("div"), 380, 200);
    const panel = boxed(document.createElement("div"), 780, 560);
    const inner = boxed(document.createElement("div"), 300, 600);
    card.appendChild(boxed(document.createElement("div"), 800, 600)); // jamais visité
    panel.appendChild(inner);
    wrapper.append(card, panel);
    host.appendChild(wrapper);
    expect(fillingLayers(host)).toEqual([wrapper, panel]);
  });

  it("pose le verre sous les éléments collants, puis le retire hors du thème", async () => {
    const style = document.createElement("style");
    style.textContent = ".bar { position: sticky; top: 0; } .table th { position: sticky; }";
    document.head.appendChild(style);
    const bar = document.createElement("div");
    bar.className = "bar";
    const table = document.createElement("table");
    table.className = "table";
    table.innerHTML = "<thead><tr><th>Nom</th></tr></thead>";
    document.body.append(bar, table);

    uninstall = installLiquidGlassLayers();
    await nextFrame();
    expect(bar.getAttribute("data-lg-sticky")).toBe("before");
    // Les en-têtes de tableau ont leur propre verre (liquidGlassTheme.css).
    expect(table.querySelector("th").hasAttribute("data-lg-sticky")).toBe(false);

    document.documentElement.setAttribute("data-skin", "classic");
    await Promise.resolve();
    expect(bar.hasAttribute("data-lg-sticky")).toBe(false);
  });

  it("ne maintient plus l'état final d'une apparition, mais garde celui d'une sortie", () => {
    const style = document.createElement("style");
    style.textContent = [
      ".appear { animation: appear 1s both; }",
      ".leave { animation: leave 1s forwards; }",
      ".leave:not([data-lg-settled]) { opacity: 0; }",
      "[data-lg-settled] { animation-fill-mode: backwards; }",
    ].join("\n");
    document.head.appendChild(style);
    const appear = document.createElement("div");
    appear.className = "appear";
    const leave = document.createElement("div");
    leave.className = "leave";
    document.body.append(appear, leave);
    uninstall = installLiquidGlassLayers();

    appear.dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(appear.hasAttribute("data-lg-settled")).toBe(true);

    // Une sortie finit à opacity: 0 : sans son état final, elle réapparaîtrait.
    leave.dispatchEvent(new Event("animationend", { bubbles: true }));
    expect(leave.hasAttribute("data-lg-settled")).toBe(false);
  });
});

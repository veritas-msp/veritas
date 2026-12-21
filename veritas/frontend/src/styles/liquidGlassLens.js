/**
 * Liquid Glass : effet loupe des surfaces flottantes (fenêtres, menus, listes, popovers,
 * notifications).
 *
 * Le verre iOS ne se contente pas de flouter : son bord bombé agit comme une lentille. Près
 * du bord, le décor est tiré vers l'intérieur (grossi) avec une légère frange de couleur ; le
 * centre reste dépoli. Un filtre SVG par type de surface le reproduit, sans image :
 *  - relief : une plaque opaque (feFlood) floutée s'estompe vers les bords de la surface ;
 *    sa pente (feConvolveMatrix, en x et en y) donne la carte de déplacement, forte au ras
 *    du bord et nulle au centre, vers l'intérieur ;
 *  - feDisplacementMap décale le décor, trois fois avec un léger écart (rouge, vert, bleu)
 *    pour la frange ;
 *  - au centre, le même décalage sur un décor flouté (verre dépoli), le bord restant net.
 * Le filtre suit la boîte de chaque élément (unités objectBoundingBox) : il sert à toutes
 * les tailles et ne charge aucune image (une carte en feImage arrivait une seconde après
 * l'ouverture : la fenêtre restait d'abord sans flou).
 *
 * backdrop-filter: url(#…) n'est rendu que par Chromium (Chrome, Edge, Opera) : ailleurs,
 * rien n'est posé et le verre flouté de liquidGlassTheme.css reste.
 *
 * Deux façons de poser le filtre (attribut data-lg-glass, styles dans liquidGlassTheme.css) :
 *  - « direct » (menus, listes, notifications) : backdrop-filter sur l'élément ;
 *  - « before » / « after » (fenêtres) : sur un pseudo-élément placé sous le contenu, qui
 *    prend aussi la teinte de la fenêtre. Un backdrop-filter sur la fenêtre elle-même
 *    ferait d'elle le repère des listes en position fixe qu'elle contient (décalées).
 * Les voiles plein écran posés derrière une surface perdent leur flou (data-lg-veil) : un
 * parent flouté enferme le backdrop-filter de ses enfants, la loupe ne verrait que lui. Les
 * menus et listes posés à plat (data-lg-flat) perdent le leur : il couvrirait la loupe de la
 * fenêtre qui les porte d'un dépoli uniforme.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const DEFS_ID = "lg-lens-defs";

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';
const FLOATING_SELECTOR = [
  '[role="menu"]',
  '[role="listbox"]',
  '[class*="dropdown__"]',
  '[class*="Dropdown__"]',
  '[class*="popover__"]',
  '[class*="Popover__"]',
  ".Toastify__toast",
].join(", ");

/* bevel : flou du relief (px), la bande bombée fait environ deux fois et demie cette
   largeur ; depth : décalage maximal au bord (px), sous bevel / 0,6 pour que le décor ne
   se replie pas ; frost : flou du centre ; chroma : écart entre rouge, vert et bleu. */
const PROFILES = {
  dialog: { id: "lg-lens-dialog", bevel: 14, depth: 20, frost: 10, chroma: 0.07 },
  float: { id: "lg-lens-float", bevel: 8, depth: 11, frost: 7, chroma: 0.07 },
};

let enabled = false;
let defs = null;
let bodyObserver = null;
let scanQueued = false;
let themeSignature = "";

const tracked = new Map(); // élément → { veils }
const veilUsers = new Map(); // voile → nombre de surfaces posées dessus
const ignored = new WeakSet(); // éléments écartés (dans le flux, opaques, déjà dans un verre…)

function lensSupported() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof MutationObserver === "undefined") return false;
  const brands = navigator.userAgentData?.brands;
  if (Array.isArray(brands) && brands.length) {
    return brands.some((b) => /Chromium|Google Chrome|Microsoft Edge|Opera/i.test(b.brand));
  }
  return /\b(Chrome|Chromium)\/\d+/.test(navigator.userAgent || "");
}

function skinActive() {
  const html = document.documentElement;
  if (html.getAttribute("data-skin") !== "liquidglass") return false;
  try {
    if (window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches) return false;
  } catch {
    /* requête média inconnue */
  }
  return true;
}

function currentThemeSignature() {
  const html = document.documentElement;
  return `${html.getAttribute("data-skin")}|${html.classList.contains("dark") ? "dark" : "light"}`;
}

function alphaOf(color) {
  const match = /rgba?\(([^)]+)\)/.exec(color || "");
  if (!match) return color === "transparent" ? 0 : 1;
  const parts = match[1].split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 4) return 1;
  const a = parts[3];
  return a.endsWith("%") ? parseFloat(a) / 100 : parseFloat(a);
}

/* Pente de la plaque floutée, sur 5 pixels : 2·(h(+2) − h(−2)) + (h(+1) − h(−1)) vaut
   environ 10 fois la pente, dont le maximum au bord est 1 / (bevel·√(2π)). Le diviseur
   ramène ce maximum à ±0,5 autour de 0,5 (décalage maximal = depth). */
export function lensFilterMarkup({ id, bevel, depth, frost, chroma }) {
  const divisor = (10 / (bevel * Math.sqrt(2 * Math.PI)) / 0.5).toFixed(4);
  const scale = 2 * depth;
  const sr = scale.toFixed(2);
  const sg = (scale * (1 - chroma)).toFixed(2);
  const sb = (scale * (1 - 2 * chroma)).toFixed(2);
  const disp = (input, s, result) =>
    `<feDisplacementMap in="${input}" in2="map" scale="${s}" xChannelSelector="R" yChannelSelector="G" result="${result}"/>`;
  const slope = (order, result) =>
    `<feConvolveMatrix in="height" order="${order}" kernelMatrix="2 1 0 -1 -2" divisor="${divisor}" bias="0.5" preserveAlpha="true" edgeMode="duplicate" result="${result}"/>`;
  return (
    `<filter id="${id}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB">` +
    `<feFlood flood-color="#fff" flood-opacity="1" result="sheet"/>` +
    `<feGaussianBlur in="sheet" stdDeviation="${bevel}" result="bevel"/>` +
    `<feColorMatrix in="bevel" type="matrix" values="0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 1" result="height"/>` +
    slope("5 1", "gx") +
    slope("1 5", "gy") +
    `<feColorMatrix in="gx" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1" result="rx"/>` +
    `<feColorMatrix in="gy" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 0 1" result="ry"/>` +
    `<feComposite in="rx" in2="ry" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="map"/>` +
    // Poids du bord net : 1 au ras du bord, nul vers le centre.
    `<feComponentTransfer in="bevel" result="rimMask"><feFuncA type="linear" slope="-2.2" intercept="2.2"/></feComponentTransfer>` +
    `<feGaussianBlur in="SourceGraphic" stdDeviation="${frost}" result="blur"/>` +
    disp("blur", sr, "frost") +
    `<feGaussianBlur in="SourceGraphic" stdDeviation="0.6" result="soft"/>` +
    disp("soft", sr, "dr") +
    disp("soft", sg, "dg") +
    disp("soft", sb, "db") +
    `<feColorMatrix in="dr" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="cr"/>` +
    `<feColorMatrix in="dg" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="cg"/>` +
    `<feColorMatrix in="db" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="cb"/>` +
    `<feBlend in="cr" in2="cg" mode="screen" result="rg"/>` +
    `<feBlend in="rg" in2="cb" mode="screen" result="rim"/>` +
    `<feComposite in="rim" in2="rimMask" operator="in" result="rimPart"/>` +
    `<feComposite in="rimPart" in2="frost" operator="over"/>` +
    `</filter>`
  );
}

function ensureDefs() {
  if (defs?.isConnected) return defs;
  defs = document.createElementNS(SVG_NS, "svg");
  defs.setAttribute("id", DEFS_ID);
  defs.setAttribute("aria-hidden", "true");
  defs.setAttribute("focusable", "false");
  defs.setAttribute("width", "0");
  defs.setAttribute("height", "0");
  defs.style.cssText =
    "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none;left:-9999px;top:0";
  defs.innerHTML = Object.values(PROFILES).map(lensFilterMarkup).join("");
  document.body.appendChild(defs);
  return defs;
}

/* Seuls les voiles plein écran derrière la surface perdent leur flou (pas une barre floutée
   qui porterait un menu). */
function markVeils(el) {
  const veils = [];
  const minW = window.innerWidth * 0.9;
  const minH = window.innerHeight * 0.9;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.hasAttribute("data-lg-veil")) {
      veilUsers.set(p, (veilUsers.get(p) || 0) + 1);
      veils.push(p);
      continue;
    }
    const bf = getComputedStyle(p).backdropFilter;
    if (bf && bf !== "none" && p.offsetWidth >= minW && p.offsetHeight >= minH) {
      veilUsers.set(p, (veilUsers.get(p) || 0) + 1);
      p.setAttribute("data-lg-veil", "");
      veils.push(p);
    }
  }
  return veils;
}

function releaseVeils(veils) {
  for (const p of veils) {
    const n = (veilUsers.get(p) || 1) - 1;
    if (n <= 0) {
      veilUsers.delete(p);
      p.removeAttribute("data-lg-veil");
    } else {
      veilUsers.set(p, n);
    }
  }
}

function pseudoFree(el, which) {
  const content = getComputedStyle(el, which).content;
  return !content || content === "none" || content === "normal";
}

/* Choisit la façon de poser la loupe, ou null si l'élément ne s'y prête pas. */
function evaluate(el, kind) {
  const cs = getComputedStyle(el);
  if (cs.display === "none" || cs.visibility === "hidden") return null;
  const toast = el.classList.contains("Toastify__toast");
  const floating = cs.position === "fixed" || cs.position === "absolute" || toast;
  if (kind === "float" && !floating) {
    el.setAttribute("data-lg-flat", "");
    ignored.add(el);
    return null;
  }
  if (el.offsetWidth < 48 || el.offsetHeight < 32) return null; // peut encore grandir
  if (el.parentElement?.closest("[data-lg-glass]")) {
    ignored.add(el); // déjà dans un verre : le flou suffit
    return null;
  }
  if (
    kind === "dialog" &&
    el.offsetWidth >= window.innerWidth - 4 &&
    el.offsetHeight >= window.innerHeight - 4
  ) {
    ignored.add(el); // enveloppe plein écran, la fenêtre visible est dedans
    return null;
  }
  const tint = cs.backgroundColor;
  const alpha = alphaOf(tint);
  if ((alpha < 0.02 && cs.backgroundImage === "none") || alpha > 0.97) {
    ignored.add(el); // enveloppe transparente, ou surface opaque : rien à voir au travers
    return null;
  }
  let mode = "direct";
  if (kind === "dialog") {
    if (/(auto|scroll)/.test(`${cs.overflowX} ${cs.overflowY}`)) {
      ignored.add(el); // un pseudo-élément défilerait avec le contenu
      return null;
    }
    if (pseudoFree(el, "::before")) mode = "before";
    else if (pseudoFree(el, "::after")) mode = "after";
    else {
      ignored.add(el);
      return null;
    }
  }
  return { mode, tint };
}

function attach(el, kind) {
  const choice = evaluate(el, kind);
  if (!choice) return;
  const { mode, tint } = choice;
  el.style.setProperty("--lg-lens", `url(#${PROFILES[kind].id})`);
  if (mode !== "direct") el.style.setProperty("--lg-tint", tint);
  el.setAttribute("data-lg-glass", mode);
  tracked.set(el, { veils: markVeils(el) });
}

function detach(el) {
  const state = tracked.get(el);
  if (!state) return;
  tracked.delete(el);
  el.removeAttribute("data-lg-glass");
  el.style.removeProperty("--lg-lens");
  el.style.removeProperty("--lg-tint");
  releaseVeils(state.veils);
}

function consider(el, kind) {
  if (tracked.has(el) || ignored.has(el)) return;
  attach(el, kind);
}

function scan() {
  if (!enabled) return;
  for (const el of [...tracked.keys()]) {
    if (!el.isConnected) detach(el);
  }
  for (const el of document.querySelectorAll(DIALOG_SELECTOR)) consider(el, "dialog");
  for (const el of document.querySelectorAll(FLOATING_SELECTOR)) consider(el, "float");
}

function scheduleScan() {
  if (scanQueued || !enabled) return;
  scanQueued = true;
  requestAnimationFrame(() => {
    scanQueued = false;
    scan();
  });
}

function enable() {
  if (enabled) return;
  enabled = true;
  themeSignature = currentThemeSignature();
  ensureDefs();
  document.documentElement.setAttribute("data-lg-lens", "");
  bodyObserver = new MutationObserver(scheduleScan);
  bodyObserver.observe(document.body, { childList: true, subtree: true });
  scheduleScan();
}

function disable() {
  if (!enabled) return;
  enabled = false;
  bodyObserver?.disconnect();
  bodyObserver = null;
  for (const el of [...tracked.keys()]) detach(el);
  for (const el of document.querySelectorAll("[data-lg-flat]")) el.removeAttribute("data-lg-flat");
  defs?.remove();
  defs = null;
  document.documentElement.removeAttribute("data-lg-lens");
}

/* Passage clair ↔ sombre : les teintes recopiées sur les fenêtres ouvertes changent. */
function refreshTints() {
  for (const el of [...tracked.keys()]) detach(el);
  scheduleScan();
}

/* Renvoie de quoi tout retirer (tests). */
export function installLiquidGlassLens() {
  if (!lensSupported()) return () => {};
  const sync = () => {
    if (!skinActive()) {
      disable();
      return;
    }
    if (!enabled) {
      enable();
      return;
    }
    const signature = currentThemeSignature();
    if (signature !== themeSignature) {
      themeSignature = signature;
      refreshTints();
    }
  };
  const htmlObserver = new MutationObserver(sync);
  htmlObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-skin", "class"],
  });
  sync();
  return () => {
    htmlObserver.disconnect();
    disable();
  };
}

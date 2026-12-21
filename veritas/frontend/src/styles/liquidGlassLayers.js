/*
 * Thème Liquid Glass : calques qui demandent de connaître la mise en page.
 *
 * 1. Éléments collants (position: sticky) → data-lg-sticky.
 *    Les surfaces du thème sont transparentes : une barre d'onglets, un en-tête de volet ou
 *    une colonne d'actions collés au bord d'une zone qui défile laissaient lire ce qui passe
 *    dessous. liquidGlassTheme.css pose sur un pseudo-élément placé sous leur contenu une
 *    teinte et un flou de ce qui défile derrière : « before » ou « after », celui qui est
 *    libre ; « tint » (teinte presque opaque, sans flou) si l'élément se sert des deux.
 *    Ils sont trouvés par les règles CSS chargées (relues quand une feuille s'ajoute) et
 *    par les styles en ligne. Seules les bandes et cellules sont couvertes : une colonne
 *    collante (pile de cartes, sommaire) est à côté du contenu, pas dessus. Les en-têtes de
 *    tableau ont déjà leur verre (liquidGlassTheme.css), la barre latérale le sien.
 *
 * 2. Calques qui remplissent la zone de contenu d'une fiche → data-lg-fill.
 *    Ce qui est posé dans une carte prend un voile léger (« verre dans le verre ») : sur un
 *    panneau qui remplit tout le contenu (détail Cyber & Cloud, carte d'impact, journal…),
 *    ce voile dessinait un grand rectangle plus blanc que la colonne de navigation, au bord
 *    net, et les liserés de ces panneaux s'empilaient sur celui de la carte. Ils deviennent
 *    transparents, sans liseré : la carte seule fait le verre. On descend depuis la zone de
 *    contenu tant que l'enfant la remplit (90 % de la largeur, 60 % de la hauteur).
 *
 * 3. Animations d'apparition terminées → data-lg-settled.
 *    Une animation gardée à son état final (animation-fill-mode: both / forwards) fait de
 *    l'élément une limite pour backdrop-filter dans Chrome : une liste déroulante posée
 *    dedans ne floutait plus rien (le formulaire restait lisible à travers la liste des
 *    entreprises de « Nouveau projet »). Une fois l'animation finie, son état final n'est
 *    plus maintenu (animation-fill-mode: backwards), sauf s'il diffère de l'état normal de
 *    l'élément (animation de sortie, surbrillance…).
 */

const STICKY_ATTR = "data-lg-sticky";
const FILL_ATTR = "data-lg-fill";
const SETTLED_ATTR = "data-lg-settled";
const INLINE_STICKY = '[style*="sticky"]';
const SKIPPED_TAGS = new Set(["TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TH", "COL", "COLGROUP"]);
/* Au-delà, c'est une colonne collante posée à côté du contenu (pile de cartes, sommaire),
   pas une bande sous laquelle il défile. */
const MAX_BAND = 200;
const SKIPPED_WITHIN = [
  '[data-sidebar-guide="sidebar-root"]',
  '[data-portal-guide="sidebar-root"]',
  "[data-report-export]",
  "[data-report-pdf-capture]",
  "[data-vex-report]",
].join(", ");
/* Zones de contenu des mises en page « finder » (fiches entreprise, matériel…). */
const FILL_HOSTS = '#root [class*="inderContent__"]';
const FILL_WIDTH = 0.9;
const FILL_HEIGHT = 0.6;

let enabled = false;
let bodyObserver = null;
let scanQueued = false;
let recheckQueued = false;
let sheetCount = -1;
let stickySelector = "";

const sticky = new Set();
let filled = new Set();
const settled = new Set();

function skinActive() {
  return document.documentElement.getAttribute("data-skin") === "liquidglass";
}

/* ───────── Éléments collants ───────── */

/* Sépare une liste de sélecteurs aux virgules de premier niveau (pas dans :is(), :not()…). */
export function splitSelectorList(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(" || ch === "[") depth += 1;
    else if (ch === ")" || ch === "]") depth -= 1;
    else if (ch === "," && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter(Boolean);
}

function usableSelector(selector) {
  if (/::|:(before|after|first-line|first-letter)\b/i.test(selector)) return false;
  try {
    document.querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

/* Sélecteurs des règles qui posent position: sticky, dans toutes les feuilles lisibles. */
export function collectStickySelectors(sheets = document.styleSheets) {
  const found = new Set();
  const visit = (rules) => {
    for (const rule of rules) {
      if (typeof rule.selectorText === "string") {
        if (/sticky/.test(rule.style?.position || "")) {
          for (const part of splitSelectorList(rule.selectorText)) {
            if (usableSelector(part)) found.add(part);
          }
        }
      } else if (rule.cssRules) {
        visit(rule.cssRules);
      }
    }
  };
  for (const sheet of sheets) {
    let rules = null;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // feuille d'une autre origine
    }
    if (rules) visit(rules);
  }
  return [...found];
}

function pseudoFree(el, which) {
  const content = getComputedStyle(el, which).content;
  return !content || content === "none" || content === "normal";
}

function hasOwnBlur(style) {
  const value = style.backdropFilter || style.webkitBackdropFilter || "none";
  return value !== "none";
}

function tooLarge(el) {
  return el.offsetHeight > MAX_BAND && el.offsetWidth > MAX_BAND;
}

function unmarkSticky(el) {
  el.removeAttribute(STICKY_ATTR);
  sticky.delete(el);
}

function considerSticky(el) {
  if (sticky.has(el) || SKIPPED_TAGS.has(el.tagName)) return;
  if (el.hasAttribute("data-lg-glass") || el.closest(SKIPPED_WITHIN)) return;
  const style = getComputedStyle(el);
  if (style.position !== "sticky" || hasOwnBlur(style)) return;
  if (tooLarge(el)) return;
  let mode = "tint";
  if (pseudoFree(el, "::before")) mode = "before";
  else if (pseudoFree(el, "::after")) mode = "after";
  el.setAttribute(STICKY_ATTR, mode);
  sticky.add(el);
}

function scanSticky() {
  if (document.styleSheets.length !== sheetCount) {
    sheetCount = document.styleSheets.length;
    stickySelector = [INLINE_STICKY, ...collectStickySelectors()].join(", ");
  }
  for (const el of [...sticky]) {
    if (!el.isConnected) sticky.delete(el);
    else if (tooLarge(el)) unmarkSticky(el); // marqué pendant le chargement, a grandi depuis
  }
  if (recheckQueued) {
    // Une requête média a pu rendre un élément non collant : son pseudo-élément
    // s'étendrait alors à l'ancêtre positionné le plus proche.
    for (const el of [...sticky]) {
      if (getComputedStyle(el).position !== "sticky") unmarkSticky(el);
    }
  }
  for (const el of document.querySelectorAll(stickySelector)) considerSticky(el);
}

/* ───────── Calques qui remplissent le contenu ───────── */

/* Descendants de host qui le remplissent, en ne descendant que dans ceux qui le remplissent. */
export function fillingLayers(host) {
  const box = host.getBoundingClientRect();
  const found = [];
  if (box.width < 1 || box.height < 1) return found;
  const queue = [...host.children];
  while (queue.length) {
    const el = queue.shift();
    const r = el.getBoundingClientRect();
    if (r.width < box.width * FILL_WIDTH || r.height < box.height * FILL_HEIGHT) continue;
    found.push(el);
    queue.push(...el.children);
  }
  return found;
}

function scanFill() {
  const next = new Set();
  for (const host of document.querySelectorAll(FILL_HOSTS)) {
    for (const el of fillingLayers(host)) next.add(el);
  }
  for (const el of filled) {
    if (!next.has(el)) el.removeAttribute(FILL_ATTR);
  }
  for (const el of next) {
    if (!filled.has(el)) el.setAttribute(FILL_ATTR, "");
  }
  filled = next;
}

/* ───────── Animations terminées ───────── */

const IDENTITY =
  /^matrix\(1, 0, 0, 1, 0, 0\)$|^matrix3d\(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1\)$/;

/* Ce qu'on voit de l'élément : rendu identique ⇔ mêmes valeurs. */
export function visualSnapshot(el) {
  const style = getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const transform = IDENTITY.test(style.transform) ? "none" : style.transform;
  return [
    style.opacity,
    transform,
    style.translate,
    style.scale,
    style.rotate,
    style.filter,
    style.clipPath,
    style.visibility,
    style.color,
    style.backgroundColor,
    style.boxShadow,
    Math.round(box.left),
    Math.round(box.top),
    Math.round(box.width),
    Math.round(box.height),
  ].join("|");
}

function onAnimationEnd(event) {
  const el = event.target;
  if (!enabled || event.pseudoElement || !(el instanceof Element)) return;
  if (!/forwards|both/.test(getComputedStyle(el).animationFillMode) && !settled.has(el)) return;
  el.removeAttribute(SETTLED_ATTR);
  const held = visualSnapshot(el);
  el.setAttribute(SETTLED_ATTR, "");
  if (visualSnapshot(el) === held) {
    settled.add(el);
  } else {
    el.removeAttribute(SETTLED_ATTR);
    settled.delete(el);
  }
}

/* ───────── Cycle ───────── */

function scan() {
  if (!enabled) return;
  scanSticky();
  scanFill();
  for (const el of [...settled]) {
    if (!el.isConnected) settled.delete(el);
  }
  recheckQueued = false;
}

function scheduleScan() {
  if (scanQueued || !enabled) return;
  scanQueued = true;
  requestAnimationFrame(() => {
    scanQueued = false;
    scan();
  });
}

function onResize() {
  recheckQueued = true;
  scheduleScan();
}

function enable() {
  if (enabled) return;
  enabled = true;
  sheetCount = -1;
  bodyObserver = new MutationObserver(scheduleScan);
  bodyObserver.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", onResize);
  document.addEventListener("animationend", onAnimationEnd, true);
  scheduleScan();
}

function disable() {
  if (!enabled) return;
  enabled = false;
  bodyObserver?.disconnect();
  bodyObserver = null;
  window.removeEventListener("resize", onResize);
  document.removeEventListener("animationend", onAnimationEnd, true);
  for (const el of [...sticky]) unmarkSticky(el);
  for (const el of settled) el.removeAttribute(SETTLED_ATTR);
  settled.clear();
  for (const el of filled) el.removeAttribute(FILL_ATTR);
  filled = new Set();
}

/* Renvoie de quoi tout retirer (tests). */
export function installLiquidGlassLayers() {
  if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
    return () => {};
  }
  const sync = () => (skinActive() ? enable() : disable());
  const htmlObserver = new MutationObserver(sync);
  htmlObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-skin"],
  });
  sync();
  return () => {
    htmlObserver.disconnect();
    disable();
  };
}

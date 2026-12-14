/**
 * Génère src/styles/skinSurfaces.generated.css : la liste exacte des blocs que les thèmes
 * autres que Classique repeignent en couleur de carte (--msp-surface).
 *
 * Seules les classes CSS module dont le fond est écrit en dur (#fff, rgb(), light-dark()…)
 * sont retenues. Une classe sans fond, ou dont le fond passe déjà par les jetons du thème
 * (var(--msp-surface-2)…), reste telle quelle : la repeindre effaçait les cadres (la page
 * prenait la couleur des cartes) et posait des aplats sur les fonds teintés.
 *
 * Il reprend aussi les règles « html.dark » qui posent en dur le bleu marine de Classique
 * sombre (#152238, #1a2540…) : dans les autres thèmes, ces fonds et bordures prennent la
 * surface du thème la plus proche (même rang de luminance que dans Classique sombre).
 *
 *   node scripts/skinSurfaces.mjs          régénère le fichier
 *   le test src/styles/__tests__/skinSurfaces.test.js vérifie qu'il est à jour.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import * as prettier from "prettier";

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(FRONTEND, "src");
export const OUTPUT = path.join(SRC, "styles", "skinSurfaces.generated.css");

/* Familles de blocs concernées (fin du nom local de la classe). */
const PATTERNS = [
  "shell__",
  "Shell__",
  "section__",
  "Section__",
  "subsection__",
  "Subsection__",
  "Panel__",
  "panel__",
  "Card__",
  "card__",
  "Block__",
  "block__",
  "modal__",
  "Modal__",
  "ModalBody",
  "modalBody",
  "drawer__",
  "Drawer__",
  "Menu__",
  "menu__",
  "dropdown__",
  "Dropdown__",
  "popover__",
  "Popover__",
  "tooltip__",
  "Tooltip__",
  "toolbar__",
  "Toolbar__",
  "header__",
  "Header__",
  "footer__",
  "Footer__",
  "surface__",
  "Surface__",
  "Wrap__",
  "Wrapper__",
  "viewport__",
  "Viewport__",
  "emptyState",
  "EmptyState",
  "tabBar__",
  "TabBar__",
  "pagination__",
  "Pagination__",
  "finder__",
  "Finder__",
];
/* Pastilles, icônes, avatars et champs : jamais repeints en carte. */
const EXCLUDED = [
  "Badge",
  "badge",
  "Chip",
  "chip",
  "Pill",
  "pill",
  "Icon",
  "icon",
  "Avatar",
  "StatusDot",
  "InputWrap__",
  "fieldShell__",
  "tooltipWrapper__",
];
/* Barres latérales : leurs couleurs viennent des jetons --sb-*. */
const SKIPPED_FILES = /(^|\/)(Sidebar|ClientPortalSidebar)[^/]*\.module\.css$/;

/* Même nommage que vite.config.mjs (css.modules.generateScopedName). */
export function scopedName(local, file) {
  const base = path.basename(file).replace(/(\.module)?\.(css|scss|sass)$/, "");
  const name = base === "index" ? path.basename(path.dirname(file)) : base;
  const relative = path.relative(FRONTEND, file).split(path.sep).join("/");
  const hash = createHash("md5")
    .update(relative + local)
    .digest("base64url")
    .slice(0, 5);
  return `${name.replace(/[^\w-]/g, "_")}_${local}__${hash}`;
}

/* Fond écrit en dur : il reste une couleur une fois les var(--x, repli) retirés. */
export function isHardBackground(value) {
  let rest = value;
  let previous;
  do {
    previous = rest;
    rest = rest.replace(/var\(--[\w-]+(?:\s*,[^()]*(?:\([^()]*\)[^()]*)*)?\)/g, "");
  } while (rest !== previous);
  return /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\b(white|black)\b|light-dark\(/i.test(rest);
}

function listModuleFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listModuleFiles(full, out);
    else if (entry.name.endsWith(".module.css")) out.push(full);
  }
  return out;
}

/* Classe portée par le dernier maillon d'un sélecteur (celui qui reçoit le fond). */
function subjectClasses(selector) {
  const parts = selector
    .replace(/\([^()]*\)/g, "")
    .trim()
    .split(/\s*[>+~]\s*|\s+/);
  const last = parts[parts.length - 1] || "";
  return [...last.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]);
}

export function collectSurfaceClasses() {
  const classes = new Set();
  for (const file of listModuleFiles(SRC).sort()) {
    const relative = path.relative(FRONTEND, file).split(path.sep).join("/");
    if (SKIPPED_FILES.test(relative)) continue;
    const root = postcss.parse(fs.readFileSync(file, "utf8"), { from: file });
    root.walkDecls(/^background(-color|-image)?$/, (decl) => {
      if (!isHardBackground(decl.value)) return;
      const rule = decl.parent;
      if (!rule || rule.type !== "rule") return;
      if (rule.parent?.type === "atrule" && /keyframes/i.test(rule.parent.name)) return;
      for (const selector of rule.selectors) {
        for (const local of subjectClasses(selector)) {
          const name = scopedName(local, file);
          if (!PATTERNS.some((p) => name.includes(p))) continue;
          if (EXCLUDED.some((p) => name.includes(p))) continue;
          classes.add(name);
        }
      }
    });
  }
  return [...classes].sort();
}

/* ───────── Règles « html.dark » de Classique sombre ───────── */

/* Feuilles globales lues en plus des modules (les feuilles de thème sont exclues). */
const GLOBAL_SHEETS = ["App.css", "index.css", "styles/theme.css"];
/* Exports et rapports PDF : rendus hors thème, on n'y touche pas. */
const REPORT_FILES = /report|vex/i;
const REPORT_GUARD =
  ":not([data-report-export] *):not([data-report-pdf-capture] *):not([data-vex-report] *)";

function parseColor(text) {
  let m = /^#([0-9a-f]{3,8})$/i.exec(text);
  if (m) {
    let hex = m[1];
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join("");
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(([^)]*)\)$/i.exec(text);
  if (!m) return null;
  const p = m[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (p.length < 3 || p.some((v) => Number.isNaN(v))) return null;
  return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
}

function luminance({ r, g, b }) {
  const f = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/* Bleu marine, indigo ou gris neutre : les teintes de surface de Classique sombre. */
function isNavySurface(color) {
  const { r, g, b } = color;
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const saturation = max === 0 ? 0 : (max - min) / max;
  if (saturation < 0.15) return true;
  let hue;
  if (max === min) hue = 0;
  else if (max === r / 255) hue = (60 * ((g - b) / 255 / (max - min)) + 360) % 360;
  else if (max === g / 255) hue = 60 * ((b - r) / 255 / (max - min)) + 120;
  else hue = 60 * ((r - g) / 255 / (max - min)) + 240;
  return hue >= 195 && hue <= 265;
}

/* Rang de surface de Classique sombre : #02050a < #162338 < #1f2d4a < #283858. */
export function surfaceToken(color) {
  const l = luminance(color);
  if (l < 0.006) return "--msp-bg";
  if (l < 0.021) return "--msp-surface-2";
  if (l < 0.033) return "--msp-surface";
  if (l < 0.07) return "--msp-surface-3";
  return null;
}

/* Bordures : #2c3d5a (--msp-border-light) < #3d5478 (--msp-border). */
function borderToken(color) {
  const l = luminance(color);
  if (l < 0.065) return "--msp-border-light";
  if (l < 0.15) return "--msp-border";
  return null;
}

/* Toutes les couleurs de la valeur sont des surfaces marine : renvoie le jeton, sinon null. */
export function mapValue(value, toToken) {
  if (/url\(|var\(|light-dark\(|color-mix\(/i.test(value)) return null;
  const found = value.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi);
  if (!found) return null;
  const colors = found.map(parseColor);
  if (colors.some((c) => !c || c.a < 0.5 || !isNavySurface(c))) return null;
  const tokens = colors.map(toToken);
  if (tokens.some((t) => !t)) return null;
  return tokens[0];
}

/* Sélecteur source → sélecteur réel : :global() déplié, classes locales nommées comme Vite. */
function resolveSelector(selector, file, isModule) {
  let out = "";
  let i = 0;
  while (i < selector.length) {
    if (selector.startsWith(":global(", i)) {
      let depth = 0;
      let j = i + 7;
      for (; j < selector.length; j += 1) {
        if (selector[j] === "(") depth += 1;
        else if (selector[j] === ")") {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      out += selector.slice(i + 8, j);
      i = j + 1;
      continue;
    }
    if (selector.startsWith(":global", i) || selector.startsWith(":local", i)) return null;
    const ch = selector[i];
    if (ch === "[") {
      const j = selector.indexOf("]", i);
      if (j < 0) return null;
      out += selector.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === "." && isModule) {
      const m = /^\.(-?[A-Za-z_][\w-]*)/.exec(selector.slice(i));
      if (m) {
        out += `.${scopedName(m[1], file)}`;
        i += m[0].length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

/* Limite le sélecteur aux thèmes habillés en mode sombre ; null s'il ne vise pas html.dark. */
export function skinnedDarkSelector(selector) {
  if (/:not\([^)]*\.dark(?![\w-])/.test(selector)) return null;
  if (/(^|[^\w-])html\.dark(?![\w-])/.test(selector)) {
    return selector.replace(/(^|[^\w-])html\.dark(?![\w-])/, "$1html.dark[data-skinned]");
  }
  // « body.dark » n'est jamais posé par l'application : ces règles ne s'appliquent pas.
  if (/body\.dark/.test(selector)) return null;
  const bare = /(^|[\s>+~(,])\.dark(?![\w-])/;
  if (bare.test(selector)) {
    return selector.replace(bare, "$1:is(html[data-skinned].dark, html[data-skinned] .dark)");
  }
  return null;
}

function darkDeclarations(rule) {
  const decls = [];
  rule.each((node) => {
    if (node.type !== "decl") return;
    const prop = node.prop.toLowerCase();
    if (prop === "background" || prop === "background-color") {
      const token = mapValue(node.value, surfaceToken);
      if (token) decls.push(`${prop}: var(${token})`);
    } else if (/^border(-(top|right|bottom|left))?(-color)?$/.test(prop)) {
      const token = mapValue(node.value, borderToken);
      if (token) {
        const side = prop.replace(/-color$/, "");
        decls.push(`${side}-color: var(${token})`);
      }
    }
  });
  return decls;
}

export function collectDarkRules() {
  const sheets = [
    ...GLOBAL_SHEETS.map((name) => ({ file: path.join(SRC, name), isModule: false })),
    ...listModuleFiles(SRC)
      .sort()
      .map((file) => ({ file, isModule: true })),
  ];
  const blocks = [];
  for (const { file, isModule } of sheets) {
    if (!fs.existsSync(file)) continue;
    const relative = path.relative(FRONTEND, file).split(path.sep).join("/");
    if (SKIPPED_FILES.test(relative)) continue;
    const guard = REPORT_FILES.test(relative) ? REPORT_GUARD : "";
    const root = postcss.parse(fs.readFileSync(file, "utf8"), { from: file });
    root.walkRules((rule) => {
      if (rule.parent?.type === "atrule" && /keyframes/i.test(rule.parent.name)) return;
      const decls = darkDeclarations(rule);
      if (!decls.length) return;
      const selectors = rule.selectors
        .map((selector) => resolveSelector(selector, file, isModule))
        .map((selector) => (selector ? skinnedDarkSelector(selector) : null))
        .filter(Boolean)
        .map((selector) => selector + guard);
      if (!selectors.length) return;
      const wrappers = [];
      for (let node = rule.parent; node && node.type === "atrule"; node = node.parent) {
        wrappers.unshift(`@${node.name} ${node.params}`);
      }
      blocks.push({ wrappers, selectors, decls, source: relative });
    });
  }
  return blocks;
}

function darkRulesCss() {
  let previousSource = "";
  return collectDarkRules()
    .map(({ wrappers, selectors, decls, source }) => {
      let css = `${selectors.join(",\n")} {\n${decls.map((d) => `  ${d};`).join("\n")}\n}`;
      for (const wrapper of [...wrappers].reverse()) css = `${wrapper} {\n${css}\n}`;
      const heading = source !== previousSource ? `\n/* ${source} */\n` : "";
      previousSource = source;
      return heading + css;
    })
    .join("\n");
}

export async function buildSkinSurfacesCss() {
  const list = collectSurfaceClasses()
    .map((name) => `.${name}`)
    .join(",\n");
  const css = `/*
 * Fichier généré par frontend/scripts/skinSurfaces.mjs : ne pas modifier à la main.
 * Blocs dont le fond est écrit en dur dans Classique : les autres thèmes les repeignent
 * en couleur de carte. Les blocs sans fond ou déjà sur les jetons du thème n'y sont pas.
 */
html[data-skinned] :is(#root, #modal-root) :is(${list}):not([data-sidebar-guide="sidebar-root"] *):not([data-portal-guide="sidebar-root"] *):not([data-report-export] *):not([data-report-pdf-capture] *):not([data-vex-report] *):not([class*="Badge"]):not([class*="badge"]):not([class*="Chip"]):not([class*="chip"]):not([class*="Pill"]):not([class*="pill"]):not([class*="Icon"]):not([class*="icon"]):not([class*="Avatar"]):not([class*="StatusDot"]):not([class*="InputWrap__"]):not([class*="fieldShell__"]):not([class*="tooltipWrapper__"]) {
  background-color: var(--msp-surface) !important;
  color: var(--msp-text) !important;
}

/*
 * Règles « html.dark » de Classique sombre dont le fond ou la bordure est un bleu marine
 * écrit en dur : dans les autres thèmes, la surface du thème de même rang.
 */
${darkRulesCss()}
`;
  const options = (await prettier.resolveConfig(OUTPUT)) || {};
  return prettier.format(css, { ...options, filepath: OUTPUT });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const css = await buildSkinSurfacesCss();
  fs.writeFileSync(OUTPUT, css);
  console.log(`${path.relative(FRONTEND, OUTPUT)} : ${css.split("\n").length} lignes`);
}

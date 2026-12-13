// Couleurs des pastilles « réseaux sociaux » du pied de rapport.
// L'icône prenait la couleur des liens et le cercle un fond clair fixe : avec une couleur
// de lien claire (pied de page sombre), on obtenait du blanc sur blanc. Le fond est
// maintenant dérivé du pied de page et la couleur de l'icône garantit un contraste lisible.

function parseHex(value) {
  const raw = String(value || "")
    .trim()
    .replace(/^#/, "");
  const hex =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw.slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function toHex(rgb) {
  return `#${rgb
    .map((c) =>
      Math.round(Math.min(255, Math.max(0, c)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mix(a, b, weightA) {
  return a.map((c, i) => c * weightA + b[i] * (1 - weightA));
}

export function resolveSocialChipColors(style = {}) {
  const footerBg = parseHex(style.footerBg || "#ffffff") || [255, 255, 255];
  const candidates = [style.footerLink || "#115e59", style.footerText || "#1e3a5f", style.accent]
    .map(parseHex)
    .filter(Boolean);
  // Couleur d'icône : la couleur des liens si elle se détache du pied de page, sinon le texte.
  let fg = candidates.find((rgb) => contrast(rgb, footerBg) >= 3) || candidates[0];
  if (!fg) fg = luminance(footerBg) > 0.45 ? [15, 23, 42] : [255, 255, 255];
  const bg = mix(fg, footerBg, 0.14);
  if (contrast(fg, bg) < 3) {
    fg = luminance(bg) > 0.45 ? [15, 23, 42] : [255, 255, 255];
  }
  return { fg: toHex(fg), bg: toHex(bg) };
}

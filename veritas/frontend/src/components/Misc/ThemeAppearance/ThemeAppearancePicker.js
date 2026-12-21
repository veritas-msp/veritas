import { useMemo, useState } from "react";
import { toast } from "react-toastify";
import { useAppLocale } from "../../../hooks/useAppLocale";
import { useTheme } from "../../../hooks/useTheme";
import { getFixedSkinMode, getPaletteSkinPreview } from "../../../styles/themeVariables";
import { getThemeAppearanceCopy } from "./themeAppearanceI18n";
import s from "./ThemeAppearancePicker.module.css";

/* Aperçus des thèmes à deux modes ; ceux des thèmes palette viennent de themeVariables. */
const PREVIEWS = {
  "classic-light": {
    page: "#e8f1fa",
    side: "#ffffff",
    card: "#ffffff",
    line: "#9aabc0",
    accent: "#2b5fab",
  },
  "classic-dark": {
    page: "#02050a",
    side: "#0c1220",
    card: "#1f2d4a",
    line: "#3d5478",
    accent: "#5a9de0",
  },
  "olive-light": {
    page: "#5c6a4e",
    side: "#4e5c42",
    card: "#667456",
    line: "#3a4432",
    accent: "#e6cc62",
  },
  "olive-dark": {
    page: "#1c2018",
    side: "#141814",
    card: "#262b22",
    line: "#4a5440",
    accent: "#d4c15a",
  },
  "miami-light": {
    page: "#fff0f6",
    side: "#ffe3f2",
    card: "#fff7fb",
    line: "#f0b4ce",
    accent: "#ff2f92",
  },
  "miami-dark": {
    page: "#120814",
    side: "#0c0610",
    card: "#241028",
    line: "#6b2d78",
    accent: "#5ce1e6",
  },
  "xp-light": {
    page: "#ece9d8",
    side: "#245edc",
    card: "#ffffff",
    line: "#aca899",
    accent: "#0054e3",
  },
  "xp-dark": {
    page: "#1a1a1a",
    side: "#0a246a",
    card: "#2a2a2a",
    line: "#5a5a5a",
    accent: "#3c81f3",
  },
  "liquidglass-light": {
    page: "radial-gradient(at 8% 10%, rgba(84, 142, 255, 0.65) 0, transparent 55%), radial-gradient(at 95% 5%, rgba(255, 120, 190, 0.55) 0, transparent 50%), radial-gradient(at 90% 95%, rgba(48, 210, 186, 0.5) 0, transparent 55%), linear-gradient(135deg, #d9e6ff, #efe4ff 45%, #ffe6f0 70%, #dcf6ee)",
    side: "rgba(255, 255, 255, 0.32)",
    card: "rgba(255, 255, 255, 0.4)",
    line: "rgba(60, 60, 67, 0.22)",
    accent: "#007aff",
  },
  "liquidglass-dark": {
    page: "radial-gradient(at 8% 10%, rgba(48, 98, 255, 0.7) 0, transparent 55%), radial-gradient(at 95% 5%, rgba(186, 64, 255, 0.55) 0, transparent 50%), radial-gradient(at 90% 95%, rgba(0, 196, 172, 0.45) 0, transparent 55%), linear-gradient(160deg, #04060f, #0b0920 52%, #04121a)",
    side: "rgba(255, 255, 255, 0.06)",
    card: "rgba(255, 255, 255, 0.1)",
    line: "rgba(255, 255, 255, 0.18)",
    accent: "#0a84ff",
  },
};

/*
 * Une tuile par famille de thème. Classique, Olive, Miami, Windows XP et Liquid Glass existent en clair
 * et en sombre (sélecteur dans la tuile) ; les thèmes palette n'ont qu'une apparence.
 */
const FAMILIES = [
  { skin: "classic", copyKey: "classic", dual: true },
  { skin: "olive", copyKey: "olive", dual: true },
  { skin: "miami", copyKey: "miami", dual: true },
  { skin: "xp", copyKey: "xp", dual: true },
  { skin: "liquidglass", copyKey: "liquidglass", dual: true },
  { skin: "nord", copyKey: "nord" },
  { skin: "solarized", copyKey: "solarized" },
  { skin: "matrix", copyKey: "matrix" },
  { skin: "arrakis", copyKey: "arrakis" },
  { skin: "br2049", copyKey: "br2049" },
];

const MODE_KEYS = { light: "Light", dark: "Dark" };

function previewFor(skin, mode) {
  return PREVIEWS[`${skin}-${mode}`] || getPaletteSkinPreview(skin);
}

export default function ThemeAppearancePicker() {
  const locale = useAppLocale();
  const copy = useMemo(() => getThemeAppearanceCopy(locale), [locale]);
  const { theme, skin, setAppearance } = useTheme();
  const [saving, setSaving] = useState(false);

  const select = async (nextSkin, nextMode) => {
    if (saving) return;
    if (skin === nextSkin && theme === nextMode) return;
    setSaving(true);
    try {
      await setAppearance(nextSkin, nextMode);
      toast.success(copy.saved);
    } catch {
      toast.error(copy.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={s.picker}>
      <div className={s.grid} role="radiogroup" aria-label={copy.label} data-theme-picker="grid">
        {FAMILIES.map((family) => {
          const familyActive = skin === family.skin;
          const fixedMode = getFixedSkinMode(family.skin);
          // Mode montré : celui du thème actif s'il s'agit de cette famille, sinon le mode
          // courant de l'utilisateur (une famille à deux modes s'ouvre dans ce mode-là).
          const shownMode =
            fixedMode || (familyActive ? theme : theme === "dark" ? "dark" : "light");
          const preview = previewFor(family.skin, shownMode);
          const name = family.dual ? copy[`${family.copyKey}Name`] : copy[family.copyKey];
          const blurb = family.dual
            ? copy[`${family.copyKey}${MODE_KEYS[shownMode]}Desc`]
            : copy[`${family.copyKey}Desc`];
          const variantLabel = (mode) =>
            family.dual ? copy[`${family.copyKey}${MODE_KEYS[mode]}`] : name;
          return (
            <div key={family.skin} className={`${s.tile} ${familyActive ? s.tileActive : ""}`}>
              <button
                type="button"
                role="radio"
                aria-checked={familyActive && (!family.dual || theme === shownMode)}
                aria-label={variantLabel(shownMode)}
                className={s.tileMain}
                disabled={saving}
                onClick={() => select(family.skin, shownMode)}
                title={blurb}
              >
                <span className={s.mini} style={{ background: preview.page }} aria-hidden>
                  <span className={s.miniSide} style={{ background: preview.side }}>
                    <span style={{ background: preview.accent }} />
                    <span style={{ background: preview.line }} />
                    <span style={{ background: preview.line }} />
                  </span>
                  <span
                    className={s.miniSheet}
                    style={{ background: preview.card, borderColor: preview.line }}
                  >
                    <span className={s.miniTitle} style={{ background: preview.line }} />
                    <span className={s.miniAccent} style={{ background: preview.accent }} />
                  </span>
                </span>
                <span className={s.name}>{name}</span>
                <span className={s.blurb}>{blurb}</span>
              </button>
              <div className={s.modes}>
                {family.dual ? (
                  ["light", "dark"].map((mode) => {
                    const on = familyActive && theme === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={variantLabel(mode)}
                        className={`${s.modeOption} ${on ? s.modeOptionOn : ""}`}
                        disabled={saving}
                        onClick={() => select(family.skin, mode)}
                      >
                        {mode === "dark" ? copy.modeDark : copy.modeLight}
                      </button>
                    );
                  })
                ) : (
                  <span className={s.modeTag}>
                    {fixedMode === "dark" ? copy.modeDark : copy.modeLight}
                  </span>
                )}
                <span className={s.tick} aria-hidden />
              </div>
            </div>
          );
        })}
      </div>
      {saving ? <span className={s.status}>{copy.saving}</span> : null}
    </div>
  );
}

import { useMemo, useState } from "react";
import { toast } from "react-toastify";
import { useAppLocale } from "../../../hooks/useAppLocale";
import { useTheme } from "../../../hooks/useTheme";
import { getThemeAppearanceCopy } from "./themeAppearanceI18n";
import s from "./ThemeAppearancePicker.module.css";

// One entry per variant, light then dark: the grid shows each theme's pair on one row.
// copyKey names the label in themeAppearanceI18n (its description is copyKey + "Desc").
const APPEARANCES = [
  {
    skin: "classic",
    mode: "light",
    copyKey: "classicLight",
    preview: { page: "#e8f1fa", side: "#ffffff", card: "#ffffff", accent: "#2b5fab" },
  },
  {
    skin: "classic",
    mode: "dark",
    copyKey: "classicDark",
    preview: { page: "#02050a", side: "#0c1220", card: "#1f2d4a", accent: "#5a9de0" },
  },
  {
    skin: "olive",
    mode: "light",
    copyKey: "oliveLight",
    preview: { page: "#5c6a4e", side: "#4e5c42", card: "#667456", accent: "#e6cc62" },
  },
  {
    skin: "olive",
    mode: "dark",
    copyKey: "oliveDark",
    preview: { page: "#1c2018", side: "#141814", card: "#262b22", accent: "#d4c15a" },
  },
  {
    skin: "miami",
    mode: "light",
    copyKey: "miamiLight",
    preview: { page: "#fff0f6", side: "#ffe3f2", card: "#fff7fb", accent: "#ff2f92" },
  },
  {
    skin: "miami",
    mode: "dark",
    copyKey: "miamiDark",
    preview: { page: "#120814", side: "#0c0610", card: "#241028", accent: "#5ce1e6" },
  },
  {
    skin: "xp",
    mode: "light",
    copyKey: "xpLight",
    preview: { page: "#ece9d8", side: "#245edc", card: "#ffffff", accent: "#0054e3" },
  },
  {
    skin: "xp",
    mode: "dark",
    copyKey: "xpDark",
    preview: { page: "#1a1a1a", side: "#0a246a", card: "#2a2a2a", accent: "#3c81f3" },
  },
  {
    skin: "aurora",
    mode: "light",
    copyKey: "auroraLight",
    preview: { page: "#edf2f6", side: "#1e2a3a", card: "#ffffff", accent: "#0f7c6c" },
  },
  {
    skin: "aurora",
    mode: "dark",
    copyKey: "auroraDark",
    preview: { page: "#0f1620", side: "#0a1018", card: "#172230", accent: "#5ed6b4" },
  },
  {
    skin: "paper",
    mode: "light",
    copyKey: "paperLight",
    preview: { page: "#f3eee3", side: "#ebe3d2", card: "#fffdf7", accent: "#9b2c2c" },
  },
  {
    skin: "paper",
    mode: "dark",
    copyKey: "paperDark",
    preview: { page: "#1b1612", side: "#14100d", card: "#251f19", accent: "#d9a55b" },
  },
  {
    skin: "terminal",
    mode: "light",
    copyKey: "terminalLight",
    preview: { page: "#edf4e9", side: "#0f2a15", card: "#fbfdf9", accent: "#1f7a3a" },
  },
  {
    skin: "terminal",
    mode: "dark",
    copyKey: "terminalDark",
    preview: { page: "#050a06", side: "#020503", card: "#0b140d", accent: "#3ef07a" },
  },
  {
    skin: "lavender",
    mode: "light",
    copyKey: "lavenderLight",
    preview: { page: "#f3f0fa", side: "#ebe5f9", card: "#ffffff", accent: "#6d4bd1" },
  },
  {
    skin: "lavender",
    mode: "dark",
    copyKey: "lavenderDark",
    preview: { page: "#15111e", side: "#110d18", card: "#1f1a2b", accent: "#b69cff" },
  },
];

export default function ThemeAppearancePicker() {
  const locale = useAppLocale();
  const copy = useMemo(() => getThemeAppearanceCopy(locale), [locale]);
  const { theme, skin, setAppearance } = useTheme();
  const [saving, setSaving] = useState(false);

  const select = async (option) => {
    if (saving) return;
    if (skin === option.skin && theme === option.mode) return;
    setSaving(true);
    try {
      await setAppearance(option.skin, option.mode);
      toast.success(copy.saved);
    } catch {
      toast.error(copy.error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={s.wrap}>
      <div className={s.list} role="radiogroup" aria-label={copy.label} data-theme-picker="grid">
        {APPEARANCES.map((option) => {
          const active = skin === option.skin && theme === option.mode;
          const { preview } = option;
          return (
            <button
              key={`${option.skin}-${option.mode}`}
              type="button"
              role="radio"
              aria-checked={active}
              className={`${s.row} ${active ? s.rowActive : ""}`}
              disabled={saving}
              onClick={() => select(option)}
            >
              <span className={s.swatch} style={{ background: preview.page }} aria-hidden>
                <span className={s.side} style={{ background: preview.side }} />
                <span className={s.main} style={{ background: preview.card }}>
                  <span className={s.line} style={{ background: preview.accent }} />
                </span>
              </span>
              <span className={s.text}>
                <span className={s.title}>{copy[option.copyKey]}</span>
                <span className={s.desc}>{copy[`${option.copyKey}Desc`]}</span>
              </span>
              <span className={s.mark} aria-hidden />
            </button>
          );
        })}
      </div>
      {saving ? <span className={s.status}>{copy.saving}</span> : null}
    </div>
  );
}

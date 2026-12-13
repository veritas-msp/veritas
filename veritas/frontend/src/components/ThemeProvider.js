import { createContext, useState, useEffect, useMemo, useCallback } from "react";
import {
  applyThemeToRoot,
  getFixedSkinMode,
  isKnownSkin,
  normalizeSkin,
} from "../styles/themeVariables";
import { getUserSetting, saveUserSetting } from "../api/platform/userSettings";
import {
  APP_UI_THEME_KEY,
  applyAdminDefaultThemeIfAllowed,
  markUserThemeChoice,
  normalizeAppearance,
  readStoredSkin,
  readStoredTheme,
  THEME_SKIN_KEY,
  THEME_STORAGE_KEY,
} from "../utils/themePreferences";

export const ThemeContext = createContext();

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => readStoredTheme() || "light");
  const [skin, setSkinState] = useState(() => readStoredSkin());
  const [adminThemeSetting, setAdminThemeSetting] = useState("light");

  useEffect(() => {
    const authPaths = [
      "/login",
      "/portail",
      "/portail/activation",
      "/portail/inscription",
      "/reset-password",
    ];
    const isAuthRoute = authPaths.includes(window.location.pathname);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
      localStorage.setItem(THEME_SKIN_KEY, skin);
    } catch {}
    applyThemeToRoot(isAuthRoute ? "light" : theme, isAuthRoute ? "classic" : skin);
  }, [theme, skin]);

  useEffect(() => {
    // Sans session (connexion, mot de passe oublié, installation), l'appel renvoie 401 :
    // le thème mémorisé dans le navigateur suffit.
    const anonymousPaths = [
      "/login",
      "/portail",
      "/portail/activation",
      "/portail/inscription",
      "/reset-password",
      "/setup",
    ];
    if (anonymousPaths.includes(window.location.pathname)) return undefined;
    let cancelled = false;
    getUserSetting(APP_UI_THEME_KEY)
      .then((payload) => {
        if (cancelled) return;
        const parsed = normalizeAppearance(payload?.value ?? payload?.setting_value ?? null);
        if (!parsed) return;
        markUserThemeChoice();
        setSkinState(parsed.skin);
        setThemeState(getFixedSkinMode(parsed.skin) || parsed.mode);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onSettingsUpdated = (event) => {
      applyAdminDefaultThemeIfAllowed(event.detail?.app_default_theme || "light");
    };
    const onAdminThemeSetting = (event) => {
      setAdminThemeSetting(event.detail || "light");
    };
    const onThemeApplied = (event) => {
      const nextSkin = isKnownSkin(event.detail?.skin) ? normalizeSkin(event.detail.skin) : null;
      const nextTheme = getFixedSkinMode(nextSkin) || event.detail?.theme;
      if (nextTheme === "dark" || nextTheme === "light") {
        setThemeState(nextTheme);
      }
      if (nextSkin) {
        setSkinState(nextSkin);
      }
    };
    window.addEventListener("appGeneralSettingsUpdated", onSettingsUpdated);
    window.addEventListener("appAdminThemeSetting", onAdminThemeSetting);
    window.addEventListener("appThemeApplied", onThemeApplied);
    return () => {
      window.removeEventListener("appGeneralSettingsUpdated", onSettingsUpdated);
      window.removeEventListener("appAdminThemeSetting", onAdminThemeSetting);
      window.removeEventListener("appThemeApplied", onThemeApplied);
    };
  }, []);

  useEffect(() => {
    if (adminThemeSetting !== "system") return undefined;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      applyAdminDefaultThemeIfAllowed("system");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [adminThemeSetting]);

  const persistAppearance = useCallback((mode, nextSkin) => {
    saveUserSetting(APP_UI_THEME_KEY, {
      skin: nextSkin,
      mode,
    }).catch(() => {});
  }, []);

  const setThemeWithUserChoice = useCallback(
    (nextTheme) => {
      const mode = nextTheme === "dark" ? "dark" : "light";
      // Un thème à apparence unique (Nord, Solarized…) n'a pas d'autre mode : basculer
      // clair / sombre depuis lui ramène au thème Classique dans le mode demandé.
      const fixedMode = getFixedSkinMode(skin);
      const nextSkin = fixedMode && fixedMode !== mode ? "classic" : skin;
      markUserThemeChoice();
      if (nextSkin !== skin) setSkinState(nextSkin);
      setThemeState(mode);
      persistAppearance(mode, nextSkin);
    },
    [persistAppearance, skin],
  );

  const toggleTheme = useCallback(() => {
    setThemeWithUserChoice(theme === "light" ? "dark" : "light");
  }, [theme, setThemeWithUserChoice]);

  const setAppearance = useCallback(
    async (nextSkin, nextMode) => {
      const resolvedSkin = normalizeSkin(nextSkin);
      const mode = getFixedSkinMode(resolvedSkin) || (nextMode === "dark" ? "dark" : "light");
      const previousSkin = skin;
      const previousMode = theme;
      markUserThemeChoice();
      setSkinState(resolvedSkin);
      setThemeState(mode);
      try {
        await saveUserSetting(APP_UI_THEME_KEY, {
          skin: resolvedSkin,
          mode,
        });
      } catch (error) {
        setSkinState(previousSkin);
        setThemeState(previousMode);
        throw error;
      }
    },
    [skin, theme],
  );

  const value = useMemo(
    () => ({
      theme,
      skin,
      toggleTheme,
      setTheme: setThemeWithUserChoice,
      setAppearance,
    }),
    [theme, skin, toggleTheme, setThemeWithUserChoice, setAppearance],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

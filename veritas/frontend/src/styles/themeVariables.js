const CLASSIC_LIGHT = {
  "--bg-primary": "#ffffff",
  "--bg-secondary": "#f3f5f8",
  "--bg-tertiary": "#e8edf3",
  "--bg-sidebar": "#ffffff",
  "--text-primary": "#000000",
  "--text-secondary": "#000000",
  "--text-muted": "#4b5563",
  "--text-inverted": "#ffffff",
  "--border-primary": "#cfd6e0",
  "--border-secondary": "#b6c0ce",
  "--accent-primary": "#4f46e5",
  "--accent-secondary": "#6366f1",
  "--shadow-color": "rgba(0, 0, 0, 0.12)",
  "--msp-bg": "#e8f1fa",
  "--msp-page-bg": "#e8f1fa",
  "--msp-surface": "#ffffff",
  "--msp-surface-2": "#eef3f8",
  "--msp-surface-3": "#e6edf5",
  "--msp-border": "#9aabc0",
  "--msp-border-light": "#b0bfd0",
  "--msp-text": "#0a1422",
  "--msp-muted": "#4a5a70",
  "--msp-muted-light": "#6e8098",
  "--msp-accent": "#2b5fab",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#2b5fab",
  "--msp-on-accent": "#ffffff",
  "--msp-accent-soft": "rgba(43, 95, 171, 0.12)",
  // Aliases used by some components.
  "--msp-accent-dark": "#1e4a8a",
  "--msp-accent-hover": "#1e4a8a",
  "--msp-primary": "#2b5fab",
  "--msp-text-secondary": "#4a5a70",
  "--msp-border-strong": "#9aabc0",
};

const CLASSIC_DARK = {
  "--bg-primary": "#070b14",
  "--bg-secondary": "#11182a",
  "--bg-tertiary": "#162033",
  "--bg-sidebar": "#0c1220",
  "--text-primary": "#f3f6fb",
  "--text-secondary": "#d5dde8",
  "--text-muted": "#9aabbf",
  "--text-inverted": "#0a1018",
  "--border-primary": "#2a3a55",
  "--border-secondary": "#3a4f6e",
  "--accent-primary": "#6366f1",
  "--accent-secondary": "#818cf8",
  "--shadow-color": "rgba(0, 0, 0, 0.45)",
  "--msp-bg": "#02050a",
  "--msp-page-bg": "#02050a",
  "--msp-surface": "#1f2d4a",
  "--msp-surface-2": "#162338",
  "--msp-surface-3": "#283858",
  "--msp-border": "#3d5478",
  "--msp-border-light": "#2c3d5a",
  "--msp-text": "#f0f4fa",
  "--msp-muted": "#9bb0c9",
  "--msp-muted-light": "#7a93b0",
  "--msp-accent": "#5a9de0",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#3573c4",
  "--msp-on-accent": "#ffffff",
  "--msp-accent-soft": "rgba(90, 157, 224, 0.18)",
  // Statuts éclaircis pour le fond marine (les valeurs par défaut sont pensées pour le clair).
  "--msp-success": "#5cc99a",
  "--msp-success-soft": "rgba(92, 201, 154, 0.16)",
  "--msp-warn": "#e8a85c",
  "--msp-warn-soft": "rgba(232, 168, 92, 0.16)",
  "--msp-danger": "#f08c8c",
  "--msp-danger-soft": "rgba(240, 140, 140, 0.16)",
  // Aliases used by some components.
  "--msp-accent-dark": "#2c5fa6",
  "--msp-accent-hover": "#2c5fa6",
  "--msp-primary": "#5a9de0",
  "--msp-text-secondary": "#9bb0c9",
  "--msp-border-strong": "#3d5478",
};

const OLIVE_FONT = 'Tahoma, "Trebuchet MS", Verdana, "Segoe UI", sans-serif';

const OLIVE_LIGHT = {
  "--msp-accent-strong": "#fbf1c4",
  "--bg-primary": "#5c6a4e",
  "--bg-secondary": "#526246",
  "--bg-tertiary": "#3e4a36",
  "--bg-sidebar": "#4e5c42",
  "--text-primary": "#e8eedc",
  "--text-secondary": "#d4dcc8",
  "--text-muted": "#b7c2a6",
  "--text-inverted": "#1c1a10",
  "--border-primary": "#3a4432",
  "--border-secondary": "#2c3426",
  "--accent-primary": "#e6cc62",
  "--accent-secondary": "#f3dc86",
  "--shadow-color": "rgba(20, 24, 16, 0.35)",
  "--accent-primary-alpha": "rgba(230, 204, 98, 0.2)",
  "--accent-primary-faded": "rgba(230, 204, 98, 0.12)",
  "--accent-primary-rgb": "230, 204, 98",
  "--calendar-picker-filter": "invert(1) hue-rotate(40deg) brightness(0.9)",
  "--msp-bg": "#5c6a4e",
  "--msp-page-bg": "#5c6a4e",
  "--msp-surface": "#5a6750",
  "--msp-surface-2": "#2e3428",
  "--msp-surface-3": "#3e4636",
  "--msp-surface-muted": "#526246",
  "--msp-border": "#3a4432",
  "--msp-border-light": "#7c8a6c",
  "--msp-text": "#eef3e4",
  "--msp-muted": "#e0e6d8",
  "--msp-text-muted": "#e0e6d8",
  "--msp-muted-light": "#cdd5c1",
  "--msp-accent": "#e6cc62",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#e6cc62",
  "--msp-accent-dark": "#f3dc86",
  // Olive clair : fonds teintés sombres, pour que l'accent et les statuts restent lisibles
  // sur le vert moyen.
  "--msp-accent-soft": "#48492f",
  "--msp-on-accent": "#1c1a10",
  "--msp-success": "#d4ea8a",
  "--msp-success-soft": "#3f4a2e",
  "--msp-warn": "#e6cc62",
  "--msp-warn-soft": "#48492f",
  "--msp-danger": "#ffb7a6",
  "--msp-danger-soft": "#4f3e33",
  "--msp-radius": "2px",
  "--msp-radius-sm": "0px",
  "--msp-radius-md": "2px",
  "--msp-radius-btn": "0px",
  "--msp-shadow": "inset 0 1px 0 rgba(255, 255, 255, 0.08)",
  "--msp-shadow-sm": "inset 0 1px 0 rgba(255, 255, 255, 0.12)",
  "--msp-shadow-lg": "0 10px 24px rgba(20, 24, 16, 0.35)",
  "--msp-shadow-panel": "none",
  "--msp-kpi-active-bg": "linear-gradient(180deg, #6e7c5e 0%, #5c6a4e 100%)",
  "--msp-font": OLIVE_FONT,
  "--app-font": OLIVE_FONT,
  "--msp-input-s-radius": "0px",
  "--msp-input-m-radius": "0px",
  "--msp-input-l-radius": "0px",
  "--msp-input-xl-radius": "0px",
  "--portal-bg": "#5c6a4e",
  "--portal-sidebar-bg": "#4e5c42",
  "--portal-surface": "#5a6750",
  "--portal-surface-alt": "#2e3428",
  "--portal-border": "#3a4432",
  "--portal-border-light": "#7c8a6c",
  "--portal-text": "#eef3e4",
  "--portal-text-secondary": "#d4dcc8",
  "--portal-text-muted": "#b7c2a6",
  "--portal-accent": "#e6cc62",
  "--portal-accent-soft": "rgba(230, 204, 98, 0.2)",
  "--portal-accent-text": "#f3dc86",
  "--portal-hover": "rgba(230, 204, 98, 0.1)",
  "--portal-hover-strong": "rgba(230, 204, 98, 0.18)",
  "--portal-badge-bg": "#3e4636",
  // Aliases used by some components.
  "--msp-accent-hover": "#f3dc86",
  "--msp-primary": "#e6cc62",
  "--msp-text-secondary": "#e0e6d8",
  "--msp-border-strong": "#3a4432",
};

const OLIVE_DARK = {
  "--bg-primary": "#1c2018",
  "--bg-secondary": "#141814",
  "--bg-tertiary": "#2a3026",
  "--bg-sidebar": "#141814",
  "--text-primary": "#dce3d0",
  "--text-secondary": "#c5ceba",
  "--text-muted": "#93a084",
  "--text-inverted": "#141814",
  "--border-primary": "#3a4232",
  "--border-secondary": "#4a5440",
  "--accent-primary": "#d4c15a",
  "--accent-secondary": "#e8d48a",
  "--shadow-color": "rgba(0, 0, 0, 0.55)",
  "--accent-primary-alpha": "rgba(212, 193, 90, 0.18)",
  "--accent-primary-faded": "rgba(212, 193, 90, 0.12)",
  "--accent-primary-rgb": "212, 193, 90",
  "--calendar-picker-filter": "invert(1) hue-rotate(40deg) brightness(0.85)",
  "--msp-bg": "#1c2018",
  "--msp-page-bg": "#1c2018",
  "--msp-surface": "#262b22",
  "--msp-surface-2": "#2e3428",
  "--msp-surface-3": "#3a4234",
  "--msp-surface-muted": "#161a14",
  "--msp-border": "#4a5440",
  "--msp-border-light": "#32382c",
  "--msp-text": "#dce3d0",
  "--msp-muted": "#a4af98",
  "--msp-text-muted": "#a4af98",
  "--msp-muted-light": "#919c88",
  "--msp-accent": "#d4c15a",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#d4c15a",
  "--msp-accent-dark": "#e8d48a",
  "--msp-accent-soft": "rgba(212, 193, 90, 0.16)",
  "--msp-on-accent": "#1a1810",
  "--msp-success": "#9ec45a",
  "--msp-success-soft": "rgba(158, 196, 90, 0.16)",
  "--msp-warn": "#e0c45a",
  "--msp-warn-soft": "rgba(224, 196, 90, 0.16)",
  "--msp-danger": "#d46a5c",
  "--msp-danger-soft": "rgba(212, 106, 92, 0.18)",
  "--msp-radius": "2px",
  "--msp-radius-sm": "0px",
  "--msp-radius-md": "2px",
  "--msp-radius-btn": "0px",
  "--msp-shadow": "inset 0 1px 0 rgba(255, 255, 255, 0.04)",
  "--msp-shadow-sm": "none",
  "--msp-shadow-lg": "0 16px 36px rgba(0, 0, 0, 0.45)",
  "--msp-shadow-panel": "none",
  "--msp-kpi-active-bg": "linear-gradient(180deg, #32382c 0%, #262b22 100%)",
  "--msp-font": OLIVE_FONT,
  "--app-font": OLIVE_FONT,
  "--msp-input-s-radius": "0px",
  "--msp-input-m-radius": "0px",
  "--msp-input-l-radius": "0px",
  "--msp-input-xl-radius": "0px",
  "--portal-bg": "#1c2018",
  "--portal-sidebar-bg": "#141814",
  "--portal-surface": "#262b22",
  "--portal-surface-alt": "#2e3428",
  "--portal-border": "#4a5440",
  "--portal-border-light": "#32382c",
  "--portal-text": "#dce3d0",
  "--portal-text-secondary": "#c5ceba",
  "--portal-text-muted": "#93a084",
  "--portal-accent": "#d4c15a",
  "--portal-accent-soft": "rgba(212, 193, 90, 0.16)",
  "--portal-accent-text": "#e8d48a",
  "--portal-hover": "rgba(212, 193, 90, 0.08)",
  "--portal-hover-strong": "rgba(212, 193, 90, 0.14)",
  "--portal-badge-bg": "#3a4234",
  // Aliases used by some components.
  "--msp-accent-hover": "#e8d48a",
  "--msp-primary": "#d4c15a",
  "--msp-text-secondary": "#a4af98",
  "--msp-border-strong": "#4a5440",
};

const MIAMI_FONT = '"Century Gothic", "Trebuchet MS", "Segoe UI", sans-serif';

const MIAMI_LIGHT = {
  "--bg-primary": "#fff0f6",
  "--bg-secondary": "#ffe3f2",
  "--bg-tertiary": "#ffd0e8",
  "--bg-sidebar": "#ffe3f2",
  "--text-primary": "#3a1230",
  "--text-secondary": "#6d3054",
  "--text-muted": "#9a5474",
  "--text-inverted": "#fff7fb",
  "--border-primary": "#f0b4ce",
  "--border-secondary": "#f8d5e4",
  "--accent-primary": "#ff2f92",
  "--accent-secondary": "#00b7c7",
  "--shadow-color": "rgba(255, 47, 146, 0.18)",
  "--accent-primary-alpha": "rgba(255, 47, 146, 0.16)",
  "--accent-primary-faded": "rgba(255, 47, 146, 0.1)",
  "--accent-primary-rgb": "255, 47, 146",
  "--calendar-picker-filter": "none",
  "--msp-bg": "#fff0f6",
  "--msp-page-bg": "#fff0f6",
  "--msp-surface": "#fff7fb",
  "--msp-surface-2": "#ffffff",
  "--msp-surface-3": "#ffd6ea",
  "--msp-surface-muted": "#ffe9f4",
  "--msp-border": "#f0b4ce",
  "--msp-border-light": "#f8d5e4",
  "--msp-text": "#3a1230",
  "--msp-muted": "#914f6d",
  "--msp-text-muted": "#914f6d",
  "--msp-muted-light": "#a17188",
  "--msp-accent": "#d1146f",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#d1146f",
  "--msp-accent-dark": "#d34413",
  "--msp-accent-soft": "rgba(255, 47, 146, 0.14)",
  "--msp-on-accent": "#ffffff",
  "--msp-success": "#0b7d6e",
  "--msp-success-soft": "rgba(15, 157, 138, 0.16)",
  "--msp-warn": "#f97316",
  "--msp-warn-soft": "rgba(249, 115, 22, 0.16)",
  "--msp-danger": "#e11d48",
  "--msp-danger-soft": "rgba(225, 29, 72, 0.14)",
  "--msp-radius": "16px",
  "--msp-radius-sm": "10px",
  "--msp-radius-md": "16px",
  "--msp-radius-btn": "999px",
  "--msp-shadow": "0 8px 24px rgba(255, 47, 146, 0.12)",
  "--msp-shadow-sm": "0 1px 0 rgba(255, 255, 255, 0.8)",
  "--msp-shadow-lg": "0 18px 40px rgba(255, 47, 146, 0.18)",
  "--msp-shadow-panel": "0 8px 24px rgba(255, 47, 146, 0.1)",
  "--msp-kpi-active-bg": "linear-gradient(135deg, #ffe3f6 0%, #d9fbff 100%)",
  "--msp-font": MIAMI_FONT,
  "--app-font": MIAMI_FONT,
  "--msp-input-s-radius": "12px",
  "--msp-input-m-radius": "12px",
  "--msp-input-l-radius": "12px",
  "--msp-input-xl-radius": "12px",
  "--portal-bg": "#fff0f6",
  "--portal-sidebar-bg": "#ffe3f2",
  "--portal-surface": "#fff7fb",
  "--portal-surface-alt": "#ffffff",
  "--portal-border": "#f0b4ce",
  "--portal-border-light": "#f8d5e4",
  "--portal-text": "#3a1230",
  "--portal-text-secondary": "#6d3054",
  "--portal-text-muted": "#9a5474",
  "--portal-accent": "#ff2f92",
  "--portal-accent-soft": "rgba(255, 47, 146, 0.14)",
  "--portal-accent-text": "#d41274",
  "--portal-hover": "rgba(0, 183, 199, 0.12)",
  "--portal-hover-strong": "rgba(255, 47, 146, 0.16)",
  "--portal-badge-bg": "#ffd6ea",
  // Aliases used by some components.
  "--msp-accent-hover": "#ff6b3d",
  "--msp-primary": "#eb2b86",
  "--msp-text-secondary": "#914f6d",
  "--msp-border-strong": "#f0b4ce",
  // Accent strong enough for text on the light surfaces.
  "--msp-accent-strong": "#b0105f",
};

const MIAMI_DARK = {
  "--bg-primary": "#120814",
  "--bg-secondary": "#0c0610",
  "--bg-tertiary": "#3d1848",
  "--bg-sidebar": "#0c0610",
  "--text-primary": "#ffe6f6",
  "--text-secondary": "#f3c0de",
  "--text-muted": "#d4a8c4",
  "--text-inverted": "#1a0612",
  "--border-primary": "#6b2d78",
  "--border-secondary": "#3d1848",
  "--accent-primary": "#ff3caf",
  "--accent-secondary": "#5ce1e6",
  "--shadow-color": "rgba(255, 60, 175, 0.28)",
  "--accent-primary-alpha": "rgba(255, 60, 175, 0.22)",
  "--accent-primary-faded": "rgba(92, 225, 230, 0.12)",
  "--accent-primary-rgb": "255, 60, 175",
  "--calendar-picker-filter": "invert(1) hue-rotate(280deg) brightness(0.85)",
  "--msp-bg": "#120814",
  "--msp-page-bg": "#120814",
  "--msp-surface": "#241028",
  "--msp-surface-2": "#1a0c22",
  "--msp-surface-3": "#3d1848",
  "--msp-surface-muted": "#180a1e",
  "--msp-border": "#6b2d78",
  "--msp-border-light": "#3d1848",
  "--msp-text": "#ffe6f6",
  "--msp-muted": "#d4a8c4",
  "--msp-text-muted": "#d4a8c4",
  "--msp-muted-light": "#a87898",
  "--msp-accent": "#ff3caf",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#ff3caf",
  "--msp-accent-dark": "#5ce1e6",
  "--msp-accent-soft": "rgba(255, 60, 175, 0.18)",
  "--msp-on-accent": "#1a0612",
  "--msp-success": "#3dffe8",
  "--msp-success-soft": "rgba(61, 255, 232, 0.14)",
  "--msp-warn": "#ffb020",
  "--msp-warn-soft": "rgba(255, 176, 32, 0.16)",
  "--msp-danger": "#ff4d6d",
  "--msp-danger-soft": "rgba(255, 77, 109, 0.16)",
  "--msp-radius": "16px",
  "--msp-radius-sm": "10px",
  "--msp-radius-md": "16px",
  "--msp-radius-btn": "999px",
  "--msp-shadow": "0 8px 24px rgba(0, 0, 0, 0.35)",
  "--msp-shadow-sm": "none",
  "--msp-shadow-lg": "0 18px 48px rgba(255, 60, 175, 0.22)",
  "--msp-shadow-panel": "0 0 24px rgba(92, 225, 230, 0.08)",
  "--msp-kpi-active-bg": "linear-gradient(135deg, #3d1848 0%, #12343a 100%)",
  "--msp-font": MIAMI_FONT,
  "--app-font": MIAMI_FONT,
  "--msp-input-s-radius": "12px",
  "--msp-input-m-radius": "12px",
  "--msp-input-l-radius": "12px",
  "--msp-input-xl-radius": "12px",
  "--portal-bg": "#120814",
  "--portal-sidebar-bg": "#0c0610",
  "--portal-surface": "#241028",
  "--portal-surface-alt": "#1a0c22",
  "--portal-border": "#6b2d78",
  "--portal-border-light": "#3d1848",
  "--portal-text": "#ffe6f6",
  "--portal-text-secondary": "#f3c0de",
  "--portal-text-muted": "#d4a8c4",
  "--portal-accent": "#ff3caf",
  "--portal-accent-soft": "rgba(255, 60, 175, 0.18)",
  "--portal-accent-text": "#5ce1e6",
  "--portal-hover": "rgba(92, 225, 230, 0.1)",
  "--portal-hover-strong": "rgba(255, 60, 175, 0.18)",
  "--portal-badge-bg": "#3d1848",
  // Aliases used by some components.
  "--msp-accent-hover": "#5ce1e6",
  "--msp-primary": "#ff3caf",
  "--msp-text-secondary": "#d4a8c4",
  "--msp-border-strong": "#6b2d78",
};

const XP_FONT = 'Tahoma, "Trebuchet MS", "Segoe UI", sans-serif';

const XP_LIGHT = {
  "--bg-primary": "#ece9d8",
  "--bg-secondary": "#ffffff",
  "--bg-tertiary": "#d6d2c2",
  "--bg-sidebar": "#245edc",
  "--text-primary": "#000000",
  "--text-secondary": "#222222",
  "--text-muted": "#4d4d4d",
  "--text-inverted": "#ffffff",
  "--border-primary": "#aca899",
  "--border-secondary": "#716f64",
  "--accent-primary": "#0054e3",
  "--accent-secondary": "#3c8d0d",
  "--shadow-color": "rgba(0, 0, 0, 0.25)",
  "--accent-primary-alpha": "rgba(0, 84, 227, 0.16)",
  "--accent-primary-faded": "rgba(0, 84, 227, 0.1)",
  "--accent-primary-rgb": "0, 84, 227",
  "--calendar-picker-filter": "none",
  "--msp-bg": "#ece9d8",
  "--msp-page-bg": "#ece9d8",
  "--msp-surface": "#ffffff",
  "--msp-surface-2": "#f6f4ec",
  "--msp-surface-3": "#d8e4f8",
  "--msp-surface-muted": "#ece9d8",
  "--msp-border": "#aca899",
  "--msp-border-light": "#ffffff",
  "--msp-text": "#000000",
  "--msp-muted": "#4d4d4d",
  "--msp-text-muted": "#4d4d4d",
  "--msp-muted-light": "#6d6d6d",
  "--msp-accent": "#0054e3",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#0054e3",
  "--msp-accent-dark": "#003cc8",
  "--msp-accent-soft": "rgba(0, 84, 227, 0.14)",
  "--msp-on-accent": "#ffffff",
  "--msp-success": "#3c8d0d",
  "--msp-success-soft": "rgba(60, 141, 13, 0.16)",
  "--msp-warn": "#e6a100",
  "--msp-warn-soft": "rgba(230, 161, 0, 0.18)",
  "--msp-danger": "#c00000",
  "--msp-danger-soft": "rgba(192, 0, 0, 0.12)",
  "--msp-radius": "3px",
  "--msp-radius-sm": "2px",
  "--msp-radius-md": "4px",
  "--msp-radius-btn": "3px",
  "--msp-shadow": "inset 1px 1px 0 #ffffff, inset -1px -1px 0 #716f64",
  "--msp-shadow-sm": "inset 1px 1px 0 #ffffff",
  "--msp-shadow-lg": "2px 2px 6px rgba(0, 0, 0, 0.28)",
  "--msp-shadow-panel": "none",
  "--msp-kpi-active-bg": "linear-gradient(180deg, #3c81f3 0%, #245edc 100%)",
  "--msp-font": XP_FONT,
  "--app-font": XP_FONT,
  "--msp-input-s-radius": "2px",
  "--msp-input-m-radius": "2px",
  "--msp-input-l-radius": "2px",
  "--msp-input-xl-radius": "2px",
  "--portal-bg": "#ece9d8",
  "--portal-sidebar-bg": "#245edc",
  "--portal-surface": "#ffffff",
  "--portal-surface-alt": "#f6f4ec",
  "--portal-border": "#aca899",
  "--portal-border-light": "#ffffff",
  "--portal-text": "#000000",
  "--portal-text-secondary": "#222222",
  "--portal-text-muted": "#4d4d4d",
  "--portal-accent": "#0054e3",
  "--portal-accent-soft": "rgba(0, 84, 227, 0.14)",
  "--portal-accent-text": "#003cc8",
  "--portal-hover": "rgba(0, 84, 227, 0.08)",
  "--portal-hover-strong": "rgba(0, 84, 227, 0.16)",
  "--portal-badge-bg": "#d8e4f8",
  // Aliases used by some components.
  "--msp-accent-hover": "#003cc8",
  "--msp-primary": "#0054e3",
  "--msp-text-secondary": "#4d4d4d",
  "--msp-border-strong": "#aca899",
};

const XP_DARK = {
  "--bg-primary": "#1a1a1a",
  "--bg-secondary": "#101010",
  "--bg-tertiary": "#3a3a3a",
  "--bg-sidebar": "#0a246a",
  "--text-primary": "#f2f2f2",
  "--text-secondary": "#d8d8d8",
  "--text-muted": "#b0b0b0",
  "--text-inverted": "#0a246a",
  "--border-primary": "#5a5a5a",
  "--border-secondary": "#2e2e2e",
  "--accent-primary": "#3c81f3",
  "--accent-secondary": "#6fbf3a",
  "--shadow-color": "rgba(0, 0, 0, 0.55)",
  "--accent-primary-alpha": "rgba(60, 129, 243, 0.2)",
  "--accent-primary-faded": "rgba(60, 129, 243, 0.12)",
  "--accent-primary-rgb": "60, 129, 243",
  "--calendar-picker-filter": "invert(1) brightness(0.85)",
  "--msp-bg": "#1a1a1a",
  "--msp-page-bg": "#1a1a1a",
  "--msp-surface": "#2a2a2a",
  "--msp-surface-2": "#222222",
  "--msp-surface-3": "#3a4a72",
  "--msp-surface-muted": "#161616",
  "--msp-border": "#5a5a5a",
  "--msp-border-light": "#3a3a3a",
  "--msp-text": "#f2f2f2",
  "--msp-muted": "#bbbbbb",
  "--msp-text-muted": "#bbbbbb",
  "--msp-muted-light": "#989898",
  "--msp-accent": "#5f98f5",
  // Accent used as a background (buttons, badges): text on it uses --msp-on-accent.
  "--msp-accent-fill": "#2a6ad8",
  "--msp-accent-dark": "#2456b8",
  "--msp-accent-soft": "rgba(60, 129, 243, 0.2)",
  "--msp-on-accent": "#ffffff",
  "--msp-success": "#6fbf3a",
  "--msp-success-soft": "rgba(111, 191, 58, 0.16)",
  "--msp-warn": "#ffc83c",
  "--msp-warn-soft": "rgba(255, 200, 60, 0.16)",
  "--msp-danger": "#ff5a5a",
  "--msp-danger-soft": "rgba(255, 90, 90, 0.16)",
  "--msp-radius": "3px",
  "--msp-radius-sm": "2px",
  "--msp-radius-md": "4px",
  "--msp-radius-btn": "3px",
  "--msp-shadow": "inset 1px 1px 0 #4a4a4a, inset -1px -1px 0 #111111",
  "--msp-shadow-sm": "none",
  "--msp-shadow-lg": "2px 2px 8px rgba(0, 0, 0, 0.55)",
  "--msp-shadow-panel": "none",
  "--msp-kpi-active-bg": "linear-gradient(180deg, #3c81f3 0%, #0a246a 100%)",
  "--msp-font": XP_FONT,
  "--app-font": XP_FONT,
  "--msp-input-s-radius": "2px",
  "--msp-input-m-radius": "2px",
  "--msp-input-l-radius": "2px",
  "--msp-input-xl-radius": "2px",
  "--portal-bg": "#1a1a1a",
  "--portal-sidebar-bg": "#0a246a",
  "--portal-surface": "#2a2a2a",
  "--portal-surface-alt": "#222222",
  "--portal-border": "#5a5a5a",
  "--portal-border-light": "#3a3a3a",
  "--portal-text": "#f2f2f2",
  "--portal-text-secondary": "#d8d8d8",
  "--portal-text-muted": "#b0b0b0",
  "--portal-accent": "#3c81f3",
  "--portal-accent-soft": "rgba(60, 129, 243, 0.2)",
  "--portal-accent-text": "#6aa6ff",
  "--portal-hover": "rgba(60, 129, 243, 0.12)",
  "--portal-hover-strong": "rgba(60, 129, 243, 0.2)",
  "--portal-badge-bg": "#3a4a72",
  // Aliases used by some components.
  "--msp-accent-hover": "#6aa6ff",
  "--msp-primary": "#5f98f5",
  "--msp-text-secondary": "#bbbbbb",
  "--msp-border-strong": "#5a5a5a",
};

/*
 * Thèmes « palette » : une seule apparence chacun (clair ou sombre), décrite une fois ici.
 * Les jetons et la barre latérale en sont générés (voir buildPaletteSkinCss) ; l'habillage
 * commun (fond, champs, barres de défilement, toasts…) est dans styles/paletteSkins.css.
 */
function hexToRgb(hex) {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((c) => c + c)
          .join("")
      : value;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function alpha(hex, a) {
  return `rgba(${hexToRgb(hex).join(", ")}, ${a})`;
}

const SYSTEM_FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';

const PALETTE_SKINS = {
  nord: {
    mode: "dark",
    font: SYSTEM_FONT,
    page: "#2e3440",
    surface: "#3b4252",
    surface2: "#343b49",
    surface3: "#434c5e",
    surfaceMuted: "#2b303b",
    border: "#4c566a",
    borderLight: "#434c5e",
    text: "#eceff4",
    textSecondary: "#d8dee9",
    muted: "#b3bccb",
    mutedLight: "#9ea7b8",
    accent: "#88c0d0",
    accentFill: "#88c0d0",
    accentHover: "#8fbcbb",
    accentStrong: "#a9d6e2",
    onAccent: "#2e3440",
    success: "#a3be8c",
    warn: "#ebcb8b",
    danger: "#ee939b",
    radius: "8px",
    radiusSm: "6px",
    radiusBtn: "6px",
    radiusInput: "6px",
    shadow: "0 1px 2px rgba(0, 0, 0, 0.25)",
    shadowSm: "none",
    shadowLg: "0 16px 40px rgba(0, 0, 0, 0.45)",
    shadowColor: "rgba(0, 0, 0, 0.4)",
    calendarFilter: "invert(0.9)",
    overlay: "rgba(20, 24, 31, 0.7)",
    selection: ["#5e81ac", "#eceff4"],
    input: ["#2b303b", "#4c566a"],
    scroll: ["#4c566a", "#5e81ac"],
    sb: {
      bg: "#272c36",
      border: "#3b4252",
      text: "#eceff4",
      muted: "#a7b1c2",
      mutedLight: "#7b8598",
      item: "#d8dee9",
      itemHover: "#eceff4",
      active: "#88c0d0",
      activeText: "#88c0d0",
      btnBg: "#3b4252",
      btnBorder: "#4c566a",
      separator: "#3b4252",
      mark: ["#88c0d0", "#2e3440"],
    },
  },
  solarized: {
    mode: "light",
    font: SYSTEM_FONT,
    page: "#eee8d5",
    surface: "#fdf6e3",
    surface2: "#f6efdc",
    surface3: "#e9e1c9",
    surfaceMuted: "#f3ecd8",
    border: "#d6cdb4",
    borderLight: "#e5dcc4",
    text: "#073642",
    textSecondary: "#2f4b53",
    muted: "#586e75",
    mutedLight: "#657b83",
    accent: "#1f6fae",
    accentFill: "#1f6fae",
    accentHover: "#195d93",
    accentStrong: "#145a8f",
    onAccent: "#ffffff",
    success: "#5b7300",
    warn: "#8a6500",
    danger: "#c42b28",
    radius: "6px",
    radiusSm: "4px",
    radiusBtn: "4px",
    radiusInput: "4px",
    shadow: "0 1px 2px rgba(7, 54, 66, 0.08)",
    shadowSm: "none",
    shadowLg: "0 14px 32px rgba(7, 54, 66, 0.18)",
    shadowColor: "rgba(7, 54, 66, 0.14)",
    calendarFilter: "none",
    overlay: "rgba(0, 43, 54, 0.45)",
    selection: ["#b9d7ee", "#073642"],
    input: ["#fffbf0", "#d6cdb4"],
    scroll: ["#c9bf9f", "#93a1a1"],
    sb: {
      bg: "#073642",
      border: "#002b36",
      text: "#eee8d5",
      muted: "#93a1a1",
      mutedLight: "#6f8587",
      item: "#c9d1cf",
      itemHover: "#fdf6e3",
      active: "#2aa198",
      activeText: "#6fd6cc",
      btnBg: "#0b4250",
      btnBorder: "#1b5563",
      separator: "rgba(147, 161, 161, 0.22)",
      mark: ["#b58900", "#002b36"],
    },
  },
  matrix: {
    mode: "dark",
    font: SYSTEM_FONT,
    headingFont: '"Cascadia Mono", Consolas, "Lucida Console", monospace',
    page: "#050805",
    surface: "#0b120c",
    surface2: "#081009",
    surface3: "#122016",
    surfaceMuted: "#070b07",
    border: "#1d3b24",
    borderLight: "#142a19",
    text: "#cfeccf",
    textSecondary: "#a8d8ab",
    muted: "#86ba8d",
    mutedLight: "#5d8c66",
    accent: "#46e27a",
    accentFill: "#2fbf5f",
    accentHover: "#6cf59a",
    accentStrong: "#8dffb0",
    onAccent: "#021006",
    success: "#46e27a",
    warn: "#d8e05a",
    danger: "#ff6b6b",
    radius: "2px",
    radiusSm: "0px",
    radiusBtn: "2px",
    radiusInput: "2px",
    shadow: "none",
    shadowSm: "none",
    shadowLg: "0 0 32px rgba(70, 226, 122, 0.12)",
    shadowColor: "rgba(0, 0, 0, 0.6)",
    calendarFilter: "invert(0.85)",
    overlay: "rgba(0, 0, 0, 0.78)",
    selection: ["#46e27a", "#021006"],
    input: ["#040704", "#1d3b24"],
    scroll: ["#1d3b24", "#46e27a"],
    sb: {
      bg: "#030503",
      border: "#12301a",
      text: "#cfeccf",
      muted: "#7fb487",
      mutedLight: "#4f7a57",
      item: "#a8d8ab",
      itemHover: "#dfffe3",
      active: "#46e27a",
      activeText: "#6cf59a",
      btnBg: "#0b120c",
      btnBorder: "#1d3b24",
      separator: "#12301a",
      mark: ["#46e27a", "#021006"],
    },
  },
  arrakis: {
    mode: "light",
    font: SYSTEM_FONT,
    headingFont: '"Palatino Linotype", "Book Antiqua", Georgia, serif',
    page: "#e8dcc4",
    surface: "#f7f0e1",
    surface2: "#f1e7d3",
    surface3: "#e4d5b8",
    surfaceMuted: "#efe5d1",
    border: "#cdb68f",
    borderLight: "#ddcaa6",
    text: "#2a1c0c",
    textSecondary: "#4a3520",
    muted: "#6e5533",
    mutedLight: "#76603f",
    accent: "#9c4416",
    accentFill: "#a9481a",
    accentHover: "#8a3a10",
    accentStrong: "#7a330e",
    onAccent: "#fff8ec",
    success: "#557a1f",
    warn: "#8a560b",
    danger: "#b0281f",
    radius: "10px",
    radiusSm: "6px",
    radiusBtn: "8px",
    radiusInput: "8px",
    shadow: "0 1px 2px rgba(58, 42, 24, 0.1)",
    shadowSm: "none",
    shadowLg: "0 16px 36px rgba(58, 42, 24, 0.22)",
    shadowColor: "rgba(58, 42, 24, 0.16)",
    calendarFilter: "none",
    overlay: "rgba(42, 28, 12, 0.45)",
    selection: ["#e6b07a", "#2a1c0c"],
    input: ["#fffaf0", "#cdb68f"],
    scroll: ["#cdb68f", "#b4501a"],
    sb: {
      bg: "#3a2a18",
      border: "#2a1d0f",
      text: "#f1e4c8",
      muted: "#c9b48e",
      mutedLight: "#9c8762",
      item: "#e6d6b6",
      itemHover: "#fff4dd",
      active: "#e27a34",
      activeText: "#f0a060",
      btnBg: "#4a3720",
      btnBorder: "#5c4428",
      separator: "rgba(241, 228, 200, 0.14)",
      mark: ["#e27a34", "#2a1c0c"],
    },
  },
  br2049: {
    mode: "dark",
    font: '"Bahnschrift", "DIN Alternate", "Segoe UI", system-ui, sans-serif',
    page: "#160f0a",
    surface: "#21160e",
    surface2: "#1b120b",
    surface3: "#2e2015",
    surfaceMuted: "#130d08",
    border: "#4a3322",
    borderLight: "#33241a",
    text: "#f4e3cf",
    textSecondary: "#e0c7aa",
    muted: "#c3a283",
    mutedLight: "#957657",
    accent: "#ff9f45",
    accentFill: "#f28c28",
    accentHover: "#ffb46b",
    accentStrong: "#ffc58a",
    onAccent: "#1a0e05",
    success: "#9ccf6a",
    warn: "#ffd166",
    danger: "#ff6f61",
    radius: "4px",
    radiusSm: "2px",
    radiusBtn: "3px",
    radiusInput: "3px",
    shadow: "0 1px 2px rgba(0, 0, 0, 0.35)",
    shadowSm: "none",
    shadowLg: "0 18px 44px rgba(0, 0, 0, 0.5)",
    shadowColor: "rgba(0, 0, 0, 0.5)",
    calendarFilter: "invert(0.85) sepia(0.4)",
    overlay: "rgba(10, 6, 3, 0.74)",
    selection: ["#ff9f45", "#1a0e05"],
    input: ["#130d08", "#4a3322"],
    scroll: ["#4a3322", "#ff9f45"],
    sb: {
      bg: "#100a06",
      border: "#2e2015",
      text: "#f4e3cf",
      muted: "#b08e6e",
      mutedLight: "#7f654c",
      item: "#e0c7aa",
      itemHover: "#fff1e0",
      active: "#ff9f45",
      activeText: "#ffb46b",
      btnBg: "#21160e",
      btnBorder: "#4a3322",
      separator: "#2e2015",
      mark: ["#ff9f45", "#1a0e05"],
    },
  },
};

function buildPaletteTokens(d) {
  const softAlpha = 0.14;
  return {
    "--bg-primary": d.page,
    "--bg-secondary": d.surface2,
    "--bg-tertiary": d.surface3,
    "--bg-sidebar": d.sb.bg,
    "--text-primary": d.text,
    "--text-secondary": d.textSecondary,
    "--text-muted": d.muted,
    "--text-inverted": d.onAccent,
    "--border-primary": d.border,
    "--border-secondary": d.borderLight,
    "--accent-primary": d.accent,
    "--accent-secondary": d.accentHover,
    "--shadow-color": d.shadowColor,
    "--accent-primary-alpha": alpha(d.accent, 0.2),
    "--accent-primary-faded": alpha(d.accent, 0.12),
    "--accent-primary-rgb": hexToRgb(d.accent).join(", "),
    "--calendar-picker-filter": d.calendarFilter,
    "--msp-bg": d.page,
    "--msp-page-bg": d.page,
    "--msp-surface": d.surface,
    "--msp-surface-2": d.surface2,
    "--msp-surface-3": d.surface3,
    "--msp-surface-muted": d.surfaceMuted,
    "--msp-border": d.border,
    "--msp-border-light": d.borderLight,
    "--msp-text": d.text,
    "--msp-muted": d.muted,
    "--msp-text-muted": d.muted,
    "--msp-muted-light": d.mutedLight,
    "--msp-accent": d.accent,
    "--msp-accent-fill": d.accentFill,
    "--msp-accent-dark": d.accentHover,
    "--msp-accent-soft": alpha(d.accent, softAlpha),
    "--msp-accent-strong": d.accentStrong,
    "--msp-on-accent": d.onAccent,
    "--msp-success": d.success,
    "--msp-success-soft": alpha(d.success, 0.16),
    "--msp-warn": d.warn,
    "--msp-warn-soft": alpha(d.warn, 0.18),
    "--msp-danger": d.danger,
    "--msp-danger-soft": alpha(d.danger, 0.16),
    "--msp-radius": d.radius,
    "--msp-radius-sm": d.radiusSm,
    "--msp-radius-md": d.radius,
    "--msp-radius-btn": d.radiusBtn,
    "--msp-shadow": d.shadow,
    "--msp-shadow-sm": d.shadowSm,
    "--msp-shadow-lg": d.shadowLg,
    "--msp-shadow-panel": "none",
    "--msp-kpi-active-bg": `linear-gradient(180deg, ${d.surface3} 0%, ${d.surface} 100%)`,
    "--msp-font": d.font,
    "--app-font": d.font,
    "--msp-input-s-radius": d.radiusInput,
    "--msp-input-m-radius": d.radiusInput,
    "--msp-input-l-radius": d.radiusInput,
    "--msp-input-xl-radius": d.radiusInput,
    "--portal-bg": d.page,
    "--portal-sidebar-bg": d.sb.bg,
    "--portal-surface": d.surface,
    "--portal-surface-alt": d.surface2,
    "--portal-border": d.border,
    "--portal-border-light": d.borderLight,
    "--portal-text": d.text,
    "--portal-text-secondary": d.textSecondary,
    "--portal-text-muted": d.muted,
    "--portal-accent": d.accent,
    "--portal-accent-soft": alpha(d.accent, softAlpha),
    "--portal-accent-text": d.accentStrong,
    "--portal-hover": alpha(d.accent, 0.08),
    "--portal-hover-strong": alpha(d.accent, 0.16),
    "--portal-badge-bg": d.surface3,
    "--portal-theme-option-bg": d.surface2,
    "--portal-theme-option-border": d.border,
    "--portal-theme-option-text": d.muted,
    "--portal-theme-option-active-bg": alpha(d.accent, softAlpha),
    "--portal-theme-option-active-border": d.accent,
    "--portal-theme-option-active-text": d.text,
    "--msp-accent-hover": d.accentHover,
    "--msp-primary": d.accent,
    "--msp-text-secondary": d.muted,
    "--msp-border-strong": d.border,
    // Habillage commun, lu par styles/paletteSkins.css.
    "--skin-heading-font": d.headingFont || d.font,
    "--skin-overlay": d.overlay,
    "--skin-selection-bg": d.selection[0],
    "--skin-selection-text": d.selection[1],
    "--skin-input-bg": d.input[0],
    "--skin-input-border": d.input[1],
    "--skin-scroll-thumb": d.scroll[0],
    "--skin-scroll-thumb-hover": d.scroll[1],
  };
}

const PALETTE_TOKENS = Object.fromEntries(
  Object.entries(PALETTE_SKINS).map(([id, def]) => [id, buildPaletteTokens(def)]),
);

// La barre d'app mobile (tablette, téléphone) prend les couleurs de la barre latérale.
const SIDEBAR_ROOTS =
  ':is([data-sidebar-guide="sidebar-root"], [data-portal-guide="sidebar-root"], [data-compact-topbar])';

/*
 * Les pages redéfinissent --msp-* localement : comme Olive, Miami et XP, les jetons sont
 * réappliqués en !important sur chaque élément. La barre latérale reçoit ses --sb-*.
 */
function buildPaletteSkinCss(id) {
  const def = PALETTE_SKINS[id];
  const tokens = PALETTE_TOKENS[id];
  const sb = def.sb;
  const tokenLines = Object.entries(tokens)
    .map(([key, value]) => `  ${key}: ${value} !important;`)
    .join("\n");
  const sidebar = {
    "--sb-bg": sb.bg,
    "--sb-border": sb.border,
    "--sb-text": sb.text,
    "--sb-muted": sb.muted,
    "--sb-muted-light": sb.mutedLight,
    "--sb-item": sb.item,
    "--sb-item-hover": sb.itemHover,
    "--sb-hover-bg": alpha(sb.active, 0.1),
    "--sb-active-bg": alpha(sb.active, 0.18),
    "--sb-active-text": sb.activeText,
    "--sb-separator": sb.separator,
    "--sb-btn-bg": sb.btnBg,
    "--sb-btn-border": sb.btnBorder,
    "--sb-glow-1": "transparent",
    "--sb-glow-2": "transparent",
    "--sb-shadow": "none",
    "--sb-upgrade-bg": alpha(sb.active, 0.14),
    "--sb-upgrade-border": alpha(sb.active, 0.45),
    "--sb-upgrade-color": sb.activeText,
    "--sb-upgrade-hover-bg": alpha(sb.active, 0.22),
    "--sb-upgrade-hover-border": sb.active,
    "--sb-active-btn-bg": alpha(sb.active, 0.18),
    "--sb-active-btn-border": sb.active,
    "--sb-active-btn-color": sb.activeText,
    "--sb-active-btn-shadow": "none",
    "--sb-icon-accent": sb.mark[0],
    "--sb-mark-bg": sb.mark[0],
    "--sb-mark-color": sb.mark[1],
    "--sb-badge-ring": sb.bg,
  };
  const sidebarLines = Object.entries(sidebar)
    .map(([key, value]) => `  ${key}: ${value} !important;`)
    .join("\n");
  return [
    `html[data-skin="${id}"],\nhtml[data-skin="${id}"] * {\n${tokenLines}\n}`,
    `html[data-skin="${id}"] ${SIDEBAR_ROOTS} {\n${sidebarLines}\n  background: ${sb.bg} !important;\n  border-color: ${sb.border} !important;\n  color: ${sb.text};\n  box-shadow: none !important;\n}`,
  ].join("\n\n");
}

const PALETTE_STYLE_ID = "veritas-palette-skin";

function applyPaletteSkinStyle(skin) {
  if (typeof document === "undefined") return;
  let style = document.getElementById(PALETTE_STYLE_ID);
  if (!PALETTE_SKINS[skin]) {
    if (style) {
      style.textContent = "";
      delete style.dataset.skin;
    }
    return;
  }
  if (!style) {
    style = document.createElement("style");
    style.id = PALETTE_STYLE_ID;
    document.head.appendChild(style);
  }
  if (style.dataset.skin !== skin) {
    style.textContent = buildPaletteSkinCss(skin);
    style.dataset.skin = skin;
  }
}

/** Aperçu (barre, page, carte, trait, accent) affiché dans le sélecteur de thème. */
export function getPaletteSkinPreview(skin) {
  const def = PALETTE_SKINS[skin];
  if (!def) return null;
  return {
    page: def.page,
    side: def.sb.bg,
    card: def.surface,
    line: def.border,
    accent: def.accent,
  };
}

const THEME_VARIABLES = {
  classic: {
    light: CLASSIC_LIGHT,
    dark: CLASSIC_DARK,
  },
  olive: {
    light: OLIVE_LIGHT,
    dark: OLIVE_DARK,
  },
  miami: {
    light: MIAMI_LIGHT,
    dark: MIAMI_DARK,
  },
  xp: {
    light: XP_LIGHT,
    dark: XP_DARK,
  },
  ...Object.fromEntries(
    Object.entries(PALETTE_TOKENS).map(([id, tokens]) => [id, { light: tokens, dark: tokens }]),
  ),
};

const MANAGED_KEYS = [
  ...new Set(
    Object.values(THEME_VARIABLES).flatMap((skin) =>
      Object.values(skin).flatMap((mode) => Object.keys(mode)),
    ),
  ),
];

export const SKINS = ["classic", "olive", "miami", "xp", ...Object.keys(PALETTE_SKINS)];
const LEGACY_SKINS = ["steam", "military"];

/** Vrai pour les identifiants de skin connus, anciens noms d'Olive compris. */
export function isKnownSkin(skin) {
  return SKINS.includes(skin) || LEGACY_SKINS.includes(skin);
}

export function normalizeSkin(skin) {
  if (LEGACY_SKINS.includes(skin)) return "olive";
  return SKINS.includes(skin) ? skin : "classic";
}

/** Mode imposé par un thème à apparence unique (Nord, Matrix…), sinon null. */
export function getFixedSkinMode(skin) {
  return PALETTE_SKINS[skin]?.mode || null;
}

function resolveThemePalette(theme, skin = "classic") {
  const resolvedSkin = normalizeSkin(skin);
  const mode = getFixedSkinMode(resolvedSkin) || (theme === "dark" ? "dark" : "light");
  return {
    mode,
    skin: resolvedSkin,
    palette: THEME_VARIABLES[resolvedSkin][mode],
  };
}

export function applyThemeToRoot(theme, skin) {
  const root = document.documentElement;
  let requestedSkin = skin;
  if (!isKnownSkin(requestedSkin)) {
    try {
      requestedSkin = localStorage.getItem("theme_skin");
    } catch {
      requestedSkin = "classic";
    }
  }
  const { mode, skin: resolvedSkin, palette } = resolveThemePalette(theme, requestedSkin);
  root.classList.remove("light", "dark");
  // Olive is dark in both of its variants: give it the "dark" class so that dark-theme
  // rules and light-dark() colours apply; data-mode tells its two variants apart.
  root.classList.add(resolvedSkin === "olive" ? "dark" : mode);
  root.dataset.mode = mode;
  root.dataset.skin = resolvedSkin;
  // Tout thème autre que Classique : les règles communes de couverture visent [data-skinned].
  if (resolvedSkin === "classic") delete root.dataset.skinned;
  else root.dataset.skinned = "";
  if (PALETTE_SKINS[resolvedSkin]) root.dataset.paletteSkin = "";
  else delete root.dataset.paletteSkin;
  applyPaletteSkinStyle(resolvedSkin);
  root.style.colorScheme = resolvedSkin === "olive" ? "dark" : mode;
  MANAGED_KEYS.forEach((property) => {
    const value = palette[property];
    if (value == null) root.style.removeProperty(property);
    else root.style.setProperty(property, value);
  });
  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    const content =
      palette["--msp-page-bg"] ||
      palette["--bg-primary"] ||
      (mode === "dark" ? "#02050a" : "#e8f1fa");
    metaThemeColor.setAttribute("content", content);
  }
}

import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import * as serviceWorkerRegistration from "./serviceWorkerRegistration";
import AppErrorBoundary from "./components/Misc/ErrorBoundary/AppErrorBoundary";
import { installGlobalErrorReporting } from "./utils/errorReporting";
import { installDateInputYearLimit } from "./utils/dateInputValue";
import { installLiquidGlassLens } from "./styles/liquidGlassLens";
import { installLiquidGlassLayers } from "./styles/liquidGlassLayers";

installGlobalErrorReporting();
// Date fields: the year stops at 4 digits and the cursor moves on to the next part.
installDateInputYearLimit();
// Liquid Glass theme: lens effect on dialogs, menus and toasts (Chromium only).
installLiquidGlassLens();
// Liquid Glass theme: frosted glass under sticky headers, tabs and columns; no extra veil
// on panels that fill a record's content area.
installLiquidGlassLayers();

// Pages load on demand. After a deployment or a rebuild, a tab still running the previous
// build may request a page file that no longer exists: the page being opened would stay
// blank. Reload once onto the current build (the previous page is already left, nothing
// is being typed in it); if that was already tried, offer the new version instead.
window.addEventListener("vite:preloadError", (event) => {
  let recentlyRecovered = false;
  try {
    recentlyRecovered =
      Date.now() - Number(sessionStorage.getItem("veritas_boot_recovery") || 0) < 60000;
  } catch {
    recentlyRecovered = true;
  }
  if (!recentlyRecovered && typeof window.__veritasRecoverStaleBuild === "function") {
    event.preventDefault();
    window.__veritasRecoverStaleBuild();
    return;
  }
  offerNewVersion(null);
});

// Icons are bundled in their own file (≈200 kB compressed), loaded alongside the app and
// registered before the first render: otherwise each icon would be fetched from the
// Iconify API. If that file fails to load, the app still renders (icons then use the API).
const iconsReady = import("./utils/icons")
  .then(({ registerBundledIcons }) => registerBundledIcons())
  .catch((err) => console.warn("[icons] Bundled icons unavailable:", err?.message || err));

const root = ReactDOM.createRoot(document.getElementById("root"));
iconsReady.finally(() => {
  root.render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>,
  );
});

const APP_VERSION = import.meta.env.VITE_APP_VERSION;

/** Version actually deployed on the server (version.json, emitted at build time). */
async function fetchDeployedVersion() {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const { version } = await response.json();
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

// The toast only reloads on the user's click: a draft being typed is never lost.
function showUpdateToast(registration) {
  const english = (document.documentElement.lang || "").startsWith("en");
  import("react-toastify").then(({ toast }) => {
    toast.info(
      english
        ? "A new version of Veritas is available. Click here to load it."
        : "Une nouvelle version de Veritas est disponible. Cliquez ici pour la charger.",
      {
        toastId: "app-update",
        autoClose: false,
        closeOnClick: true,
        onClick: () => {
          const waiting = registration?.waiting;
          if (!waiting) {
            window.location.reload();
            return;
          }
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            () => window.location.reload(),
            { once: true },
          );
          waiting.postMessage({ type: "SKIP_WAITING" });
        },
      },
    );
  });
}

// The service worker file changes with every build, even without a release (rebuild,
// redeploy): its update alone does not mean a new version. The toast only shows when
// the deployed version differs from the one running in this tab.
async function offerNewVersion(registration) {
  const deployed = await fetchDeployedVersion();
  if (!deployed || deployed === APP_VERSION) return;
  showUpdateToast(registration);
}

if (import.meta.env.MODE === "production") {
  serviceWorkerRegistration.register({ onUpdate: offerNewVersion });
} else {
  serviceWorkerRegistration.unregister();
}

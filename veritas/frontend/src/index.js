import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";
import * as serviceWorkerRegistration from "./serviceWorkerRegistration";
import AppErrorBoundary from "./components/Misc/ErrorBoundary/AppErrorBoundary";
import { installGlobalErrorReporting } from "./utils/errorReporting";

installGlobalErrorReporting();

// Pages load on demand. After a deployment, a tab still running the previous version
// may request a chunk that no longer exists: reload once to pick up the new version.
const CHUNK_RELOAD_KEY = "veritas:chunk-reload-at";
window.addEventListener("vite:preloadError", (event) => {
  let lastReload = 0;
  try {
    lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY)) || 0;
    if (Date.now() - lastReload < 10_000) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // Storage unavailable: still reload once rather than leave a broken page.
  }
  event.preventDefault();
  window.location.reload();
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

// A new version installed by the service worker waits for the user: a toast offers to
// load it (no automatic reload, so a draft being typed is never lost).
function offerNewVersion(registration) {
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
          const waiting = registration.waiting;
          if (!waiting) {
            window.location.reload();
            return;
          }
          navigator.serviceWorker.addEventListener(
            "controllerchange",
            () => window.location.reload(),
            {
              once: true,
            },
          );
          waiting.postMessage({ type: "SKIP_WAITING" });
        },
      },
    );
  });
}

if (import.meta.env.MODE === "production") {
  serviceWorkerRegistration.register({ onUpdate: offerNewVersion });
} else {
  serviceWorkerRegistration.unregister();
}

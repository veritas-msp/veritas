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

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);

if (import.meta.env.MODE === "production") {
  serviceWorkerRegistration.register();
} else {
  serviceWorkerRegistration.unregister();
}

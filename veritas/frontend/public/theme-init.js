// If a script of the app cannot be loaded (it belongs to a previous build), the page stays
// blank. Do what a hard refresh does — drop the service worker and its copies, reload —
// once: a second failure within a minute is left alone, so it can never loop.
(function () {
  function recover() {
    try {
      var last = Number(sessionStorage.getItem("veritas_boot_recovery") || 0);
      if (Date.now() - last < 60000) return;
      sessionStorage.setItem("veritas_boot_recovery", String(Date.now()));
    } catch (e) {
      return;
    }
    var jobs = [];
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      jobs.push(
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          return Promise.all(
            regs.map(function (reg) {
              return reg.unregister();
            }),
          );
        }),
      );
    }
    if (window.caches && caches.keys) {
      jobs.push(
        caches.keys().then(function (keys) {
          return Promise.all(
            keys.map(function (key) {
              return caches.delete(key);
            }),
          );
        }),
      );
    }
    Promise.all(jobs)
      .catch(function () {})
      .then(function () {
        window.location.reload();
      });
  }
  window.__veritasRecoverStaleBuild = recover;
  document.addEventListener(
    "error",
    function (event) {
      var target = event.target;
      if (!target || target.tagName !== "SCRIPT") return;
      var src = String(target.src || "");
      if (src.indexOf(window.location.origin + "/static/") === 0) recover();
    },
    true,
  );
})();

// Applies the saved light/dark mode and skin before the app renders (no flash).
(function () {
  try {
    var mode = localStorage.getItem("theme");
    var skin = localStorage.getItem("theme_skin");
    if (skin === "steam" || skin === "military") {
      skin = "olive";
      localStorage.setItem("theme_skin", skin);
    }
    var root = document.documentElement;
    var resolvedMode = mode === "dark" ? "dark" : "light";
    root.classList.remove("light", "dark");
    // Olive is dark in both variants (see src/styles/themeVariables.js).
    root.classList.add(skin === "olive" ? "dark" : resolvedMode);
    root.setAttribute("data-mode", resolvedMode);
    // Keep in sync with SKINS and PALETTE_SKINS in src/styles/themeVariables.js.
    var paletteSkins = ["aurora", "paper", "terminal", "lavender"];
    var isPalette = paletteSkins.indexOf(skin) !== -1;
    if (skin === "olive" || skin === "miami" || skin === "xp" || isPalette) {
      root.setAttribute("data-skin", skin);
    }
    if (isPalette) root.setAttribute("data-palette", "");
  } catch (e) {}
})();

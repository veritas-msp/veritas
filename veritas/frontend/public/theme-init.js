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
    if (skin === "olive" || skin === "miami" || skin === "xp") root.setAttribute("data-skin", skin);
  } catch (e) {}
})();

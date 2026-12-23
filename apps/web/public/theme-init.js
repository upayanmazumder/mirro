// Runs before the first paint, so a saved theme shows without a flash of the other one.
// src/lib/theme.ts writes the same keys.
(function () {
  var root = document.documentElement;
  try {
    var theme = localStorage.getItem("mirro.theme");
    root.dataset.theme =
      theme === "light" || theme === "dark" ? theme : "system";
    var contrast = localStorage.getItem("mirro.contrast");
    // Contrast follows the device until the person picks a level.
    root.dataset.contrast =
      contrast === "more" || contrast === "normal"
        ? contrast
        : matchMedia("(prefers-contrast: more)").matches
          ? "more"
          : "normal";
  } catch {
    root.dataset.theme = "system";
    root.dataset.contrast = "normal";
  }
})();

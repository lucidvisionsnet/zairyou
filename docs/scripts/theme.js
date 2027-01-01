/*
 * Manages light/dark theme toggling and persistence via localStorage.
 *
 * Unlike page-specific scripts that import shared modules, this file is loaded
 * directly on every HTML page as a standalone self-initializing module because
 * the header theme toggle appears on all pages--including static pages like
 * about.html that have no page-specific script.
 *
 * Theme preference is stored in localStorage rather than IndexedDB
 * (ApplicationSettings) for two reasons:
 * 1. localStorage is synchronous, allowing the inline <head> script on each
 *    page to set `data-theme` before first paint (preventing a flash of the
 *    wrong theme).
 * 2. Theme selection is intentionally device-specific so a manual choice on
 *    one device does not overwrite another device's preference via sync.
 */
const STORAGE_KEY = "theme";
/**
 * Returns the currently active theme, preferring an explicit `data-theme`
 * attribute on `<html>` and falling back to the system color scheme.
 *
 * @return {Theme} The active theme ("light" or "dark").
 */
export function getEffectiveTheme() {
    const attr = document.documentElement.getAttribute("data-theme");
    if (attr === "light" || attr === "dark") {
        return attr;
    }
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
/**
 * Updates the tooltip and ARIA label on the theme toggle link to reflect the
 * opposite of the currently active theme.
 *
 * @param {HTMLElement} toggleEl - The theme toggle anchor element.
 */
function updateToggleLabel(toggleEl) {
    const label = getEffectiveTheme() === "dark" ? "Switch to light mode" : "Switch to dark mode";
    toggleEl.setAttribute("title", label);
    toggleEl.setAttribute("aria-label", label);
}
/**
 * Applies `theme` to the document root and persists it to `localStorage`.
 *
 * @param {Theme} theme - The theme to activate ("light" or "dark").
 */
export function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    try {
        localStorage.setItem(STORAGE_KEY, theme);
    }
    catch (err) {
        console.error(`theme: failed to persist theme preference: ${err}`);
    }
    const toggleEl = document.getElementById("theme-toggle");
    if (toggleEl) {
        updateToggleLabel(toggleEl);
    }
}
/** Toggles between light and dark mode and persists the new choice. */
export function toggleTheme() {
    const next = getEffectiveTheme() === "dark" ? "light" : "dark";
    applyTheme(next);
}
/** Initializes the header theme toggle button and system theme listener. */
function init() {
    const toggleEl = document.getElementById("theme-toggle");
    if (!toggleEl) {
        return;
    }
    updateToggleLabel(toggleEl);
    toggleEl.addEventListener("click", (event) => {
        event.preventDefault();
        toggleTheme();
    });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        if (!document.documentElement.hasAttribute("data-theme")) {
            updateToggleLabel(toggleEl);
        }
    });
}
init();
//# sourceMappingURL=theme.js.map
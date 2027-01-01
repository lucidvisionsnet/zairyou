/*
 * Displays a one-time onboarding notice in the status bar directing first-time
 * users (those with no entries in `userKanji`) to `about.html`. Dismissal is
 * persisted in `localStorage` so dismissing the banner once suppresses it
 * across pages.
 */
import * as Database from "./database.js";
import * as StatusBar from "./statusBar.js";
const DISMISSED_STORAGE_KEY = "dismissedOnboardingNotice";
/**
 * Returns whether the user has previously dismissed the onboarding notice.
 *
 * @return {boolean} `true` if the dismissal flag is set in `localStorage`.
 */
function hasDismissedNotice() {
    try {
        return localStorage.getItem(DISMISSED_STORAGE_KEY) === "true";
    }
    catch {
        return false;
    }
}
/** Persists the dismissal flag in `localStorage`. */
function recordNoticeDismissed() {
    try {
        localStorage.setItem(DISMISSED_STORAGE_KEY, "true");
    }
    catch {
        // Ignore storage errors (e.g., private browsing restrictions).
    }
}
/**
 * Checks whether the visitor is a first-time user who has not dismissed the
 * onboarding notice, and displays the About page pointer in the status bar.
 */
async function init() {
    if (window.location.pathname.endsWith("/about.html") || hasDismissedNotice()) {
        return;
    }
    try {
        const db = await Database.init();
        const userKanjiCount = await Database.getUserKanjiCount(db);
        if (userKanjiCount > 0) {
            return;
        }
        const aboutLinkElement = document.createElement("a");
        aboutLinkElement.href = "about.html";
        aboutLinkElement.textContent = "About";
        StatusBar.show(["Welcome! To learn how to use Zairyou, see the ", aboutLinkElement, " page."], "info", undefined, recordNoticeDismissed);
    }
    catch (err) {
        StatusBar.show_error(`User onboarding failed. Please report this issue. Details: ${err}`);
    }
}
init();
//# sourceMappingURL=onboarding.js.map
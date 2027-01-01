/*
 * Registers the Service Worker and notifies the user when a new version of
 * Zairyou has finished caching in the background.
 *
 * This file is loaded directly on every HTML page as a standalone
 * self-initializing module so offline caching and update checks work
 * consistently across all pages--including static pages like about.html that
 * have no page-specific script.
 */
import * as StatusBar from "./statusBar.js";
let isReloadingForUpdate = false;
/**
 * Prompts the user via `StatusBar` to reload and activate `waitingWorker`.
 *
 * @param {ServiceWorker} waitingWorker - The newly installed Service Worker
 * waiting to take control.
 */
function promptForUpdate(waitingWorker) {
    StatusBar.show("A new version of Zairyou is available.", "info", {
        label: "Reload to update",
        onClick: () => {
            waitingWorker.postMessage({ type: "SKIP_WAITING" });
        },
    });
}
/**
 * Attaches update listeners to `registration` so any newly installed Service
 * Worker prompts the user once it enters the `waiting` state.
 *
 * @param {ServiceWorkerRegistration} registration - The active Service Worker
 * registration.
 */
function watchForUpdates(registration) {
    if (registration.waiting && navigator.serviceWorker.controller) {
        promptForUpdate(registration.waiting);
    }
    registration.addEventListener("updatefound", () => {
        const installingWorker = registration.installing;
        if (!installingWorker) {
            return;
        }
        installingWorker.addEventListener("statechange", () => {
            if (installingWorker.state === "installed" && navigator.serviceWorker.controller) {
                promptForUpdate(installingWorker);
            }
        });
    });
}
/** Initializes Service Worker registration and update detection. */
async function init() {
    if (!("serviceWorker" in navigator)) {
        return;
    }
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (isReloadingForUpdate) {
            return;
        }
        isReloadingForUpdate = true;
        window.location.reload();
    });
    try {
        const registration = await navigator.serviceWorker.register("./serviceWorker.js");
        watchForUpdates(registration);
    }
    catch (err) {
        StatusBar.show_error(`Failed to register service worker. The app is still usable but may not work offline or gracefully handle version upgrades. Details: ${err}`);
    }
}
init();
//# sourceMappingURL=appUpdate.js.map
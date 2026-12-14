/** This script manages content on settings.html. */
import * as Database from "./database.js";
import * as Constants from "./constants.js";
import * as StatusBar from "./statusBar.js";
import * as Types from "./types.js";
const AUTOSAVE_DEBOUNCE_MS = 750;
const FEEDBACK_DURATION_MS = 2000;
const MIN_BATCH_SIZE = 1;
const MAX_BATCH_SIZE = 2136;
let db = null;
// Per-input timeout IDs used to auto-clear inline "Saved." feedback after
// `FEEDBACK_DURATION_MS` (reset when the same input is saved again).
const feedbackTimers = new WeakMap();
// Per-input timeout IDs for debouncing free-text/numeric autosave on `input`
// events (cancelled and flushed immediately on `change` or `Enter`).
const debounceTimers = new WeakMap();
// Last normalized string value loaded from or persisted to IndexedDB for each
// setting control, used to skip redundant saves when the value has not changed.
const lastSavedValues = new WeakMap();
const staticPageElements = {
    learningPreferencesForm: document.getElementById("learning-preferences-form"),
    githubSyncForm: document.getElementById("github-sync-form"),
    batchSizeElement: document.getElementById("default-batch-size"),
    batchSizeStatusElement: document.getElementById("default-batch-size-status"),
    incorrectBehaviorElement: document.getElementById("incorrect-behavior"),
    incorrectBehaviorStatusElement: document.getElementById("incorrect-behavior-status"),
    usernameElement: document.getElementById("remote-username"),
    usernameStatusElement: document.getElementById("remote-username-status"),
    repoElement: document.getElementById("remote-repo"),
    repoStatusElement: document.getElementById("remote-repo-status"),
    pushElement: document.getElementById("btn-push"),
    pullElement: document.getElementById("btn-pull"),
    importElement: document.getElementById("btn-import"),
    exportElement: document.getElementById("btn-export"),
    deleteElement: document.getElementById("btn-delete"),
    deleteConfirmDialogElement: document.getElementById("delete-confirm-dialog"),
    deleteDialogCloseElement: document.getElementById("delete-dialog-close"),
    deleteCancelButtonElement: document.getElementById("delete-cancel-button"),
    deleteConfirmButtonElement: document.getElementById("delete-confirm-button"),
    tokenElement: document.getElementById("remote-token"),
    forceImportElement: document.getElementById("force-import-local"),
};
async function init() {
    for (const [k, v] of Object.entries(staticPageElements)) {
        if (!v) {
            StatusBar.show_error(`Initialization failed: required page element ${k} was not found.`);
            return;
        }
    }
    db = await Database.init();
    await loadSavedSettings();
    attachEventListeners();
}
async function loadSavedSettings() {
    if (!db) {
        StatusBar.show_error("Cannot load saved settings: database is not initialized.");
        return;
    }
    const settings = await Database.getApplicationSettings(db);
    staticPageElements.batchSizeElement.value = `${settings.defaultBatchSize || Constants.defaultBatchSize}`;
    staticPageElements.incorrectBehaviorElement.value = settings.incorrectBehavior || Constants.defaultIncorrectBehavior;
    if (settings.repoUsername) {
        staticPageElements.usernameElement.value = settings.repoUsername;
    }
    if (settings.repoName) {
        staticPageElements.repoElement.value = settings.repoName;
    }
    recordSavedInputValues();
}
/**
 * Snapshots the current values of all persisted setting inputs into
 * `lastSavedValues` so autosave handlers can skip redundant writes when an
 * input's value has not changed since the last load or save.
 */
function recordSavedInputValues() {
    lastSavedValues.set(staticPageElements.batchSizeElement, staticPageElements.batchSizeElement.value.trim());
    lastSavedValues.set(staticPageElements.incorrectBehaviorElement, staticPageElements.incorrectBehaviorElement.value);
    lastSavedValues.set(staticPageElements.usernameElement, staticPageElements.usernameElement.value.trim());
    lastSavedValues.set(staticPageElements.repoElement, staticPageElements.repoElement.value.trim());
}
function attachEventListeners() {
    if (!db) {
        StatusBar.show_error("Failed to attach event listeners: database is not initialized.");
        return;
    }
    staticPageElements.learningPreferencesForm.addEventListener("submit", (e) => e.preventDefault());
    staticPageElements.githubSyncForm.addEventListener("submit", (e) => e.preventDefault());
    attachDebouncedAutosave(staticPageElements.batchSizeElement, () => saveBatchSize());
    staticPageElements.incorrectBehaviorElement.addEventListener("change", () => saveIncorrectBehavior());
    attachDebouncedAutosave(staticPageElements.usernameElement, () => saveRemoteUsername());
    attachDebouncedAutosave(staticPageElements.repoElement, () => saveRemoteRepo());
    staticPageElements.pushElement.addEventListener("click", () => pushToRemote());
    staticPageElements.pullElement.addEventListener("click", () => pullFromRemote());
    staticPageElements.importElement.addEventListener("click", () => importFromLocalFile());
    staticPageElements.exportElement.addEventListener("click", () => exportUserState());
    staticPageElements.deleteElement.addEventListener("click", () => {
        staticPageElements.deleteConfirmDialogElement.showModal();
    });
    staticPageElements.deleteDialogCloseElement.addEventListener("click", () => {
        staticPageElements.deleteConfirmDialogElement.close();
    });
    staticPageElements.deleteCancelButtonElement.addEventListener("click", () => {
        staticPageElements.deleteConfirmDialogElement.close();
    });
    staticPageElements.deleteConfirmButtonElement.addEventListener("click", () => {
        staticPageElements.deleteConfirmDialogElement.close();
        void deleteAllLocalData();
    });
}
/**
 * Wires debounced autosave listeners onto a free-text or numeric input.
 * Typing resets a `AUTOSAVE_DEBOUNCE_MS` timer before invoking `onSave`, while
 * `change` events and pressing `Enter` cancel any pending timer and flush
 * `onSave` immediately.
 *
 * @param {HTMLInputElement} inputElement - The input element to observe.
 * @param {() => Promise<void>} onSave - Async callback invoked to validate and
 * persist the input's value.
 */
function attachDebouncedAutosave(inputElement, onSave) {
    const flush = () => {
        const existingTimer = debounceTimers.get(inputElement);
        if (existingTimer !== undefined) {
            window.clearTimeout(existingTimer);
            debounceTimers.delete(inputElement);
        }
        void onSave();
    };
    inputElement.addEventListener("input", () => {
        const existingTimer = debounceTimers.get(inputElement);
        if (existingTimer !== undefined) {
            window.clearTimeout(existingTimer);
        }
        const timerId = window.setTimeout(() => {
            debounceTimers.delete(inputElement);
            void onSave();
        }, AUTOSAVE_DEBOUNCE_MS);
        debounceTimers.set(inputElement, timerId);
    });
    inputElement.addEventListener("change", flush);
    inputElement.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            flush();
        }
    });
}
/**
 * Cancels any pending feedback timeout for `inputElement`, removes its
 * `aria-invalid` attribute, and hides `statusElement`.
 *
 * @param {HTMLElement} inputElement - The form control whose validation state
 * should be reset.
 * @param {HTMLElement} statusElement - The `<small>` feedback element paired
 * with `inputElement`.
 */
function clearSettingFeedback(inputElement, statusElement) {
    const existingTimer = feedbackTimers.get(inputElement);
    if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        feedbackTimers.delete(inputElement);
    }
    inputElement.removeAttribute("aria-invalid");
    statusElement.classList.remove("visible");
}
/**
 * Displays inline Pico-styled validation or save feedback below a setting
 * control. Success feedback (`isError === false`) automatically clears after
 * `FEEDBACK_DURATION_MS`; error feedback remains visible until cleared or
 * superseded by a valid save.
 *
 * @param {HTMLElement} inputElement - The form control to mark with
 * `aria-invalid`.
 * @param {HTMLElement} statusElement - The `<small>` element immediately
 * following `inputElement`.
 * @param {string} message - The feedback text to display.
 * @param {boolean} isError - `true` to style as an error (`aria-invalid="true"`),
 * `false` to style as success (`aria-invalid="false"`).
 */
function showSettingFeedback(inputElement, statusElement, message, isError) {
    const existingTimer = feedbackTimers.get(inputElement);
    if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        feedbackTimers.delete(inputElement);
    }
    inputElement.setAttribute("aria-invalid", isError ? "true" : "false");
    statusElement.textContent = message;
    statusElement.classList.add("visible");
    if (!isError) {
        const timerId = window.setTimeout(() => {
            clearSettingFeedback(inputElement, statusElement);
        }, FEEDBACK_DURATION_MS);
        feedbackTimers.set(inputElement, timerId);
    }
}
/**
 * Merges `patch` into the currently persisted `ApplicationSettings` in
 * IndexedDB, updates `lastSavedValues`, and displays inline save feedback on
 * `inputElement` / `statusElement`.
 *
 * @param {Partial<Types.ApplicationSettings>} patch - Setting fields to update.
 * @param {HTMLInputElement | HTMLSelectElement} inputElement - The form control
 * associated with this setting.
 * @param {HTMLElement} statusElement - The `<small>` feedback element paired
 * with `inputElement`.
 * @param {string} savedValue - Normalized string value to record in
 * `lastSavedValues` on success.
 */
async function saveApplicationSetting(patch, inputElement, statusElement, savedValue) {
    if (!db) {
        StatusBar.show_error("Failed to save setting: database is not initialized.");
        return;
    }
    try {
        const current = await Database.getApplicationSettings(db);
        const updated = new Types.ApplicationSettings({ ...current, ...patch });
        await Database.saveApplicationSettings(db, updated);
        lastSavedValues.set(inputElement, savedValue);
        showSettingFeedback(inputElement, statusElement, "Saved.", false);
    }
    catch (err) {
        showSettingFeedback(inputElement, statusElement, `Failed to save: ${err}`, true);
    }
}
/**
 * Validates and persists the Default Learning Batch Size input. Rejects
 * non-integer or out-of-range values with inline error feedback without
 * writing to IndexedDB.
 */
async function saveBatchSize() {
    const inputElement = staticPageElements.batchSizeElement;
    const statusElement = staticPageElements.batchSizeStatusElement;
    const raw = inputElement.value.trim();
    // Matches a non-empty string consisting solely of ASCII digits (i.e., a
    // whole non-negative integer with no signs, decimals, or trailing chars).
    if (!/^\d+$/.test(raw)) {
        showSettingFeedback(inputElement, statusElement, `Enter a whole number between ${MIN_BATCH_SIZE} and ${MAX_BATCH_SIZE}.`, true);
        return;
    }
    const batchSize = parseInt(raw, 10);
    if (batchSize < MIN_BATCH_SIZE || batchSize > MAX_BATCH_SIZE) {
        showSettingFeedback(inputElement, statusElement, `Enter a whole number between ${MIN_BATCH_SIZE} and ${MAX_BATCH_SIZE}.`, true);
        return;
    }
    if (raw === lastSavedValues.get(inputElement)) {
        if (inputElement.getAttribute("aria-invalid") === "true") {
            clearSettingFeedback(inputElement, statusElement);
        }
        return;
    }
    await saveApplicationSetting({ defaultBatchSize: batchSize }, inputElement, statusElement, raw);
}
/** Persists the selected On Incorrect Review behavior to IndexedDB. */
async function saveIncorrectBehavior() {
    const selectElement = staticPageElements.incorrectBehaviorElement;
    const statusElement = staticPageElements.incorrectBehaviorStatusElement;
    const behavior = selectElement.value;
    await saveApplicationSetting({ incorrectBehavior: behavior }, selectElement, statusElement, behavior);
}
/** Persists the trimmed GitHub username to IndexedDB if it has changed. */
async function saveRemoteUsername() {
    const inputElement = staticPageElements.usernameElement;
    const statusElement = staticPageElements.usernameStatusElement;
    const username = inputElement.value.trim();
    if (username === lastSavedValues.get(inputElement)) {
        return;
    }
    await saveApplicationSetting({ repoUsername: username }, inputElement, statusElement, username);
}
/** Persists the trimmed GitHub repository name to IndexedDB if it has changed. */
async function saveRemoteRepo() {
    const inputElement = staticPageElements.repoElement;
    const statusElement = staticPageElements.repoStatusElement;
    const repo = inputElement.value.trim();
    if (repo === lastSavedValues.get(inputElement)) {
        return;
    }
    await saveApplicationSetting({ repoName: repo }, inputElement, statusElement, repo);
}
async function pushToRemote() {
    const token = staticPageElements.tokenElement.value.trim();
    const username = staticPageElements.usernameElement.value.trim();
    const repo = staticPageElements.repoElement.value.trim();
    if (!token || !username || !repo) {
        StatusBar.show_error("Token, username, and repo name are required to pull remote state.");
        return;
    }
    StatusBar.show("Pushing to remote...", "info");
    try {
        const userState = await buildUserState();
        const sha = await getRemoteFileSha(username, repo, token);
        const encoder = new TextEncoder();
        const byteArray = encoder.encode(JSON.stringify(userState, null, 2));
        const base64Content = btoa(String.fromCharCode(...byteArray));
        const URL = `https://api.github.com/repos/${username}/${repo}/contents/user_state.json`;
        const response = await fetch(URL, {
            method: "PUT",
            headers: {
                "Authorization": `token ${token}`,
                "Accept": "application/vnd.github.v3+json",
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                message: "Update user_state.json",
                content: base64Content,
                sha: sha
            })
        });
        if (response.ok) {
            StatusBar.show_success("Pushed state to remote.");
        }
        else {
            const error = await response.json();
            throw new Error(error.message || "Push to remote failed.");
        }
    }
    catch (err) {
        if (err instanceof Error) {
            StatusBar.show_error(`Pushing to remote failed: ${err.message}`);
        }
        else {
            console.error(err);
            StatusBar.show_error("Pushing to remote failed. See the web console.");
        }
    }
}
/**
 * @return {Promise<Record<string, unknown>>} - A promise wrapping the user
 * state in `user_state.json` compatible form.
 */
async function buildUserState() {
    if (!db) {
        throw new Error("Cannot build the user state: database is not initialized.");
    }
    const userKanjiList = await Database.getAllUserKanjiStates(db);
    const settingsData = await Database.getApplicationSettings(db);
    const localLastUpdated = await Database.getUserStateLastUpdateTime(db) || new Date().toISOString();
    const userState = {
        lastUpdated: localLastUpdated,
        settings: settingsData,
        kanji: {}
    };
    userKanjiList.forEach(item => { userState["kanji"][item.literal] = item; });
    return userState;
}
/**
 * @return {Promise<string|null>} A promise wrapping the remote user state file
 * SHA or null on error.
 */
async function getRemoteFileSha(username, repo, token) {
    try {
        const URL = `https://api.github.com/repos/${username}/${repo}/contents/user_state.json`;
        const res = await fetch(URL, {
            headers: {
                "Authorization": `token ${token}`,
            }
        });
        if (res.ok) {
            const data = await res.json();
            return data.sha;
        }
        StatusBar.show_error("Couldn't get remote user state file SHA: maybe your token is invalid?");
        return null;
    }
    catch (err) {
        StatusBar.show_error(`Couldn't get remote user state file SHA: ${err}`);
        return null;
    }
}
async function pullFromRemote() {
    const token = staticPageElements.tokenElement.value.trim();
    const username = staticPageElements.usernameElement.value.trim();
    const repo = staticPageElements.repoElement.value.trim();
    if (!token || !username || !repo) {
        StatusBar.show_error("Token, username, and repo name are required to pull remote state.");
        return;
    }
    StatusBar.show("Pulling from remote...", "info");
    try {
        const URL = `https://api.github.com/repos/${username}/${repo}/contents/user_state.json`;
        const response = await fetch(URL, {
            headers: {
                "Authorization": `token ${token}`,
                "Accept": "application/vnd.github.v3+json",
            }
        });
        if (!response.ok) {
            throw new Error(`Failed to fetch file from remote: ${URL}`);
        }
        const data = await response.json();
        const binaryString = atob(data.content);
        const bytes = Uint8Array.from(binaryString, char => char.charCodeAt(0));
        const content = JSON.parse(new TextDecoder().decode(bytes));
        const forceImport = staticPageElements.forceImportElement.checked;
        const ok = await importUserState(content, forceImport);
        if (ok) {
            StatusBar.show_success("Imported state from remote.");
        }
    }
    catch (err) {
        if (err instanceof Error) {
            StatusBar.show_error(`Loading from remote failed: ${err.message}`);
        }
        else {
            console.error(err);
            StatusBar.show_error("Loading from remote failed. Please see the console.");
        }
    }
}
async function importFromLocalFile() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = async (e) => {
        const files = e.target?.files;
        if (!files) {
            return;
        }
        const file = files[0];
        if (!file) {
            return;
        }
        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const result = event?.target?.result;
                if (!result) {
                    StatusBar.show_error("Failed to import from local file: no bytes received during local import.");
                    return;
                }
                if (typeof result !== "string") {
                    StatusBar.show_error("Failed to import from local file: wanted text but received binary content.");
                    return;
                }
                const userState = JSON.parse(result);
                const forceImport = staticPageElements.forceImportElement.checked;
                const ok = await importUserState(userState, forceImport);
                if (ok) {
                    StatusBar.show_success("Imported state from local file.");
                }
            }
            catch (err) {
                StatusBar.show_error(`Failed to import from local file: ${err}`);
            }
        };
        reader.readAsText(file);
    };
    input.click();
}
/**
 * @return {bool} A promise wrapping `true` if importing succeeded. `false`
 * means importing failed for any reason.
 */
async function importUserState(importedState, forceImport) {
    // @todo(orphen): Validate incoming data.
    if (!db) {
        StatusBar.show_error("Failed to import user state: database is not initialized.");
        return false;
    }
    const localLastUpdated = await Database.getUserStateLastUpdateTime(db);
    const importedLastUpdated = importedState["lastUpdated"];
    // @todo(orphen): Bug here; if importedLastUpdated is falsey, we will forcibly
    // overwrite local user state.
    if (!forceImport && localLastUpdated && importedLastUpdated) {
        if (new Date(importedLastUpdated) < new Date(localLastUpdated)) {
            StatusBar.show_error("Failed to import user state: imported state is older than local state. Import stopped.");
            return false;
        }
    }
    const tx = Database.getTransaction(db, ["userKanji", "settings", "metadata"], "readwrite");
    const userKanjiStore = tx.objectStore("userKanji");
    try {
        await Database.clearObjectStore(userKanjiStore);
    }
    catch (error) {
        StatusBar.show_error("Failed to import user state: failed to clear existing user progress.");
        return false;
    }
    for (const [literal, state] of Object.entries(importedState["kanji"] || {})) {
        userKanjiStore.put(new Types.KanjiState(literal, state));
    }
    const applicationSettings = importedState["settings"];
    if (importedState["applicationSettings"]) {
        await Database.saveApplicationSettings(db, applicationSettings);
    }
    const metadataStore = tx.objectStore("metadata");
    metadataStore.put({
        key: "userStateLastUpdatedAt",
        value: importedLastUpdated || new Date().toISOString()
    });
    // Update the UI.
    staticPageElements.batchSizeElement.value = `${applicationSettings["defaultBatchSize"]}`;
    staticPageElements.incorrectBehaviorElement.value = applicationSettings["incorrectBehavior"];
    staticPageElements.usernameElement.value = applicationSettings["repoUsername"];
    staticPageElements.repoElement.value = applicationSettings["repoName"];
    recordSavedInputValues();
    await new Promise(resolve => tx.oncomplete = resolve);
    StatusBar.show_success("User state imported successfully.");
    return true;
}
async function exportUserState() {
    try {
        const userState = await buildUserState();
        const jsonString = JSON.stringify(userState, null, 2);
        const blob = new Blob([jsonString], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "user_state.json";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        StatusBar.show_success("user_state.json downloaded successfully.");
    }
    catch (err) {
        StatusBar.show_error(`Failed to export user state: ${err}`);
    }
}
async function deleteAllLocalData() {
    if (!db) {
        StatusBar.show_error("Failed to delete all local data: database is not initialized.");
        return;
    }
    try {
        const tx = Database.getTransaction(db, ["kanji", "radicals", "curriculum", "userKanji", "strokeDiagrams", "settings", "metadata"], "readwrite");
        tx.objectStore("kanji").clear();
        tx.objectStore("radicals").clear();
        tx.objectStore("curriculum").clear();
        tx.objectStore("userKanji").clear();
        tx.objectStore("strokeDiagrams").clear();
        tx.objectStore("settings").clear();
        tx.objectStore("metadata").clear();
        await new Promise(resolve => tx.oncomplete = resolve);
        localStorage.clear();
        document.documentElement.removeAttribute("data-theme");
        StatusBar.show_success("Deleted all local data.");
    }
    catch (err) {
        StatusBar.show_error(`Failed to delete all local data: ${err}`);
    }
}
init();
//# sourceMappingURL=settings.js.map
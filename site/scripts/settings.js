/** This script manages content on settings.html. */
import * as Database from "./database.js";
import * as Constants from "./constants.js";
import * as StatusBar from "./statusBar.js";
import * as Types from "./types.js";
let db = null;
const staticPageElements = {
    batchSizeElement: document.getElementById("default-batch-size"),
    incorrectBehaviorElement: document.getElementById("incorrect-behavior"),
    usernameElement: document.getElementById("remote-username"),
    repoElement: document.getElementById("remote-repo"),
    saveElement: document.getElementById("btn-save-settings"),
    pushElement: document.getElementById("btn-push"),
    pullElement: document.getElementById("btn-pull"),
    importElement: document.getElementById("btn-import"),
    exportElement: document.getElementById("btn-export"),
    deleteElement: document.getElementById("btn-delete"),
    tokenElement: document.getElementById("remote-token"),
    forceImportElement: document.getElementById("force-import-local"),
};
async function init() {
    for (const [k, v] of Object.entries(staticPageElements)) {
        if (!v) {
            StatusBar.show(`Initialization failed: required page element ${k} was not found.`, "error");
            return;
        }
    }
    db = await Database.init();
    await loadSavedSettings();
    attachEventListeners();
}
async function loadSavedSettings() {
    if (!db) {
        StatusBar.show("Cannot load saved settings: database is not initialized.", "error");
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
}
function attachEventListeners() {
    if (!db) {
        StatusBar.show("Failed to attach event listeners: database is not initialized.", "error");
        return;
    }
    staticPageElements.saveElement.addEventListener("click", () => saveApplicationSettings());
    staticPageElements.pushElement.addEventListener("click", () => pushToRemote());
    staticPageElements.pullElement.addEventListener("click", () => pullFromRemote());
    staticPageElements.importElement.addEventListener("click", () => importFromLocalFile());
    staticPageElements.exportElement.addEventListener("click", () => exportUserState());
    staticPageElements.deleteElement.addEventListener("click", () => deleteAllLocalData());
}
async function saveApplicationSettings() {
    if (!db) {
        StatusBar.show("Failed to save application settings: database is not initialized.", "error");
        return;
    }
    const batchSize = parseInt(staticPageElements.batchSizeElement.value);
    const incorrectBehavior = staticPageElements.incorrectBehaviorElement.value;
    const username = staticPageElements.usernameElement.value.trim();
    const repo = staticPageElements.repoElement.value.trim();
    const applicationSettings = new Types.ApplicationSettings({
        defaultBatchSize: batchSize,
        incorrectBehavior: incorrectBehavior,
        repoUsername: username,
        repoName: repo
    });
    Database.saveApplicationSettings(db, applicationSettings);
    StatusBar.show("Settings updated.", "success");
}
async function pushToRemote() {
    const token = staticPageElements.tokenElement.value.trim();
    const username = staticPageElements.usernameElement.value.trim();
    const repo = staticPageElements.repoElement.value.trim();
    if (!token || !username || !repo) {
        StatusBar.show("Token, username, and repo name are required to pull remote state.", "error");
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
            StatusBar.show("Pushed state to remote.", "success");
        }
        else {
            const error = await response.json();
            throw new Error(error.message || "Push to remote failed.");
        }
    }
    catch (err) {
        if (err instanceof Error) {
            StatusBar.show(`Pushing to remote failed: ${err.message}`, "error");
        }
        else {
            console.error(err);
            StatusBar.show("Pushing to remote failed. See the web console.", "error");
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
        StatusBar.show("Couldn't get remote user state file SHA: maybe your token is invalid?", "error");
        return null;
    }
    catch (err) {
        StatusBar.show(`Couldn't get remote user state file SHA: ${err}`, "error");
        return null;
    }
}
async function pullFromRemote() {
    const token = staticPageElements.tokenElement.value.trim();
    const username = staticPageElements.usernameElement.value.trim();
    const repo = staticPageElements.repoElement.value.trim();
    if (!token || !username || !repo) {
        StatusBar.show("Token, username, and repo name are required to pull remote state.", "error");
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
            StatusBar.show("Imported state from remote.", "success");
        }
    }
    catch (err) {
        if (err instanceof Error) {
            StatusBar.show(`Loading from remote failed: ${err.message}`, "error");
        }
        else {
            console.error(err);
            StatusBar.show("Loading from remote failed. Please see the console.", "error");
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
                    StatusBar.show("Failed to import from local file: no bytes received during local import.", "error");
                    return;
                }
                if (typeof result !== "string") {
                    StatusBar.show("Failed to import from local file: wanted text but received binary content.", "error");
                    return;
                }
                const userState = JSON.parse(result);
                const forceImport = staticPageElements.forceImportElement.checked;
                const ok = await importUserState(userState, forceImport);
                if (ok) {
                    StatusBar.show("Imported state from local file.", "success");
                }
            }
            catch (err) {
                StatusBar.show(`Failed to import from local file: ${err}`, "error");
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
        StatusBar.show("Failed to import user state: database is not initialized.", "error");
        return false;
    }
    const localLastUpdated = await Database.getUserStateLastUpdateTime(db);
    const importedLastUpdated = importedState["lastUpdated"];
    // @todo(orphen): Bug here; if importedLastUpdated is falsey, we will forcibly
    // overwrite local user state.
    if (!forceImport && localLastUpdated && importedLastUpdated) {
        if (new Date(importedLastUpdated) <= new Date(localLastUpdated)) {
            StatusBar.show("Failed to import user state: imported state is older than local state. Import stopped.", "error");
            return false;
        }
    }
    const tx = Database.getTransaction(db, ["userKanji", "settings", "metadata"], "readwrite");
    const userKanjiStore = tx.objectStore("userKanji");
    try {
        await Database.clearObjectStore(userKanjiStore);
    }
    catch (error) {
        StatusBar.show("Failed to import user state: failed to clear existing user progress.", "error");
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
    await new Promise(resolve => tx.oncomplete = resolve);
    StatusBar.show("User state imported successfully.", "success");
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
        StatusBar.show("user_state.json downloaded successfully.", "success");
    }
    catch (err) {
        StatusBar.show(`Failed to export user state: ${err}`, "error");
    }
}
async function deleteAllLocalData() {
    if (!db) {
        StatusBar.show("Failed to delete all local data: database is not initialized.", "error");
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
        StatusBar.show("Deleted all local data.", "success");
    }
    catch (err) {
        StatusBar.show(`Failed to delete all local data: ${err}`, "error");
    }
}
init();
//# sourceMappingURL=settings.js.map
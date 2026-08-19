/** This script manages content on settings.html. */
import * as Database from "./database.js";
import * as Constants from "./constants.js";
import * as Types from "./types.js";
let db = null;
async function init() {
    db = await Database.init();
    await loadSavedSettings();
    attachEventListeners();
}
async function loadSavedSettings() {
    if (!db) {
        console.error("Database is not initialized.");
        return;
    }
    const settings = await Database.getApplicationSettings(db);
    const batchSizeElement = document.getElementById("default-batch-size");
    if (!batchSizeElement) {
        console.error("Couldn't get a handle to the batch size element.");
        return;
    }
    batchSizeElement.value = `${settings.defaultBatchSize || Constants.defaultBatchSize}`;
    const incorrectBehaviorElement = document.getElementById("incorrect-behavior");
    if (!incorrectBehaviorElement) {
        console.error("Couldn't get a handle to the incorrect-behavior element.");
        return;
    }
    incorrectBehaviorElement.value = settings.incorrectBehavior || Constants.defaultIncorrectBehavior;
    if (settings.repoUsername) {
        const usernameElement = document.getElementById("remote-username");
        if (!usernameElement) {
            console.error("Couldn't get a handle to the username element.");
            return;
        }
        usernameElement.value = settings.repoUsername;
    }
    if (settings.repoName) {
        const repoElement = document.getElementById("remote-repo");
        if (!repoElement) {
            console.error("Couldn't get a handle to the repo element.");
            return;
        }
        repoElement.value = settings.repoName;
    }
}
function attachEventListeners() {
    if (!db) {
        console.error("Database is not initialized.");
        return;
    }
    const saveElement = document.getElementById("btn-save-settings");
    const pushElement = document.getElementById("btn-push");
    const pullElement = document.getElementById("btn-pull");
    const importElement = document.getElementById("btn-import");
    const exportElement = document.getElementById("btn-export");
    const deleteElement = document.getElementById("btn-delete");
    const closeElement = document.getElementById("status-close");
    if (!saveElement || !pushElement || !pullElement ||
        !importElement || !exportElement || !deleteElement ||
        !closeElement) {
        console.error("Failed to get a handle to one or more required UI elements.");
        return;
    }
    saveElement.addEventListener("click", () => saveApplicationSettings());
    pushElement.addEventListener("click", () => pushToRemote());
    pullElement.addEventListener("click", () => pullFromRemote());
    importElement.addEventListener("click", () => importFromLocalFile());
    exportElement.addEventListener("click", () => exportUserState());
    deleteElement.addEventListener("click", () => deleteAllLocalData());
    closeElement.addEventListener("click", () => hideStatus());
}
async function saveApplicationSettings() {
    if (!db) {
        console.error("Database is not initialized.");
        return;
    }
    const batchElement = document.getElementById("default-batch-size");
    const incorrectBehaviorElement = document.getElementById("incorrect-behavior");
    const usernameElement = document.getElementById("remote-username");
    const repoElement = document.getElementById("remote-repo");
    if (!batchElement || !incorrectBehaviorElement || !usernameElement || !repoElement) {
        console.error("Failed to get a handle to one or more required UI elements.");
        return;
    }
    const batchSize = parseInt(batchElement.value);
    const incorrectBehavior = incorrectBehaviorElement.value;
    const username = usernameElement.value.trim();
    const repo = repoElement.value.trim();
    const applicationSettings = new Types.ApplicationSettings({
        defaultBatchSize: batchSize,
        incorrectBehavior: incorrectBehavior,
        repoUsername: username,
        repoName: repo
    });
    Database.saveApplicationSettings(db, applicationSettings);
    showStatus("Settings updated.", "success");
}
async function pushToRemote() {
    const tokenElement = document.getElementById("remote-token");
    const usernameElement = document.getElementById("remote-username");
    const repoElement = document.getElementById("remote-repo");
    if (!tokenElement || !usernameElement || !repoElement) {
        console.log("Failed to get a handle to one or more required UI elements.");
        showStatus("Scripting error. Please check the console.", "error");
        return;
    }
    const token = tokenElement.value.trim();
    const username = usernameElement.value.trim();
    const repo = repoElement.value.trim();
    if (!token || !username || !repo) {
        showStatus("Token, username, and repo name are required to push state to remote.", "error");
        return;
    }
    showStatus("Pushing to remote...", "info");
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
            showStatus("Pushed state to remote.", "success");
        }
        else {
            const error = await response.json();
            throw new Error(error.message || "Push to remote failed.");
        }
    }
    catch (err) {
        console.error(err);
        if (err instanceof Error) {
            showStatus(`Pushing to remote failed: ${err.message}`, "error");
        }
        else {
            showStatus("Pushing to remote failed. Please check the console.", "error");
        }
    }
}
/**
 * @return {Promise<Record<string, unknown>>} - A promise wrapping the user
 * state in `user_state.json` compatible form.
 */
async function buildUserState() {
    if (!db) {
        throw new Error("Database is not initialized.");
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
        return null;
    }
    catch (err) {
        console.error(err);
        return null;
    }
}
async function pullFromRemote() {
    const tokenElement = document.getElementById("remote-token");
    const usernameElement = document.getElementById("remote-username");
    const repoElement = document.getElementById("remote-repo");
    if (!tokenElement || !usernameElement || !repoElement) {
        console.error("Failed to get a handle on one or more required UI elements.");
        showStatus("Scripting error. Please check the console.", "error");
        return;
    }
    const token = tokenElement.value.trim();
    const username = usernameElement.value.trim();
    const repo = repoElement.value.trim();
    if (!token || !username || !repo) {
        showStatus("Token, username, and repo name are required to pull remote state.", "error");
        return;
    }
    showStatus("Pulling from remote...", "info");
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
        const forceImportElement = document.getElementById("force-import-remote");
        if (!forceImportElement) {
            console.error("Failed to get a handle on the force-import element.");
            showStatus("Scripting error. Please check the console.", "error");
            return;
        }
        const forceImport = forceImportElement.checked;
        const ok = await importUserState(content, forceImport);
        if (ok) {
            showStatus("Imported state from remote.", "success");
        }
    }
    catch (err) {
        console.error(err);
        if (err instanceof Error) {
            showStatus(`Loading from remote failed: ${err.message}`, "error");
        }
        else {
            showStatus("Loading from remote failed. Please see the console.", "error");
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
                    console.error("No bytes received during local file import.");
                    showStatus("Scripting error. Please check the console.", "error");
                    return;
                }
                if (typeof result !== "string") {
                    console.error("Wanted text but received binary content.");
                    showStatus("Scripting error. Please check the console.", "error");
                    return;
                }
                const userState = JSON.parse(result);
                const forceImportElement = document.getElementById("force-import-local");
                if (!forceImportElement) {
                    console.error("Failed to get a handle on the force-import element.");
                    showStatus("Scripting error. Please check the console.", "error");
                    return;
                }
                const forceImport = forceImportElement.checked;
                const ok = await importUserState(userState, forceImport);
                if (ok) {
                    showStatus("Imported state from local file.", "success");
                }
            }
            catch (err) {
                console.error(`settings: failed to import state from file: ${err}`);
                showStatus("Invalid JSON file.", "error");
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
        console.error("Database is not initialized.");
        return false;
    }
    const localLastUpdated = await Database.getUserStateLastUpdateTime(db);
    const importedLastUpdated = importedState["lastUpdated"];
    // @todo(orphen): Bug here; if importedLastUpdated is falsey, we will forcibly
    // overwrite local user state.
    if (!forceImport && localLastUpdated && importedLastUpdated) {
        if (new Date(importedLastUpdated) <= new Date(localLastUpdated)) {
            showStatus("Imported state is not newer than local state. Import halted.", "error");
            return false;
        }
    }
    const tx = Database.getTransaction(db, ["userKanji", "settings", "metadata"], "readwrite");
    const userKanjiStore = tx.objectStore("userKanji");
    try {
        await Database.clearObjectStore(userKanjiStore);
    }
    catch (error) {
        showStatus("Failed to clear existing user progress.", "error");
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
    const batchSizeElement = document.getElementById("default-batch-size");
    const incorrectBehaviorElement = document.getElementById("incorrect-behavior");
    const usernameElement = document.getElementById("remote-username");
    const repoElement = document.getElementById("remote-repo");
    if (!batchSizeElement || !incorrectBehaviorElement || !usernameElement || !repoElement) {
        console.error("Failed to get a handle to one or more required UI elements.");
        showStatus("Scripting error. Please check the console.", "error");
        return false;
    }
    batchSizeElement.value = `${applicationSettings["defaultBatchSize"]}`;
    incorrectBehaviorElement.value = applicationSettings["incorrectBehavior"];
    usernameElement.value = applicationSettings["repoUsername"];
    repoElement.value = applicationSettings["repoName"];
    await new Promise(resolve => tx.oncomplete = resolve);
    showStatus("State loaded successfully.", "success");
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
        showStatus("user_state.json downloaded successfully.", "success");
    }
    catch (err) {
        console.error(`settings: failed to export user state: ${err}`);
        showStatus("Failed to export user state.", "error");
    }
}
async function deleteAllLocalData() {
    if (!db) {
        console.error("Database is not initialized.");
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
        showStatus("All local data has been cleared.", "success");
    }
    catch (err) {
        console.error(err);
        showStatus("Reset failed.", "error");
    }
}
function showStatus(message, type = "info") {
    const container = document.getElementById("status-container");
    const text = document.getElementById("status-text");
    if (!container || !text) {
        console.error("Failed to get a handle to one or more required UI elements.");
        return;
    }
    text.textContent = message;
    container.className = "status-banner";
    if (type != "info") {
        container.classList.add(type);
    }
    container.style.display = "block";
}
function hideStatus() {
    const statusElement = document.getElementById("status-container");
    if (!statusElement) {
        console.error("Failed to get a handle on the status element.");
        return;
    }
    statusElement.style.display = "none";
}
init();
//# sourceMappingURL=settings.js.map
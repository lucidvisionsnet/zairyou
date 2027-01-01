/** This code populates content in learn.html. */
import * as Database from "./database.js";
import * as Constants from "./constants.js";
import * as Loader from "./loader.js";
import * as StatusBar from "./statusBar.js";
import * as Types from "./types.js";
let db = null;
let recommendedBatch = [];
const selectedKanji = new Set();
async function init() {
    try {
        db = await Loader.initDatabase();
    }
    catch (err) {
        StatusBar.show_error(`Initialization failed: ${err}`);
        return;
    }
    await loadData();
    attachEventListeners();
}
async function loadData() {
    if (!db) {
        StatusBar.show("Can't load required data: database isn't initialized yet.", "error");
        return;
    }
    const curriculum = await Database.getCurriculum(db);
    const userKanjiList = await Database.getAllUserKanjiStates(db);
    const userMap = new Map(userKanjiList.map(u => [u.literal, u]));
    const unlearned = [];
    const allKanji = await Database.getAllKanji(db);
    allKanji.forEach(kanji => {
        const state = userMap.get(kanji.literal);
        if (!state || state.intervalId === Constants.interval.NEW) {
            unlearned.push(kanji);
        }
    });
    // Sort by grade then by frequency.
    unlearned.sort((a, b) => {
        if (a.grade !== b.grade) {
            return a.grade - b.grade;
        }
        if (a.frequency != null && b.frequency != null) {
            return a.frequency - b.frequency;
        }
        return 0;
    });
    const batchSize = await Database.getUserConfiguredBatchSize(db) ||
        Constants.defaultBatchSize;
    recommendedBatch = Database.getRecommendedBatch(curriculum, userMap, batchSize);
    renderRecommendedBatch(recommendedBatch);
    const unlearnedLiterals = unlearned.map(k => { return k.literal; });
    renderUnlearnedGrid(unlearnedLiterals);
}
function renderRecommendedBatch(batch) {
    const container = document.getElementById("recommended-grid");
    if (!container) {
        StatusBar.show("Can't render recommended batch: couldn't get a handle to the recommended kanji grid.", "error");
        return;
    }
    container.innerHTML = "";
    if (batch.length === 0) {
        return;
    }
    batch.forEach(literal => {
        const kbd = document.createElement("kbd");
        kbd.textContent = literal;
        container.appendChild(kbd);
    });
}
function renderUnlearnedGrid(unlearned) {
    const container = document.getElementById("all-unlearned-grid");
    if (!container) {
        StatusBar.show("Can't render unlearned kanji grid: couldn't get a handle to the grid.", "error");
        return;
    }
    container.innerHTML = "";
    // Have to call this so that button states get reset in the event we are
    // being called again in the lifetime of the page.
    updateSelectionUi();
    unlearned.forEach(literal => {
        const div = document.createElement("div");
        div.className = "kanji-box kanji-box-learn-table";
        div.textContent = literal;
        div.dataset["literal"] = literal;
        div.addEventListener("click", () => {
            if (selectedKanji.has(literal)) {
                selectedKanji.delete(literal);
                div.classList.remove("selected");
            }
            else {
                selectedKanji.add(literal);
                div.classList.add("selected");
            }
            updateSelectionUi();
        });
        container.appendChild(div);
    });
}
function updateSelectionUi() {
    const countElement = document.getElementById("selected-count");
    const startButton = document.getElementById("btn-start-custom");
    const clearButton = document.getElementById("btn-clear-selection");
    if (!countElement || !startButton || !clearButton) {
        StatusBar.show("Can't update selection UI: couldn't get a handle to at least one required UI element.", "error");
        return;
    }
    const count = selectedKanji.size;
    countElement.textContent = `${count}`;
    startButton.disabled = count === 0;
    clearButton.disabled = count === 0;
}
function attachEventListeners() {
    const startRecommendedButton = document.getElementById("btn-start-recommended");
    const startCustomButton = document.getElementById("btn-start-custom");
    const clearSelectionButton = document.getElementById("btn-clear-selection");
    if (!startRecommendedButton || !startCustomButton || !clearSelectionButton) {
        StatusBar.show("Can't attach event listeners: couldn't get a handle to at least one required UI element.", "error");
        return;
    }
    startRecommendedButton.addEventListener("click", () => {
        startBatch(recommendedBatch);
    });
    startCustomButton.addEventListener("click", () => {
        startBatch(Array.from(selectedKanji), Constants.reviewModeUrlParam.LEARN_CUSTOM);
    });
    clearSelectionButton.addEventListener("click", () => {
        selectedKanji.clear();
        loadData(); // Refresh the grid.
    });
}
async function startBatch(literals, mode = Constants.reviewModeUrlParam.LEARN) {
    if (literals.length === 0)
        return;
    const encoded = literals.join(",");
    window.location.href = `review.html?mode=${mode}&literals=${encoded}`;
}
init();
//# sourceMappingURL=learn.js.map
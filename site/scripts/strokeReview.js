/**
 */
import * as BatchBuilder from "./batchBuilder.js";
import * as Database from "./database.js";
import * as ItemHTML from "./itemHtml.js";
import * as Loader from "./loader.js";
import * as StatusBar from "./statusBar.js";
import * as Types from "./types.js";
let db;
let reviewConfig = new Types.StrokeReviewConfig();
let batch;
let batchIndex = 0;
const kanjiInfoConfig = new ItemHTML.KanjiInfoConfig({
    elements: true,
    readings: true,
    meanings: true,
    radical: true,
});
const staticPageElements = {
    itemStrokeDiv: document.getElementById("item-stroke"),
    itemInfoDiv: document.getElementById("item-info"),
    statusDiv: document.getElementById("status"),
    nextButton: document.getElementById("next-button"),
};
async function init() {
    for (const [k, v] of Object.entries(staticPageElements)) {
        if (!v) {
            StatusBar.show_error(`Required page element ${k} was not found.`);
            return;
        }
    }
    try {
        db = await Loader.initDatabase();
    }
    catch (err) {
        StatusBar.show_error(`Initialization failed: ${err}`);
        return;
    }
    const params = new URLSearchParams(window.location.search);
    reviewConfig.subset = params.get("subset") ? params.get("subset") : reviewConfig.subset;
    reviewConfig.randomize = params.get("randomize") === "true";
    attachEventListeners();
    if (reviewConfig.subset === "underway") {
        batch = await BatchBuilder.buildBatchUnderway(db);
    }
    else if (reviewConfig.subset === "completed") {
        batch = await BatchBuilder.buildBatchCompleted(db);
    }
    else if (reviewConfig.subset === "underway_and_completed") {
        batch = await BatchBuilder.buildBatchUnderwayAndCompleted(db);
    }
    else if (reviewConfig.subset === "all") {
        batch = await BatchBuilder.buildBatchAll(db);
    }
    else {
        StatusBar.show_error(`Unsupported review subset: ${reviewConfig.subset}`);
        return;
    }
    if (reviewConfig.randomize) {
        batch = BatchBuilder.shuffle(batch);
    }
    showItemInfo();
}
function attachEventListeners() {
    staticPageElements.nextButton.addEventListener("click", () => next());
    document.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            e.preventDefault();
            next();
        }
    });
}
/**
 * Advance the batch index, get the next literal, and then update the UI with
 * information for the next literal. If we reach the end of the batch, return to
 * the homepage.
 */
async function next() {
    batchIndex += 1;
    if (batchIndex >= batch.length) {
        window.location.href = "index.html";
        return;
    }
    showItemInfo();
}
async function showItemInfo() {
    // ! is safe as we handle reaching the end of the batch above.
    const literal = batch[batchIndex];
    try {
        const itemInfo = await ItemHTML.getKanjiInfoHTML(db, literal, kanjiInfoConfig);
        const svg = await Database.getStrokeDiagramFor(db, literal);
        if (!svg) {
            StatusBar.show_error(`Failed to show item info for ${literal}: no stroke diagram in database.`);
            return;
        }
        staticPageElements.statusDiv.innerHTML = `${batchIndex + 1} / ${batch.length}`;
        staticPageElements.itemStrokeDiv.innerHTML = svg;
        staticPageElements.itemInfoDiv.innerHTML = itemInfo;
    }
    catch (err) {
        StatusBar.show(`Failed to show item info for ${literal}: ${err}`, "error");
    }
}
init();
//# sourceMappingURL=strokeReview.js.map
/** This code pairs with the content in challenge.html. */
import * as Constants from "./constants.js";
import * as StatusBar from "./statusBar.js";
import * as Types from "./types.js";
const staticPageElements = {
    contentSelect: document.getElementById("challenge-content"),
    groupSelection: document.getElementById("group-selection"),
    isSpecificElement: document.getElementById("challenge-content"),
    contentElement: document.getElementById("challenge-content"),
    componentElement: document.getElementById("challenge-component"),
    maxIncorrectElement: document.getElementById("max-incorrect"),
    startButton: document.getElementById("btn-start-kanji-challenge"),
    strokeSubset: document.getElementById("stroke-subset"),
    strokeRandomize: document.getElementById("stroke-randomize"),
    startStrokeReviewButton: document.getElementById("start-stroke-review-button")
};
function init() {
    for (const [k, v] of Object.entries(staticPageElements)) {
        if (!v) {
            StatusBar.show_error(`Required page element ${k} was not found.`);
            return;
        }
    }
    attachEventListeners();
}
function attachEventListeners() {
    staticPageElements.contentSelect.addEventListener("change", () => toggleGroupSelection());
    staticPageElements.startButton.addEventListener("click", () => startChallenge());
    staticPageElements.startStrokeReviewButton.addEventListener("click", () => startStrokeReview());
}
function toggleGroupSelection() {
    const isSpecific = staticPageElements.isSpecificElement.value === "specific-groups";
    staticPageElements.groupSelection.style.display = isSpecific ? "block" : "none";
}
async function startChallenge() {
    const content = staticPageElements.contentElement.value;
    const component = staticPageElements.componentElement.value;
    const maxIncorrect = staticPageElements.maxIncorrectElement.value;
    let groups = [];
    if (content === "specific-groups") {
        groups = Array.from(document.querySelectorAll("#group-selection input:checked"))
            .map(cb => cb.value);
    }
    const params = new URLSearchParams({
        content: content,
        component: component,
        max_incorrect: maxIncorrect
    });
    if (groups.length) {
        params.append("groups", groups.join(","));
    }
    window.location.href = `review.html?mode=${Constants.reviewModeUrlParam.CHALLENGE}&${params.toString()}`;
}
async function startStrokeReview() {
    const config = new Types.StrokeReviewConfig({
        subset: staticPageElements.strokeSubset.value,
        randomize: staticPageElements.strokeRandomize.checked,
    });
    const params = config.toURLSearchParams();
    window.location.href = `stroke_review.html?${params.toString()}`;
}
init();
//# sourceMappingURL=special.js.map
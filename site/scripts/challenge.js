/** This code pairs with the content in challenge.html. */
import * as Constants from "./constants.js";
function init() {
    attachEventListeners();
}
function attachEventListeners() {
    const contentSelect = document.getElementById("challenge-content");
    const startButton = document.getElementById("btn-start-kanji-challenge");
    if (!contentSelect || !startButton) {
        console.error("Failed to get handle to content selection or start element.");
        return;
    }
    contentSelect.addEventListener("change", () => { toggleGradeSelection(); });
    startButton.addEventListener("click", () => startChallenge());
}
function toggleGradeSelection() {
    const gradeSelection = document.getElementById("grade-selection");
    const isSpecificElement = document.getElementById("challenge-content");
    if (!gradeSelection || !isSpecificElement) {
        console.error("Couldn't get a handle to grade selection or challenge content.");
        return;
    }
    const isSpecific = isSpecificElement.value === "specific-grades";
    gradeSelection.style.display = isSpecific ? "block" : "none";
}
async function startChallenge() {
    const contentElement = document.getElementById("challenge-content");
    const componentElement = document.getElementById("challenge-component");
    const maxIncorrectElement = document.getElementById("max-incorrect");
    if (!contentElement || !componentElement || !maxIncorrectElement) {
        console.error("Couldn't get a handle to content, component, or max incorrect elements.");
        return;
    }
    const content = contentElement.value;
    const component = componentElement.value;
    const maxIncorrect = maxIncorrectElement.value;
    let grades = [];
    if (content === "specific-grades") {
        grades = Array.from(document.querySelectorAll("#grade-selection input:checked"))
            .map(cb => cb.value);
    }
    const params = new URLSearchParams({
        content: content,
        component: component,
        max_incorrect: maxIncorrect
    });
    if (grades.length) {
        params.append("grades", grades.join(","));
    }
    window.location.href = `review.html?mode=${Constants.reviewModeUrlParam.CHALLENGE}&${params.toString()}`;
}
init();
//# sourceMappingURL=challenge.js.map
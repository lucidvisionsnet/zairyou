/** This code pairs with the content in challenge.html. */

import * as Constants from "./constants.js";
import * as StatusBar from "./statusBar.js";
import * as Types     from "./types.js";

const staticPageElements = {
  contentSelect: document.getElementById("challenge-content") as HTMLSelectElement,
  gradeSelection: document.getElementById("grade-selection") as HTMLFieldSetElement,
  isSpecificElement: document.getElementById("challenge-content") as HTMLSelectElement,
  contentElement: document.getElementById("challenge-content") as HTMLSelectElement,
  componentElement: document.getElementById("challenge-component") as HTMLSelectElement,
  maxIncorrectElement: document.getElementById("max-incorrect") as HTMLInputElement,
  startButton: document.getElementById("btn-start-kanji-challenge") as HTMLButtonElement,

  strokeSubset: document.getElementById("stroke-subset") as HTMLSelectElement,
  strokeRandomize: document.getElementById("stroke-randomize") as HTMLInputElement,
  startStrokeReviewButton: document.getElementById("start-stroke-review-button") as HTMLButtonElement
};

function init () {
  for (const [k, v] of Object.entries(staticPageElements)) {
    if (!v) {
      StatusBar.show_error(`Required page element ${k} was not found.`);
      return;
    }
  }

  attachEventListeners();
}

function attachEventListeners() {
  staticPageElements.contentSelect.addEventListener("change", () => toggleGradeSelection());
  staticPageElements.startButton.addEventListener("click", () => startChallenge());
  staticPageElements.startStrokeReviewButton.addEventListener("click", () => startStrokeReview());
}

function toggleGradeSelection() {
  const isSpecific = staticPageElements.isSpecificElement.value === "specific-grades";
  staticPageElements.gradeSelection.style.display = isSpecific ? "block" : "none";
}

async function startChallenge() {
  const content = staticPageElements.contentElement.value;
  const component = staticPageElements.componentElement.value;
  const maxIncorrect = staticPageElements.maxIncorrectElement.value;

  let grades: Array<string> = [];
  if (content === "specific-grades") {
    grades = Array.from<HTMLInputElement>(document.querySelectorAll("#grade-selection input:checked"))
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

async function startStrokeReview() {
  const config = new Types.StrokeReviewConfig({
    subset: staticPageElements.strokeSubset.value as Types.StrokeReviewSubset,
    randomize: staticPageElements.strokeRandomize.checked,
  });
  const params = config.toURLSearchParams();
  window.location.href = `stroke_review.html?${params.toString()}`;
}

init();

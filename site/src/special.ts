/** This code pairs with the content in challenge.html. */

import * as Constants from "./constants.js";
import * as Database  from "./database.js";
import * as Loader    from "./loader.js";
import * as StatusBar from "./statusBar.js";

const staticPageElements = {
  contentSelect: document.getElementById("challenge-content") as HTMLSelectElement,
  groupSelection: document.getElementById("group-selection") as HTMLFieldSetElement,
  isSpecificElement: document.getElementById("challenge-content") as HTMLSelectElement,
  contentElement: document.getElementById("challenge-content") as HTMLSelectElement,
  componentElement: document.getElementById("challenge-component") as HTMLSelectElement,
  challengeLimitIncorrectElement: document.getElementById("challenge-limit-incorrect") as HTMLInputElement,
  maxIncorrectElement: document.getElementById("max-incorrect") as HTMLInputElement,
  startButton: document.getElementById("btn-start-kanji-challenge") as HTMLButtonElement,

  practiceContentElement: document.getElementById("practice-content") as HTMLSelectElement,
  practiceRandomizeElement: document.getElementById("practice-randomize") as HTMLInputElement,
  startHandwritingPracticeButtonElement: document.getElementById("btn-start-handwriting-practice") as HTMLDivElement,

  handwritingContentElement: document.getElementById("handwriting-content") as HTMLSelectElement,
  handwritingGroupSelectionElement: document.getElementById("handwriting-group-selection") as HTMLFieldSetElement,
  handwritingDisplaySecondsElement: document.getElementById("handwriting-display-seconds") as HTMLInputElement,
  handwritingTogglePeekElement: document.getElementById("handwriting-toggle-peek") as HTMLInputElement,
  handwritingLimitIncorrectElement: document.getElementById("handwriting-limit-incorrect") as HTMLInputElement,
  handwritingMaxIncorrectElement: document.getElementById("handwriting-max-incorrect") as HTMLInputElement,
  startHandwritingTestButtonElement: document.getElementById("btn-start-handwriting-test") as HTMLDivElement,
};

async function init(): Promise<void> {
  for (const [k, v] of Object.entries(staticPageElements)) {
    if (!v) {
      StatusBar.show_error(`Required page element ${k} was not found.`);
      return;
    }
  }

  attachEventListeners();

  try {
    const db = await Loader.initDatabase();
    const userKanjiStates = await Database.getAllUserKanjiStates(db);

    const hasUnderway = userKanjiStates.some(
      (state) => state.intervalId > Constants.interval.NEW &&
                 state.intervalId < Constants.interval.COMPLETE
    );
    const hasCompleted = userKanjiStates.some(
      (state) => state.intervalId === Constants.interval.COMPLETE ||
                 state.intervalId === Constants.interval.SUSPENDED
    );

    updateSubsetOptions(staticPageElements.contentSelect, hasUnderway, hasCompleted);
    updateSubsetOptions(staticPageElements.practiceContentElement, hasUnderway, hasCompleted);
    updateSubsetOptions(staticPageElements.handwritingContentElement, hasUnderway, hasCompleted);
  } catch (err) {
    StatusBar.show_error(`Failed to check kanji subset availability: ${err}`);
  }

  toggleGroupSelection();
  toggleHandwritingGroupSelection();
  staticPageElements.maxIncorrectElement.disabled = !staticPageElements.challengeLimitIncorrectElement.checked;
  staticPageElements.handwritingMaxIncorrectElement.disabled = !staticPageElements.handwritingLimitIncorrectElement.checked;
}

function attachEventListeners() {
  staticPageElements.contentSelect.addEventListener("change", () => toggleGroupSelection());
  staticPageElements.groupSelection.addEventListener("change", () => {
    updateStartButtonState(
      staticPageElements.contentSelect,
      staticPageElements.groupSelection,
      staticPageElements.startButton
    );
  });
  staticPageElements.challengeLimitIncorrectElement.addEventListener("change", () => {
    staticPageElements.maxIncorrectElement.disabled = !staticPageElements.challengeLimitIncorrectElement.checked;
  });
  staticPageElements.startButton.addEventListener("click", () => startChallenge());
  staticPageElements.startHandwritingPracticeButtonElement.addEventListener("click", () => startHandwritingPractice());
  staticPageElements.handwritingContentElement.addEventListener("change", () => toggleHandwritingGroupSelection());
  staticPageElements.handwritingGroupSelectionElement.addEventListener("change", () => {
    updateStartButtonState(
      staticPageElements.handwritingContentElement,
      staticPageElements.handwritingGroupSelectionElement,
      staticPageElements.startHandwritingTestButtonElement
    );
  });
  staticPageElements.handwritingLimitIncorrectElement.addEventListener("change", () => {
    staticPageElements.handwritingMaxIncorrectElement.disabled = !staticPageElements.handwritingLimitIncorrectElement.checked;
  });
  staticPageElements.startHandwritingTestButtonElement.addEventListener("click", () => startHandwritingTest());
}

/**
 * Disables unavailable underway/completed subset options in `selectElement`.
 * If the currently selected option becomes disabled, falls back to "completed"
 * when available, or "all" otherwise.
 *
 * @param {HTMLSelectElement} selectElement - Subset dropdown to update.
 * @param {boolean} hasUnderway - Whether the user has any underway kanji.
 * @param {boolean} hasCompleted - Whether the user has any completed or suspended kanji.
 */
function updateSubsetOptions(
  selectElement: HTMLSelectElement,
  hasUnderway: boolean,
  hasCompleted: boolean
): void {
  for (const optionElement of Array.from(selectElement.options)) {
    if (optionElement.value === "underway") {
      optionElement.disabled = !hasUnderway;
    } else if (optionElement.value === "completed") {
      optionElement.disabled = !hasCompleted;
    } else if (optionElement.value === "underway_completed") {
      optionElement.disabled = !hasUnderway && !hasCompleted;
    }
  }

  const selectedOptionElement = selectElement.options[selectElement.selectedIndex];
  if (selectedOptionElement?.disabled) {
    selectElement.value = hasCompleted ? "completed" : "all";
  }
}

/**
 * Toggles the disabled state on a Pico `role="button"` element.
 *
 * @param {HTMLElement} buttonElement - The `role="button"` element to update.
 * @param {boolean} disabled - Whether the button should be disabled.
 */
function setRoleButtonDisabled(buttonElement: HTMLElement, disabled: boolean): void {
  if (disabled) {
    buttonElement.setAttribute("disabled", "");
    buttonElement.setAttribute("aria-disabled", "true");
  } else {
    buttonElement.removeAttribute("disabled");
    buttonElement.removeAttribute("aria-disabled");
  }
}

/**
 * Disables `startButtonElement` when "specific-groups" is selected and no
 * group checkboxes are checked in `groupSelectionElement`.
 *
 * @param {HTMLSelectElement} selectElement - Subset dropdown for the mode.
 * @param {HTMLFieldSetElement} groupSelectionElement - Group checkboxes fieldset.
 * @param {HTMLElement} startButtonElement - Start `role="button"` element.
 */
function updateStartButtonState(
  selectElement: HTMLSelectElement,
  groupSelectionElement: HTMLFieldSetElement,
  startButtonElement: HTMLElement
): void {
  const isSpecific = selectElement.value === "specific-groups";
  const hasSelectedGroup = groupSelectionElement.querySelector("input:checked") !== null;
  setRoleButtonDisabled(startButtonElement, isSpecific && !hasSelectedGroup);
}

function toggleGroupSelection() {
  const isSpecific = staticPageElements.isSpecificElement.value === "specific-groups";
  staticPageElements.groupSelection.style.display = isSpecific ? "block" : "none";
  updateStartButtonState(
    staticPageElements.contentSelect,
    staticPageElements.groupSelection,
    staticPageElements.startButton
  );
}

/** Shows or hides the curriculum group selector for the handwriting test. */
function toggleHandwritingGroupSelection() {
  const isSpecific = staticPageElements.handwritingContentElement.value === "specific-groups";
  staticPageElements.handwritingGroupSelectionElement.style.display = isSpecific ? "block" : "none";
  updateStartButtonState(
    staticPageElements.handwritingContentElement,
    staticPageElements.handwritingGroupSelectionElement,
    staticPageElements.startHandwritingTestButtonElement
  );
}

async function startChallenge() {
  const content = staticPageElements.contentElement.value;
  const component = staticPageElements.componentElement.value;
  const maxIncorrect = staticPageElements.maxIncorrectElement.value;

  let groups: Array<string> = [];
  if (content === "specific-groups") {
    groups = Array.from<HTMLInputElement>(document.querySelectorAll("#group-selection input:checked"))
                  .map(cb => cb.value);
    if (groups.length === 0) {
      return;
    }
  }

  const params = new URLSearchParams({
    content: content,
    component: component,
  });

  if (staticPageElements.challengeLimitIncorrectElement.checked) {
    params.set("max_incorrect", maxIncorrect);
  }

  if (groups.length) {
    params.append("groups", groups.join(","));
  }

  window.location.href = `review.html?mode=${Constants.reviewModeUrlParam.CHALLENGE}&${params.toString()}`;
}

/** Navigates to `handwriting_test.html` in practice mode with the configured parameters. */
function startHandwritingPractice() {
  const params = new URLSearchParams({
    mode: Constants.handwritingModeUrlParam.PRACTICE,
    content: staticPageElements.practiceContentElement.value,
    randomize: String(staticPageElements.practiceRandomizeElement.checked),
  });
  window.location.href = `handwriting_test.html?${params.toString()}`;
}

/** Navigates to `handwriting_test.html` with the configured query parameters. */
function startHandwritingTest() {
  const content = staticPageElements.handwritingContentElement.value;
  const displaySeconds = staticPageElements.handwritingDisplaySecondsElement.value;
  const togglePeek = staticPageElements.handwritingTogglePeekElement.checked;
  const maxIncorrect = staticPageElements.handwritingMaxIncorrectElement.value;

  let groups: Array<string> = [];
  if (content === "specific-groups") {
    groups = Array.from<HTMLInputElement>(
      document.querySelectorAll("#handwriting-group-selection input:checked")
    ).map(cb => cb.value);
    if (groups.length === 0) {
      return;
    }
  }

  const params = new URLSearchParams({
    content,
    display_seconds: displaySeconds,
    toggle_peek: String(togglePeek),
  });

  if (staticPageElements.handwritingLimitIncorrectElement.checked) {
    params.set("max_incorrect", maxIncorrect);
  }

  if (groups.length > 0) {
    params.set("groups", groups.join(","));
  }

  window.location.href = `handwriting_test.html?${params.toString()}`;
}

init();

/*
 * This script handles content on review.html.
 *
 * `Review` is a state machine with discrete states in `State`.
 *
 * In review mode, we populate a queue with items that are available for review
 * right now, determined by comparing the item's `available_at` property with
 * the current time. Once the user has accepted the grading provided for all
 * user answers given in review, the review is finished, and we navigate away.
 *
 * In learning mode, we assume the user has come from the Learn feature, and the
 * items to "review" are provided to us as parameters encoded in the URL. This
 * mode has two phases: study and review. In study, we present items in the
 * queue in order to the user, and the user advances through the items at their
 * leisure. After the user has advanced through all items, we switch to the
 * review phase which is similar to review mode except some features are
 * limited (ex: the user cannot override an answer) and the user must eventually
 * answer all prompts correctly to complete the review.
 *
 * In all forms of review, the user provides an answer, we determine its
 * correctness, and then the user has a chance to inspect additional item
 * information before accepting the grading.
 */
import * as Constants from "./constants.js";
import * as Database from "./database.js";
import * as Types from "./types.js";
import * as wanakana from "wanakana";
const State = {
    LEARN_STATE_STUDY_PHASE: 0,
    LEARN_STATE_REVIEW_PHASE: 1,
    REVIEW_STATE: 2,
    CHALLENGE_STATE: 3,
    UNKNOWN: 4,
};
class ComponentState {
    correct = false;
    accepted = false;
}
;
class ReviewState {
    meaning = new ComponentState();
    reading = new ComponentState();
    suspended = false;
}
;
let db = null;
/** Holds items to review. */
let queue = [];
/** The item we are currently presenting to the user. */
let currentItem = null;
/** Tracks whether we are in answer-not-yet-graded or answer-graded state. */
let currentItemIsGraded = false;
/** If true, additional item information is rendered. */
let showItemInfo = false;
/** A `PromptedComponent` tracking which component we're asking for. */
let currentComponent = "reading";
/** A `State` value representing the current state of the state machine. */
let state = State.UNKNOWN;
/**
 * The index into our queue, used only when in the study phase of the learning
 * mode.
 */
let learnStateStudyIndex = 0;
/**
 * Whether to repopulate the batch using the batch cache when the user
 * suspends items in the queue.
 */
let repopulateBatch = true;
/**
 * A list of additional items that can be added to the queue in the event the
 * user suspends an item. This is only used in the learning state.
 */
let learnBatchCache = [];
/** This tracks the review state of items. kanji_literal -> review_state. */
let reviewStates = {};
/**
 * All kanji from the backing database; we'll need this to look up readings,
 * meanings, etc. We keep the entire collection around in case the user
 * suspends many items, causing us to frequently repopulate our queue.
 */
let allKanji = new Map();
/** The entire collection of radicals. Used when providing info about an item. */
let radicals = [];
/**
 * The number of times a user can accept an incorrect answer in challenge mode
 * before the session is ended.
 */
let challengeMissesRemaining = 0;
async function init() {
    const reviewCard = document.getElementById("review-card");
    const suspendButton = document.getElementById("btn-suspend");
    if (!reviewCard || !suspendButton) {
        console.error("Couldn't get a handle to one or more required UI elements.");
        return;
    }
    db = await Database.init();
    await loadFullKanjiData();
    await loadRadicalData();
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");
    if (mode === Constants.reviewModeUrlParam.LEARN) {
        state = State.LEARN_STATE_STUDY_PHASE;
    }
    else if (mode === Constants.reviewModeUrlParam.LEARN_CUSTOM) {
        state = State.LEARN_STATE_STUDY_PHASE;
        repopulateBatch = false;
    }
    else if (mode === Constants.reviewModeUrlParam.CHALLENGE) {
        state = State.CHALLENGE_STATE;
    }
    else {
        state = State.REVIEW_STATE;
    }
    if (state === State.REVIEW_STATE) {
        queue = await loadDueItems();
    }
    else if (state === State.LEARN_STATE_STUDY_PHASE) {
        showItemInfo = true;
        await loadLearnBatch();
    }
    else if (state === State.CHALLENGE_STATE) {
        await loadChallengeBatch();
        challengeMissesRemaining = Number(params.get("max_incorrect")) - 1;
        suspendButton.style.display = "none";
    }
    else {
        console.error(`review: invalid state: ${state}`);
    }
    if (queue.length === 0) {
        reviewCard.innerHTML =
            "<p>No items to review at this time.</p>";
        return;
    }
    attachEventListeners();
    showCurrentItem();
}
async function loadFullKanjiData() {
    const kanjiList = await getAllKanji();
    allKanji = new Map(kanjiList.map(k => [k.literal, k]));
}
function getAllKanji() {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error("Database is not initialized."));
            return;
        }
        const tx = Database.getTransaction(db, ["kanji"]);
        const req = tx.objectStore("kanji").getAll();
        req.onsuccess = () => resolve(req.result);
    });
}
async function loadRadicalData() {
    const radicals_list = await getAllRadicals();
    radicals = radicals_list.sort((a, b) => a.number - b.number);
}
function getAllRadicals() {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error("Database is not initialized."));
            return;
        }
        const tx = Database.getTransaction(db, ["radicals"]);
        const req = tx.objectStore("radicals").getAll();
        req.onsuccess = () => resolve(req.result);
    });
}
function attachEventListeners() {
    const suspendButton = document.getElementById("btn-suspend");
    const overrideButton = document.getElementById("btn-override");
    const showInfoButton = document.getElementById("btn-show-info");
    const submitButton = document.getElementById("btn-submit");
    if (!suspendButton || !overrideButton) {
        throw new Error("Couldn't get a handle to one or more required UI elements.");
    }
    suspendButton.addEventListener("click", () => toggleSuspend());
    overrideButton.addEventListener("click", () => {
        if ((state === State.REVIEW_STATE || state === State.CHALLENGE_STATE)
            && currentItemIsGraded) {
            toggleOverride();
        }
    });
    showInfoButton.addEventListener("click", () => toggleItemInfo());
    submitButton.addEventListener("click", () => handleSubmitOrContinue());
    // Have to attach to `document`, not the user-facing `input`, here because
    // we disable that `input` when presenting the answer correctness. Disabling
    // stops the `keydown` event from triggering on the `input`.
    document.addEventListener("keydown", (e) => {
        // @todo(orphen): Figure out a cleaner way to avoid reacting when an
        // input has focus.
        const userMeaningsInput = document.getElementById("user-meanings-input");
        const userHintInput = document.getElementById("user-help-input");
        if ((userMeaningsInput && userMeaningsInput === document.activeElement) ||
            (userHintInput && userHintInput === document.activeElement)) {
            return;
        }
        if (e.key === "Enter") {
            e.preventDefault();
            handleSubmitOrContinue();
        }
        else if (e.key.toLowerCase() === "o" &&
            (state === State.REVIEW_STATE || state === State.CHALLENGE_STATE)
            && currentItemIsGraded) {
            toggleOverride();
        }
        else if (e.key.toLowerCase() === "s" &&
            (state === State.LEARN_STATE_STUDY_PHASE || currentItemIsGraded)) {
            e.preventDefault();
            toggleSuspend();
        }
        else if (e.key.toLowerCase() === "i" && currentItemIsGraded) {
            toggleItemInfo();
        }
    });
}
async function handleSubmitOrContinue() {
    if (!db || !currentItem) {
        throw new Error("Wanted to handle submit or continue but one or more required resource are null.");
    }
    if (state === State.LEARN_STATE_STUDY_PHASE) {
        const itemSuspended = reviewStates[currentItem.literal]?.suspended === true;
        if (itemSuspended) {
            // We need to adjust the queue. Save the state of the suspended item,
            // remove it from the queue.
            saveSuspendedResult(currentItem);
            queue.splice(learnStateStudyIndex, 1);
            // We mutated item states to track suspended state. Have to clean up our
            // tracking artifacts.
            delete reviewStates[currentItem.literal];
            if (repopulateBatch) {
                // Try to replace the suspended item in the queue with a new item.
                if (!learnBatchCache.length) {
                    const curriculum = await Database.getCurriculum(db);
                    const userKanjiList = await Database.getAllUserKanjiStates(db);
                    const userMap = new Map(userKanjiList.map(u => [u.literal, u]));
                    const batchSize = 5;
                    learnBatchCache = Database.getRecommendedBatch(curriculum, userMap, batchSize, queue);
                }
                const newItem = learnBatchCache.shift();
                if (newItem) {
                    queue.push(newItem);
                }
            }
            else if (queue.length === 0) {
                // @todo(orphen): Consolidate exit handling.
                window.location.href = "index.html";
                return;
            }
        }
        else {
            learnStateStudyIndex++;
        }
        if (learnStateStudyIndex >= queue.length) {
            state = State.LEARN_STATE_REVIEW_PHASE;
            resetForNextItem();
        }
        showCurrentItem();
    }
    else if (!currentItemIsGraded && reviewStates[currentItem.literal]?.suspended !== true) {
        await submitAnswer();
    }
    else {
        advance();
    }
}
async function submitAnswer() {
    const input = document.getElementById("answer-input");
    const submit = document.getElementById("btn-submit");
    const overrideButton = document.getElementById("btn-override");
    const showInfoButton = document.getElementById("btn-show-info");
    if (!input || !submit || !overrideButton || !showInfoButton) {
        throw new Error("Couldn't get a handle to one or more required UI elements.");
    }
    if (!currentItem) {
        throw new Error("Wanted to submit answer but current item is null.");
    }
    const userAnswer = input.value.trim();
    if (!userAnswer)
        return;
    const correctAnswer = await getCorrectAnswer();
    // @todo(orphen): Give user a chance to correct impossible readings, such
    // as characters that are not kana, as such input is likely an accident.
    const isCorrect = compareAnswer(userAnswer, correctAnswer);
    const itemKey = currentItem.literal;
    if (!reviewStates[itemKey]) {
        reviewStates[itemKey] = new ReviewState();
    }
    reviewStates[itemKey][currentComponent] = {
        correct: isCorrect,
        accepted: false,
    };
    input.classList.remove("correct", "incorrect");
    input.classList.add(isCorrect ? "correct" : "incorrect");
    input.disabled = true;
    if (state === State.LEARN_STATE_STUDY_PHASE || state === State.LEARN_STATE_REVIEW_PHASE) {
        showInfoButton.classList.remove("disabled");
    }
    else {
        overrideButton.classList.remove("disabled");
        showInfoButton.classList.remove("disabled");
    }
    // If the user was showing item info before submitting their answer, the
    // item info display will be for a different state than we are now in.
    // Simply hide the item info.
    showItemInfo = false;
    renderItemInfo();
    currentItemIsGraded = true;
    submit.textContent = "continue";
}
async function toggleSuspend() {
    if (!currentItem) {
        console.error("review: tried to suspend an item, but there is no current item");
        return;
    }
    if (state === State.CHALLENGE_STATE) {
        return;
    }
    const itemKey = currentItem.literal;
    if (!reviewStates[itemKey]) {
        const rs = new ReviewState();
        rs.suspended = true;
        reviewStates[itemKey] = rs;
    }
    else {
        reviewStates[itemKey].suspended = !reviewStates[itemKey].suspended;
    }
    const suspendButton = document.getElementById("btn-suspend");
    const answerInput = document.getElementById("answer-input");
    if (!suspendButton || !answerInput) {
        throw new Error("Couldn't get a handle to one or more required UI elements.");
    }
    if (reviewStates[itemKey].suspended) {
        suspendButton.innerHTML = "unsuspend";
        suspendButton.classList.add("suspended");
        answerInput.classList.add("suspended");
    }
    else {
        suspendButton.innerHTML = "suspend";
        suspendButton.classList.remove("suspended");
        answerInput.classList.remove("suspended");
    }
}
function toggleOverride() {
    if (!currentItemIsGraded) {
        return;
    }
    if (!currentItem) {
        throw new Error("Current item is null.");
    }
    if (reviewStates[currentItem.literal]?.suspended) {
        return;
    }
    const input = document.getElementById("answer-input");
    if (!input) {
        throw new Error("Couldn't get a handle to a required UI element.");
    }
    const itemKey = currentItem.literal;
    const component = currentComponent;
    const reviewState = reviewStates[itemKey];
    if (!reviewState) {
        throw new Error(`No review state for kanji ${itemKey}.`);
    }
    const reviewComponent = reviewState[component];
    reviewComponent.correct = !reviewComponent.correct;
    input.classList.remove("correct", "incorrect");
    input.classList.add(reviewComponent.correct ? "correct" : "incorrect");
}
function toggleItemInfo() {
    showItemInfo = !showItemInfo;
    renderItemInfo();
}
async function renderItemInfo() {
    if (!db || !currentItem) {
        throw new Error("One or more required resources are not initialized.");
        return;
    }
    let infoContainer = document.getElementById("item-info");
    if (!infoContainer) {
        throw new Error("Couldn't get a handle to a required UI element.");
    }
    if (!showItemInfo) {
        infoContainer.style.display = "none";
        return;
    }
    let userState = await Database.getUserStateForItem(db, currentItem.literal);
    const fullKanjiData = allKanji.get(currentItem.literal);
    if (!fullKanjiData) {
        throw new Error(`No kanji data for ${currentItem.literal}.`);
    }
    const radical = radicals[fullKanjiData.radical - 1];
    if (!radical) {
        throw new Error(`No radical corresponding to radical number ${fullKanjiData.radical - 1}.`);
    }
    let radicalString = `${radical.glyph}`;
    if (radical.variants.length) {
        radicalString += ` (${radical.variants.map(v => v.glyph).join(", ")})`;
    }
    radicalString += ` (${radical.meanings.join(", ")})`;
    let elements = `
    <p><strong>Elements:</strong> ${fullKanjiData.elements.join(", ")}</p>
  `;
    let readings = `
    <p><strong>Onyomi:</strong> ${(fullKanjiData.onyomi || []).join(", ")}</p>
    <p><strong>Kunyomi:</strong> ${(fullKanjiData.kunyomi || []).join(", ")}</p>
  `;
    let meanings = `
    <p><strong>Meanings:</strong> ${fullKanjiData.meanings.join(", ")}</p>
  `;
    const userMeanings = `
    <div class="user-section">
      <strong>User Meanings</strong>
      <input type="text" id="user-meanings-input" value="${userState.userMeanings}"
             placeholder="(add comma-separated meanings here)">
    </div>
  `;
    const radicalHtml = `<p><strong>Radical:</strong> ${radicalString}</p>`;
    const svg = await Database.getStrokeDiagramFor(db, currentItem.literal);
    const svgHtml = `
    <p><strong>Stroke Diagram:</strong></p>
    <div class="stroke-diagram">
      ${svg}
    </div>
  `;
    const userHint = `
    <div class="user-section">
      <strong>User Hint</strong>
      <input type="text" id="user-hint-input" value="${userState.userHint}"
             placeholder="(add your own hint here)">
    </div>
  `;
    let html = "";
    // The branch order here is important. Checking if the item is graded must
    // come after we check if we are in the learning phase but before we check
    // if we are testing for a specific component.
    if (state === State.LEARN_STATE_STUDY_PHASE) {
        html += meanings;
        html += userMeanings;
        html += readings;
        html += radicalHtml;
        html += elements;
        html += svgHtml;
        html += userHint;
    }
    else if (!currentItemIsGraded) {
        html += elements;
        html += userHint;
    }
    else if (currentComponent === "reading") {
        html += readings;
        html += radicalHtml;
        html += elements;
        html += svgHtml;
        html += userHint;
    }
    else {
        html += meanings;
        html += userMeanings;
        html += radicalHtml;
        html += elements;
        html += svgHtml;
        html += userHint;
    }
    infoContainer.innerHTML = html;
    infoContainer.style.display = "block";
    configureUserDataAutosave();
}
function configureUserDataAutosave() {
    if (!db) {
        throw new Error("Database is not initialized.");
    }
    const userMeaningsInput = document.getElementById("user-meanings-input");
    if (userMeaningsInput) {
        userMeaningsInput.addEventListener("blur", async () => {
            if (!db || !currentItem) {
                console.error("Cannot save user meanings input when db or current item are null.");
                return;
            }
            const newMeanings = userMeaningsInput.value.trim();
            let userState = await Database.getUserStateForItem(db, currentItem.literal);
            const tx = Database.getTransaction(db, ["userKanji"], "readwrite");
            const store = tx.objectStore("userKanji");
            const newState = new Types.KanjiState(currentItem.literal, { ...userState, userMeanings: newMeanings });
            store.put(newState);
            await new Promise((resolve, reject) => {
                tx.oncomplete = () => { resolve(); };
                tx.onerror = () => {
                    console.error(`error when saving user meanings: ${tx.error}`);
                    reject(tx.error);
                };
            });
        });
    }
    const userHintInput = document.getElementById("user-hint-input");
    if (userHintInput) {
        userHintInput.addEventListener("blur", async () => {
            if (!db || !currentItem) {
                console.error("Cannot save user hint input when db or current item are null.");
                return;
            }
            const newHint = userHintInput.value.trim();
            let userState = await Database.getUserStateForItem(db, currentItem.literal);
            const tx = Database.getTransaction(db, ["userKanji"], "readwrite");
            const store = tx.objectStore("userKanji");
            const newState = new Types.KanjiState(currentItem.literal, { ...userState, userHint: newHint });
            store.put(newState);
            await new Promise((resolve, reject) => {
                tx.oncomplete = () => { resolve(); };
                tx.onerror = () => {
                    console.error(`error when saving user hint: ${tx.error}`);
                    reject(tx.error);
                };
            });
        });
    }
}
function advance() {
    if (!currentItem) {
        throw new Error("Wanted to advance, but current item is null.");
    }
    const itemKey = currentItem.literal;
    const reviewState = reviewStates[itemKey];
    if (!reviewState) {
        throw new Error("Wanted to advance, but current item has no state.");
    }
    const itemSuspended = reviewState.suspended === true;
    if (!currentItemIsGraded && !itemSuspended) {
        return;
    }
    if (itemSuspended) {
        // No special logic.
    }
    else if (state === State.LEARN_STATE_STUDY_PHASE || state === State.LEARN_STATE_REVIEW_PHASE) {
        // When learning, only mark an answer as accepted if the answer was
        // correct. In other words, require the user to get the answer correct.
        const component = reviewState[currentComponent];
        if (component.correct) {
            component.accepted = true;
        }
    }
    else {
        const component = reviewState[currentComponent];
        component.accepted = true;
    }
    if (state === State.CHALLENGE_STATE) {
        // @todo(orphen): Consolidate exit routine with the exit handling below,
        // likely by addressing the todo about not calling `getNextItem` to
        // check if we should finish.
        const component = reviewState[currentComponent];
        if (!component.correct) {
            challengeMissesRemaining -= 1;
            if (challengeMissesRemaining < 0) {
                // @todo(orphen): Implement a challenge results/statistics page?
                window.location.href = "index.html";
                return;
            }
        }
        // Don't touch any user progress when in challenge mode.
    }
    else if (itemSuspended) {
        saveSuspendedResult(currentItem);
    }
    else if (reviewState.reading?.accepted && reviewState.meaning?.accepted) {
        saveReviewResult(currentItem, reviewState);
    }
    // @perf(orphen): A bit inefficient to call this here. Track state globally
    // instead?
    if (getNextItem() === null) {
        window.location.href = "index.html";
        return;
    }
    resetForNextItem();
    showCurrentItem();
}
async function saveSuspendedResult(item) {
    if (!db) {
        throw new Error("Database is not initialized.");
    }
    let userState = await Database.getUserStateForItem(db, item.literal);
    const tx = Database.getTransaction(db, ["userKanji"], "readwrite");
    const newState = new Types.KanjiState(item.literal, { ...userState, intervalId: Constants.interval.SUSPENDED });
    tx.objectStore("userKanji").put(newState);
    await new Promise(resolve => tx.oncomplete = resolve);
    await Database.updateUserStateLastUpdateTime(db);
}
async function saveReviewResult(item, result) {
    if (!db) {
        throw new Error("Database is not initialized.");
    }
    const now = new Date().toISOString();
    let userState = await Database.getUserStateForItem(db, item.literal);
    const wasCorrect = result.reading.correct && result.meaning.correct;
    const incorrectBehavior = await Database.getUserConfiguredIncorrectBehavior(db);
    let newInterval = userState.intervalId;
    if (wasCorrect) {
        newInterval = getNextInterval(userState.intervalId, now, userState.lastReviewed);
    }
    else {
        if (incorrectBehavior === "previous") {
            newInterval = Math.max(1, userState.intervalId - 1);
        }
        else {
            newInterval = Constants.interval.HOURS_6;
        }
    }
    const tx = Database.getTransaction(db, ["userKanji"], "readwrite");
    const newState = new Types.KanjiState(item.literal, {
        ...userState,
        intervalId: newInterval,
        lastReviewed: now,
        availableAt: getNextAvailableAt(newInterval, now)
    });
    tx.objectStore("userKanji").put(newState);
    await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(new Error("transaction aborted"));
    });
    await Database.updateUserStateLastUpdateTime(db);
}
/**
 * @param {Constants.IntervalValue} currentInterval - The interval to increment.
 * @param {string} now - The current time as a Date string.
 * @param {string | null} lastReviewed - The time the item corresponding to
 * `currentInterval` was last reviewed, as a date string.
 * @return {Constants.IntervalValue} The next interval. The maximal value is
 * `COMPLETE`, meaning that if you provide `SUSPENDED`, the return value will be
 * `COMPLETE`.
 */
function getNextInterval(currentInterval, now, lastReviewed) {
    if (currentInterval >= Constants.interval.MONTHS_2) {
        return Constants.interval.COMPLETE;
    }
    // @todo(orphen): Should also check the value of `currentInterval` just to
    // make sure we aren't going to return an invalid value.
    if (lastReviewed === null) {
        return (currentInterval + 1);
    }
    // Compute potential multi-interval credit.
    const startInstant = Temporal.Instant.from(lastReviewed);
    const endInstant = Temporal.Instant.from(now);
    let accumulatedDuration = endInstant.since(startInstant, { largestUnit: "hour" });
    // Keep this around for debugging's sake for now, until we build empirical
    // confidence with this function's implementation, introduce tests, etc.
    console.log(`previous interval: ${currentInterval}, ` +
        `time since last review: ${accumulatedDuration}`);
    let itemInterval = currentInterval;
    let candidateDuration = Constants.intervalDurations[itemInterval];
    if (!candidateDuration) {
        throw new Error(`Failed to get candidate duration corresponding to interval ${itemInterval}.`);
    }
    // While our accumulated duration is 0 or positive...
    while (Temporal.Duration.compare(accumulatedDuration, candidateDuration) >= 0) {
        itemInterval += 1;
        if (itemInterval > Constants.interval.MONTHS_2) {
            itemInterval = Constants.interval.COMPLETE;
            break;
        }
        accumulatedDuration = accumulatedDuration.subtract(candidateDuration);
        candidateDuration = Constants.intervalDurations[itemInterval];
        if (!candidateDuration) {
            throw new Error(`Failed to get candidate duration corresponding to interval ${itemInterval}.`);
        }
    }
    console.log(`next interval: ${itemInterval}`);
    return itemInterval;
}
/**
 * @return {string | null} A date represented as an RFC 9557 string if the
 * received interval ID participates in schedule; null otherwise.
 */
function getNextAvailableAt(intervalId, fromTimeString) {
    if (intervalId == Constants.interval.COMPLETE ||
        intervalId == Constants.interval.SUSPENDED) {
        return null;
    }
    const duration = Constants.intervalDurations[intervalId];
    if (!duration) {
        console.error("review: interval out of range for duration lookup");
        return null;
    }
    // We intentionally do math on instants and not timezoned times because
    // Zairyou treats "one month" as 30 days.
    const fromInstant = Temporal.Instant.from(fromTimeString);
    const futureInstant = fromInstant.add(duration);
    return futureInstant.toString();
}
function resetForNextItem() {
    const input = document.getElementById("answer-input");
    const submit = document.getElementById("btn-submit");
    const info = document.getElementById("item-info");
    const override = document.getElementById("btn-override");
    const show = document.getElementById("btn-show-info");
    if (!input || !submit || !info || !override || !show) {
        console.error("Couldn't get a handle to one or more required UI elements.");
        return;
    }
    input.disabled = false;
    input.classList.remove("correct", "incorrect", "suspended");
    submit.textContent = "submit";
    currentItemIsGraded = false;
    showItemInfo = false;
    if (state !== State.CHALLENGE_STATE) {
        const suspendButton = document.getElementById("btn-suspend");
        if (!suspendButton) {
            console.error("Couldn't get a handle to a required UI element.");
            return;
        }
        suspendButton.style.display = "";
        suspendButton.innerHTML = "suspend";
        suspendButton.classList.remove("suspended");
    }
    override.style.display = "";
    show.style.display = "";
    info.style.display = "none";
}
async function getCorrectAnswer() {
    if (!db || !currentItem) {
        throw new Error("Required resources are not initialized.");
    }
    const kanjiData = allKanji.get(currentItem.literal);
    if (!kanjiData) {
        throw new Error(`No such data for kanji ${currentItem.literal}.`);
    }
    if (currentComponent === "reading") {
        const onyomi = (kanjiData.onyomi || []).map(r => wanakana.toHiragana(r));
        const kunyomi = (kanjiData.kunyomi || []).map(r => wanakana.toHiragana(r));
        return [...onyomi, ...kunyomi].join(",");
    }
    else {
        // @todo(orphen): Remove `allKanji` entirely and always look up item
        // state on demand? See comment immediately below.
        // Can't rely on `allKanji` because that state may be stale if the
        // user has added custom meanings to kanji during the review session.
        const userState = await Database.getUserStateForItem(db, currentItem.literal);
        let meanings = kanjiData.meanings;
        if (userState.userMeanings) {
            meanings = [...meanings, userState.userMeanings];
        }
        // Remove certain punctuation explicitly. Don't do a negative match on
        // English characters, since users may use characters from other character
        // sets in their custom meanings.
        meanings = meanings.map(m => m.replace(/[.?]/g, ""));
        return meanings.join(",");
    }
}
function compareAnswer(userAnswer, correctAnswers) {
    if (!userAnswer || !correctAnswers) {
        return false;
    }
    const userAnswerLower = userAnswer.toLowerCase().trim();
    const possibilities = correctAnswers.toLowerCase()
        .split(",")
        .map(a => a.trim())
        .filter(a => a.length > 0);
    return possibilities.some(correct => userAnswerLower === correct);
}
async function loadDueItems() {
    if (!db) {
        console.error("Database is not initialized.");
        return [];
    }
    const now = new Date().toISOString();
    const userKanji = await Database.getAllUserKanjiStates(db);
    return userKanji.filter(item => {
        if (!item.availableAt) {
            // An item in this state is likely suspended before having ever been
            // reviewed via SRS.
            return false;
        }
        let intervalOk = item.intervalId > Constants.interval.NEW &&
            item.intervalId !== Constants.interval.COMPLETE &&
            item.intervalId !== Constants.interval.SUSPENDED;
        return intervalOk && new Date(item.availableAt) <= new Date(now);
    });
}
async function loadLearnBatch() {
    if (!db) {
        console.error("Database is not initialized.");
        return;
    }
    const params = new URLSearchParams(window.location.search);
    const literalsParam = params.get("literals");
    if (!literalsParam) {
        console.error("review: want to load learn batch but received no literals param");
        queue = [];
        return;
    }
    const literals = literalsParam.split(",");
    const userKanjiStates = await Database.getAllUserKanjiStates(db);
    const userMap = new Map(userKanjiStates.map(item => [item.literal, item]));
    queue = literals.map(lit => {
        const existing = userMap.get(lit);
        return existing ||
            new Types.KanjiState(lit, { intervalId: Constants.interval.NEW });
    });
    // If the user suspends an item in Learn mode and then refreshes the page
    // with items to learn embedded in the URL, we will present those items
    // even though they are suspended. We need to remove such from the queue.
    queue = queue.filter(i => i.intervalId !== Constants.interval.SUSPENDED);
}
async function loadChallengeBatch() {
    if (!db || !allKanji) {
        console.error("One or more required resources are not initialized.");
        return;
    }
    const params = new URLSearchParams(window.location.search);
    const content = params.get("content");
    const components = params.get("component");
    const gradesStr = params.get("grades");
    const userKanji = await Database.getAllUserKanjiStates(db);
    const userMap = new Map(userKanji.map(item => [item.literal, item]));
    let literals = [];
    if (content === "all") {
        literals = Array.from(allKanji.keys());
    }
    else if (content === "learned") {
        literals = userKanji
            .filter(u => u.intervalId > Constants.interval.NEW &&
            u.intervalId < Constants.interval.COMPLETE)
            .map(u => u.literal);
    }
    else if (content === "specific-grades" && gradesStr) {
        const grades = gradesStr.split(",");
        const curriculum = await Database.getCurriculum(db);
        grades.forEach(groupKey => {
            if (curriculum[groupKey]) {
                literals = literals.concat(curriculum[groupKey]);
            }
            else {
                console.error(`review: invalid curriculum group key: ${groupKey}`);
            }
        });
    }
    else {
        console.error(`review: unexpected content state: ${content}`);
    }
    // Deduplicate the literals. We should never need to do this, but maybe the
    // end user provides their own curriculum or some other configuration that
    // results in duplicates.
    literals = [...new Set(literals)];
    queue = literals.map(lit => {
        const userState = userMap.get(lit) ||
            new Types.KanjiState(lit, { intervalId: Constants.interval.NEW });
        return userState;
    });
    // If the user is quizzing on a specific component, preset correct/accepted
    // to `true` for the component they are not quizzing on.
    if (components !== "both") {
        queue.forEach(item => {
            if (components === "reading") {
                const rs = new ReviewState();
                rs.meaning.correct = true;
                rs.meaning.accepted = true;
                reviewStates[item.literal] = rs;
            }
            else {
                const rs = new ReviewState();
                rs.reading.correct = true;
                rs.reading.accepted = true;
                reviewStates[item.literal] = rs;
            }
        });
    }
    console.log(`review: loaded challenge batch of ${queue.length} items`);
}
function getNextItem() {
    const incomplete = queue.filter(item => {
        const state = reviewStates[item.literal];
        const suspended = state?.suspended === true;
        const reading_done = state?.reading?.accepted === true;
        const meaning_done = state?.meaning?.accepted === true;
        return !(reading_done && meaning_done) && !suspended;
    });
    if (incomplete.length === 0)
        return null;
    const random_index = Math.floor(Math.random() * incomplete.length);
    // Shouldn't need the fallback `?? null`, but tsc does not realize that
    // index is always in bounds.
    return incomplete[random_index] ?? null;
}
function showCurrentItem() {
    if (state === State.LEARN_STATE_STUDY_PHASE) {
        const nextItem = queue[learnStateStudyIndex];
        if (!nextItem) {
            console.error("Learn state study index is out of queue bounds.");
            return;
        }
        currentItem = nextItem;
        const submitButton = document.getElementById("btn-submit");
        const suspendButton = document.getElementById("btn-suspend");
        const overrideButton = document.getElementById("btn-override");
        const infoButton = document.getElementById("btn-show-info");
        const kanjiDisplay = document.getElementById("kanji-display");
        const progressElement = document.getElementById("progress");
        const promptElement = document.getElementById("prompt");
        const answerInput = document.getElementById("answer-input");
        if (!submitButton || !suspendButton || !overrideButton || !infoButton ||
            !kanjiDisplay || !progressElement || !promptElement || !answerInput) {
            console.error("Failed to get a handle to one or more required UI elements.");
            return;
        }
        if (currentItem === null) {
            console.error("Wanted to show an item to the user, but currentItem is null.");
            return;
        }
        submitButton.textContent = "next";
        kanjiDisplay.textContent = currentItem.literal;
        progressElement.textContent = `Learning: ${learnStateStudyIndex + 1} / ${queue.length}`;
        suspendButton.innerHTML = "suspend";
        suspendButton.classList.remove("suspended");
        overrideButton.style.display = "none";
        infoButton.style.display = "none";
        promptElement.style.display = "none";
        answerInput.style.display = "none";
        renderItemInfo();
    }
    else {
        currentItem = getNextItem();
        if (!currentItem) {
            console.error("review: wanted to show next item but queue is empty");
            return;
        }
        const overrideButton = document.getElementById("btn-override");
        const kanjiDisplay = document.getElementById("kanji-display");
        const progressLabel = document.getElementById("progress");
        if (!overrideButton || !kanjiDisplay || !progressLabel) {
            console.error("Couldn't get a handle to one or more required UI elements.");
            return;
        }
        kanjiDisplay.textContent = currentItem.literal;
        overrideButton.classList.add("disabled");
        let status_verb = "";
        if (state === State.REVIEW_STATE) {
            status_verb = "Reviewed";
        }
        else if (state === State.CHALLENGE_STATE) {
            status_verb = "Completed";
        }
        else {
            status_verb = "Learned";
        }
        progressLabel.textContent = `${status_verb}: ${getCompletedCount()} / ${queue.length}`;
        if (state === State.CHALLENGE_STATE) {
            progressLabel.textContent += `; Misses remaining: ${challengeMissesRemaining}`;
        }
        // Show a component that the user has not already completed.
        const reading_done = reviewStates[currentItem.literal]?.reading?.accepted === true;
        const meaning_done = reviewStates[currentItem.literal]?.meaning?.accepted === true;
        if (!reading_done && !meaning_done) {
            currentComponent = Math.random() < 0.5 ? "reading" : "meaning";
        }
        else if (!reading_done) {
            currentComponent = "reading";
        }
        else if (!meaning_done) {
            currentComponent = "meaning";
        }
        else {
            // Should be unreachable.
            console.error("review: a review-complete item was still in the queue");
            advance();
            return;
        }
        showPrompt();
    }
}
function getCompletedCount() {
    return queue.filter(item => {
        const state = reviewStates[item.literal];
        return (state?.reading?.accepted && state?.meaning?.accepted) || state?.suspended;
    }).length;
}
function showPrompt() {
    const promptElement = document.getElementById("prompt");
    const input = document.getElementById("answer-input");
    if (!promptElement || !input) {
        console.error("Failed to get a handle to one or more required UI elements.");
        return;
    }
    promptElement.style.display = "";
    input.style.display = "";
    if (currentComponent === "reading") {
        promptElement.textContent = "Reading";
        input.placeholder = "読み方";
        wanakana.bind(input);
    }
    else {
        promptElement.textContent = "Meaning";
        input.placeholder = "meaning";
        try {
            wanakana.unbind(input);
        }
        catch (err) {
            // We'll get an error if we try to unbind on an elmement that we never
            // bound to. This can happen if we randomly select to quiz on meaning
            // before reading. It's fine to do nothing here.
        }
    }
    input.value = "";
    input.focus();
}
init();
//# sourceMappingURL=review.js.map
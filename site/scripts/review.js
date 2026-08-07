/**
 * This script handles content on review.html.
 *
 * There are two states (see the `State` type here): learning and review. These
 * states determine the features available to the user.
 *
 * In learn mode, we show the user all items in the learning queue sequentially
 * so the user can familiarize themselves with the items. If the user is
 * learning a recommended (curriculum-order) batch, the user can suspend items
 * they already know, and we will replace suspended items with the next
 * (curriculum-order) unlearned item if one exists. If the user is learning a
 * custom batch, we do not replace suspended items. Once the user has advanced
 * through the entire batch, we transition to review mode.
 *
 * In review mode, we alternate between prompting the user for an answer for
 * some component (see the `PromptedComponent` type here) and then grading the
 * user's answer and asking the user to confirm the grading. The review progress
 * per item is tracked in `ComponentState`. Depending on the configuration, the
 * user can override grading. This is useful if the user made a simple mistake.
 *
 * Static app configuration is stored in an instance of `Config` and more
 * dynamic app state is stored in an instance of `AppState`.
 *
 * To trace the code, read the type definitions and the globals first, then
 * proceed to `init`. Note that event handlers on the UI mutate state as well.
 */
// @design(orphen): I'm not fully satisfied with the current design. I
// experimented with mode-specific (learn, review, challenge) classes with
// state transition logic and a general state machine, but there was so much
// code reuse that shared code was branching on state (or--to abstract from
// specific state--function-specific configuration) so much that in the end
// keeping state awareness in the functions themselves was the most practical.
import * as Constants from "./constants.js";
import * as Database from "./database.js";
import * as Types from "./types.js";
import * as wanakana from "wanakana";
/** The review state of a (prompted) component for an item. */
class ComponentState {
    correct = false;
    accepted = false;
}
/** An item literal and its corresponding state in the learn/review queue. */
class ItemState {
    literal;
    meaning = new ComponentState();
    reading = new ComponentState();
    suspended = false;
    constructor(literal) {
        this.literal = literal;
    }
}
// The idea behind Config is that values in an instance rarely change throughout
// a review session. It's a loose distinction from AppState but seems useful.
class Config {
    allowAnswerOverride = false;
    allowSuspend = false;
    repopulateBatch = false;
    requireCorrectAnswer = false;
    saveReviewResult = false;
    constructor(props) {
        if (props) {
            Object.assign(this, props);
        }
    }
}
class LearningState {
    // An index into the item queue. This allows us to march through the queue
    // sequentially instead of the otherwise random selection done in reviews.
    studyIndex = 0;
    // A list of additional items that can be added to the queue in the event the
    // user suspends an item. This is only used in the learning state.
    batchCache = [];
}
class ReviewState {
    currentComponent = "reading";
    // If false, we're prompting the user for an answer. If true, we're confirming
    // a grading with the user.
    currentItemIsGraded = false;
    // If null, we're in regular review mode. If non-null, we're in a challenge
    // mode.
    // @todo(orphen): Disentangle this? That allows for optional unlimited misses.
    missesRemaining = null;
}
// The idea behind AppState is that values in an instance change throughout
// a review session. It's a loose distinction from Config but seems useful.
// Session data particular to a specific state (learning, review, etc.) is
// nested in a property with a name similar to the state to distinguish
// data unique to some state, so hopefully things like
//   `if (appState.state === "review") { appState.learning.[...] }`
// stands out to us (why are we touching learning state if current state is
// review?).
class AppState {
    showItemInfo = false;
    state = "review";
    // State specific to the "learning" state.
    learning = new LearningState();
    // State specific to the "review" state.
    review = new ReviewState();
    queue = [];
    currentItem = null;
}
let db = await Database.init();
let config = new Config();
let appState = new AppState();
/**
 * All kanji from the backing database; we'll need this to look up readings,
 * meanings, etc. We keep the entire collection around in case the user
 * suspends many items, causing us to frequently repopulate our queue.
 */
let allKanji = new Map();
/** The entire collection of radicals. Used when providing info about an item. */
let allRadicals = [];
const staticPageElements = {
    infoButton: document.getElementById("btn-show-info"),
    infoContainer: document.getElementById("item-info"),
    kanjiDisplay: document.getElementById("kanji-display"),
    overrideButton: document.getElementById("btn-override"),
    progressLabel: document.getElementById("progress"),
    promptElement: document.getElementById("prompt"),
    reviewCard: document.getElementById("review-card"),
    showInfoButton: document.getElementById("btn-show-info"),
    submitButton: document.getElementById("btn-submit"),
    suspendButton: document.getElementById("btn-suspend"),
    answerInput: document.getElementById("answer-input"),
};
async function init() {
    for (const [k, v] of Object.entries(staticPageElements)) {
        if (!v) {
            throw new Error(`Required page element ${k} was not found.`);
        }
    }
    allKanji = await loadFullKanjiData(db);
    allRadicals = await loadRadicalData(db);
    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");
    if (mode === Constants.reviewModeUrlParam.LEARN) {
        appState.state = "learn";
        appState.showItemInfo = true;
        appState.queue = await loadLearnBatch();
        config.allowSuspend = true;
        config.repopulateBatch = true;
        config.saveReviewResult = true;
    }
    else if (mode === Constants.reviewModeUrlParam.LEARN_CUSTOM) {
        appState.state = "learn";
        appState.showItemInfo = true;
        appState.queue = await loadLearnBatch();
        config.allowSuspend = true;
        config.saveReviewResult = true;
    }
    else if (mode === Constants.reviewModeUrlParam.CHALLENGE) {
        appState.state = "review";
        appState.queue = await loadChallengeBatch();
        config.allowAnswerOverride = true;
        appState.review.missesRemaining = Number(params.get("max_incorrect")) - 1;
    }
    else {
        // If you update logic here, confirm state/config parity with the transition
        // from learn to review near the end of `handleSubmitOrContinue`.
        appState.state = "review";
        appState.queue = await loadDueItems();
        setDefaultReviewConfiguration();
    }
    if (appState.queue.length === 0) {
        staticPageElements.reviewCard.innerHTML =
            "<p>No items to review at this time.</p>";
        return;
    }
    attachEventListeners();
    showCurrentItem();
}
function setDefaultReviewConfiguration() {
    config.allowAnswerOverride = true;
    config.allowSuspend = true;
    config.saveReviewResult = true;
}
async function loadFullKanjiData(db) {
    const kanjiList = await new Promise((resolve, reject) => {
        const tx = Database.getTransaction(db, ["kanji"]);
        const req = tx.objectStore("kanji").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = (e) => reject(e);
    });
    return new Map(kanjiList.map(k => [k.literal, k]));
}
async function loadRadicalData(db) {
    const radicalsList = await new Promise((resolve, reject) => {
        const tx = Database.getTransaction(db, ["radicals"]);
        const req = tx.objectStore("radicals").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = (e) => reject(e);
    });
    return radicalsList.sort((a, b) => a.number - b.number);
}
function attachEventListeners() {
    staticPageElements.suspendButton.addEventListener("click", () => toggleSuspend());
    staticPageElements.overrideButton.addEventListener("click", () => {
        if (appState.state === "review" && appState.review.currentItemIsGraded) {
            toggleOverride();
        }
    });
    staticPageElements.showInfoButton.addEventListener("click", () => toggleItemInfo());
    staticPageElements.submitButton.addEventListener("click", () => handleSubmitOrContinue());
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
        else if (e.key.toLowerCase() === "o") {
            if (appState.state === "review" && appState.review.currentItemIsGraded) {
                toggleOverride();
            }
        }
        else if (e.key.toLowerCase() === "s") {
            if (appState.state === "learn" || appState.review.currentItemIsGraded) {
                e.preventDefault();
                toggleSuspend();
            }
        }
        else if (e.key.toLowerCase() === "i") {
            if (appState.review.currentItemIsGraded) {
                toggleItemInfo();
            }
        }
    });
}
async function handleSubmitOrContinue() {
    if (!appState.currentItem) {
        throw new Error("Wanted to handle submit or continue but one or more required resources are null.");
    }
    if (appState.state === "learn") {
        if (appState.currentItem.suspended) {
            // We need to adjust the queue. Save the state of the suspended item,
            // remove it from the queue.
            saveSuspendedResult(appState.currentItem);
            appState.queue.splice(appState.learning.studyIndex, 1);
            if (config.repopulateBatch) {
                // Try to replace the suspended item in the queue with a new item.
                if (!appState.learning.batchCache.length) {
                    const curriculum = await Database.getCurriculum(db);
                    const userKanjiList = await Database.getAllUserKanjiStates(db);
                    const userMap = new Map(userKanjiList.map(u => [u.literal, u]));
                    const batchSize = 5;
                    const exclude = appState.queue.map(is => { return is.literal; });
                    const literalsCache = Database.getRecommendedBatch(curriculum, userMap, batchSize, exclude);
                    appState.learning.batchCache = literalsCache.map(l => { return new ItemState(l); });
                }
                const newItem = appState.learning.batchCache.shift();
                if (newItem) {
                    appState.queue.push(newItem);
                }
            }
            else if (appState.queue.length === 0) {
                // @todo(orphen): Consolidate exit handling.
                window.location.href = "index.html";
                return;
            }
        }
        else {
            appState.learning.studyIndex++;
        }
        if (appState.learning.studyIndex >= appState.queue.length) {
            // State transition
            appState.state = "review";
            config = new Config();
            setDefaultReviewConfiguration();
            // We require users to get answers exactly correct when coming from the
            // learning state.
            config.allowAnswerOverride = false;
            config.requireCorrectAnswer = true;
            resetForNextItem();
        }
        showCurrentItem();
    }
    else if (!appState.review.currentItemIsGraded && !appState.currentItem.suspended) {
        await submitAnswer();
    }
    else {
        advance();
    }
}
async function submitAnswer() {
    if (!appState.currentItem) {
        throw new Error("Wanted to submit answer but current item is null.");
    }
    const userAnswer = staticPageElements.answerInput.value.trim();
    if (!userAnswer)
        return;
    const correctAnswer = await getCorrectAnswer();
    // @todo(orphen): Give user a chance to correct impossible readings, such
    // as characters that are not kana, as such input is likely an accident.
    const isCorrect = compareAnswer(userAnswer, correctAnswer);
    appState.currentItem[appState.review.currentComponent] = {
        correct: isCorrect,
        accepted: false,
    };
    staticPageElements.answerInput.classList.remove("correct", "incorrect");
    staticPageElements.answerInput.classList.add(isCorrect ? "correct" : "incorrect");
    staticPageElements.answerInput.disabled = true;
    if (config.allowAnswerOverride) {
        staticPageElements.overrideButton.classList.remove("disabled");
    }
    staticPageElements.showInfoButton.classList.remove("disabled");
    // If the user was showing item info before submitting their answer, the
    // item info display will be for a different state than we are now in.
    // Simply hide the item info.
    appState.showItemInfo = false;
    renderItemInfo();
    appState.review.currentItemIsGraded = true;
    staticPageElements.submitButton.textContent = "continue";
}
async function toggleSuspend() {
    if (!config.allowSuspend) {
        return;
    }
    if (!appState.currentItem) {
        console.error("review: tried to suspend an item, but there is no current item");
        return;
    }
    appState.currentItem.suspended = !appState.currentItem.suspended;
    if (appState.currentItem.suspended) {
        staticPageElements.suspendButton.innerHTML = "unsuspend";
        staticPageElements.suspendButton.classList.add("suspended");
        staticPageElements.answerInput.classList.add("suspended");
    }
    else {
        staticPageElements.suspendButton.innerHTML = "suspend";
        staticPageElements.suspendButton.classList.remove("suspended");
        staticPageElements.answerInput.classList.remove("suspended");
    }
}
function toggleOverride() {
    if (!config.allowAnswerOverride) {
        return;
    }
    if (!appState.review.currentItemIsGraded) {
        return;
    }
    if (!appState.currentItem) {
        throw new Error("Current item is null.");
    }
    if (appState.currentItem.suspended) {
        return;
    }
    const component = appState.review.currentComponent;
    const reviewComponent = appState.currentItem[component];
    reviewComponent.correct = !reviewComponent.correct;
    staticPageElements.answerInput.classList.remove("correct", "incorrect");
    staticPageElements.answerInput.classList.add(reviewComponent.correct ? "correct" : "incorrect");
}
function toggleItemInfo() {
    appState.showItemInfo = !appState.showItemInfo;
    renderItemInfo();
}
async function renderItemInfo() {
    if (!appState.currentItem) {
        throw new Error("The current item is not initialized.");
    }
    if (!appState.showItemInfo) {
        staticPageElements.infoContainer.style.display = "none";
        return;
    }
    let userState = await Database.getUserStateForItem(db, appState.currentItem.literal);
    const fullKanjiData = allKanji.get(appState.currentItem.literal);
    if (!fullKanjiData) {
        throw new Error(`No kanji data for ${appState.currentItem.literal}.`);
    }
    const radical = allRadicals[fullKanjiData.radical - 1];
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
    const svg = await Database.getStrokeDiagramFor(db, appState.currentItem.literal);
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
    // come after we check if we are in the learn state but before we check
    // if we are testing for a specific component.
    if (appState.state === "learn") {
        html += meanings;
        html += userMeanings;
        html += readings;
        html += radicalHtml;
        html += elements;
        html += svgHtml;
        html += userHint;
    }
    else if (!appState.review.currentItemIsGraded) {
        html += elements;
        html += userHint;
    }
    else if (appState.review.currentComponent === "reading") {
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
    staticPageElements.infoContainer.innerHTML = html;
    staticPageElements.infoContainer.style.display = "block";
    configureUserDataAutosave();
}
function configureUserDataAutosave() {
    const userMeaningsInput = document.getElementById("user-meanings-input");
    if (userMeaningsInput) {
        userMeaningsInput.addEventListener("blur", async () => {
            if (!appState.currentItem) {
                console.error("Cannot save user meanings input when current item is null.");
                return;
            }
            const newMeanings = userMeaningsInput.value.trim();
            let userState = await Database.getUserStateForItem(db, appState.currentItem.literal);
            const tx = Database.getTransaction(db, ["userKanji"], "readwrite");
            const store = tx.objectStore("userKanji");
            const newState = new Types.KanjiState(appState.currentItem.literal, { ...userState, userMeanings: newMeanings });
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
            if (!appState.currentItem) {
                console.error("Cannot save user hint input when current item is null.");
                return;
            }
            const newHint = userHintInput.value.trim();
            let userState = await Database.getUserStateForItem(db, appState.currentItem.literal);
            const tx = Database.getTransaction(db, ["userKanji"], "readwrite");
            const store = tx.objectStore("userKanji");
            const newState = new Types.KanjiState(appState.currentItem.literal, { ...userState, userHint: newHint });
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
    if (!appState.currentItem) {
        throw new Error("Wanted to advance, but current item is null.");
    }
    const itemSuspended = appState.currentItem.suspended === true;
    if (!appState.review.currentItemIsGraded && !itemSuspended) {
        return;
    }
    if (itemSuspended) {
        // Intentionally do nothing.
    }
    else {
        const component = appState.currentItem[appState.review.currentComponent];
        if (config.requireCorrectAnswer) {
            if (component.correct) {
                component.accepted = true;
            }
        }
        else {
            component.accepted = true;
        }
    }
    if (appState.review.missesRemaining !== null) {
        // @todo(orphen): Consolidate exit routine with the exit handling below,
        // likely by addressing the todo about not calling `getNextItem` to
        // check if we should finish.
        const component = appState.currentItem[appState.review.currentComponent];
        if (!component.correct) {
            appState.review.missesRemaining -= 1;
            if (appState.review.missesRemaining < 0) {
                // @todo(orphen): Implement a challenge results/statistics page?
                window.location.href = "index.html";
                return;
            }
        }
        // `missesRemaining` implies we are in a custom review mode, like challenge
        // mode. Don't touch write progress to the database in this mode.
    }
    else if (itemSuspended) {
        saveSuspendedResult(appState.currentItem);
        const currentItemIndex = appState.queue.indexOf(appState.currentItem);
        appState.queue.splice(currentItemIndex, 1);
    }
    else if (appState.currentItem.reading.accepted && appState.currentItem.meaning.accepted) {
        saveReviewResult(appState.currentItem);
    }
    // @perf(orphen): Clumsy to call this here. Track done-state globally instead?
    if (getNextItem() === null) {
        window.location.href = "index.html";
        return;
    }
    resetForNextItem();
    showCurrentItem();
}
async function saveSuspendedResult(item) {
    let userState = await Database.getUserStateForItem(db, item.literal);
    const tx = Database.getTransaction(db, ["userKanji"], "readwrite");
    const newState = new Types.KanjiState(item.literal, { ...userState, intervalId: Constants.interval.SUSPENDED });
    tx.objectStore("userKanji").put(newState);
    await new Promise(resolve => tx.oncomplete = resolve);
    await Database.updateUserStateLastUpdateTime(db);
}
async function saveReviewResult(item) {
    const now = new Date().toISOString();
    let userState = await Database.getUserStateForItem(db, item.literal);
    const wasCorrect = item.reading.correct && item.meaning.correct;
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
 * received interval ID participates in scheduling null otherwise.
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
    const fromInstant = Temporal.Instant.from(fromTimeString);
    const futureInstant = fromInstant.add(duration);
    return futureInstant.toString();
}
function resetForNextItem() {
    staticPageElements.answerInput.disabled = false;
    staticPageElements.answerInput.classList.remove("correct", "incorrect", "suspended");
    staticPageElements.submitButton.textContent = "submit";
    appState.review.currentItemIsGraded = false;
    appState.showItemInfo = false;
    if (config.allowSuspend) {
        staticPageElements.suspendButton.style.display = "";
        staticPageElements.suspendButton.innerHTML = "suspend";
        staticPageElements.suspendButton.classList.remove("suspended");
    }
    if (config.allowAnswerOverride) {
        staticPageElements.overrideButton.style.display = "";
    }
    staticPageElements.showInfoButton.style.display = "";
    staticPageElements.answerInput.style.display = "none";
}
async function getCorrectAnswer() {
    if (!appState.currentItem) {
        throw new Error("Current item is null.");
    }
    const kanjiData = allKanji.get(appState.currentItem.literal);
    if (!kanjiData) {
        throw new Error(`No such data for kanji ${appState.currentItem.literal}.`);
    }
    if (appState.review.currentComponent === "reading") {
        const onyomi = (kanjiData.onyomi || []).map(r => wanakana.toHiragana(r));
        const kunyomi = (kanjiData.kunyomi || []).map(r => wanakana.toHiragana(r));
        return [...onyomi, ...kunyomi].join(",");
    }
    else {
        const userState = await Database.getUserStateForItem(db, appState.currentItem.literal);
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
    const now = new Date().toISOString();
    let userKanji = await Database.getAllUserKanjiStates(db);
    userKanji = userKanji.filter(item => {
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
    const queue = userKanji.map(kanji => { return new ItemState(kanji.literal); });
    return queue;
}
async function loadLearnBatch() {
    const params = new URLSearchParams(window.location.search);
    const literalsParam = params.get("literals");
    if (!literalsParam) {
        throw new Error("Want to load learn batch but received no literals param");
    }
    const literals = literalsParam.split(",");
    const userKanjiStates = await Database.getAllUserKanjiStates(db);
    const userStateMap = new Map(userKanjiStates.map(item => [item.literal, item]));
    let states = literals.map(lit => {
        const existing = userStateMap.get(lit);
        return existing ||
            new Types.KanjiState(lit, { intervalId: Constants.interval.NEW });
    });
    // If the user suspends an item in Learn mode and then refreshes the page
    // with items to learn embedded in the URL, we will present those items
    // even though they are suspended. We need to remove such from the queue.
    states = states.filter(s => s.intervalId !== Constants.interval.SUSPENDED);
    return states.map(s => { return new ItemState(s.literal); });
}
async function loadChallengeBatch() {
    const params = new URLSearchParams(window.location.search);
    const content = params.get("content");
    const components = params.get("component");
    const gradesStr = params.get("grades");
    const userKanji = await Database.getAllUserKanjiStates(db);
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
                console.error(`Invalid curriculum group key: ${groupKey}.`);
            }
        });
    }
    else {
        console.error(`Unexpected content state: ${content}.`);
    }
    // Deduplicate the literals. We should never need to do this, but maybe the
    // end user provides their own curriculum or some other configuration that
    // results in duplicates.
    literals = [...new Set(literals)];
    const queue = literals.map(lit => { return new ItemState(lit); });
    // If the user is quizzing on a specific component, preset correct/accepted
    // to `true` for the component they are not quizzing on.
    if (components !== "both") {
        queue.forEach(item => {
            if (components === "reading") {
                item.meaning.correct = true;
                item.meaning.accepted = true;
            }
            else {
                item.reading.correct = true;
                item.reading.accepted = true;
            }
        });
    }
    console.log(`Loaded challenge batch of ${queue.length} items.`);
    return queue;
}
function getNextItem() {
    const incomplete = appState.queue.filter(item => {
        const suspended = item.suspended === true;
        const readingDone = item.reading.accepted === true;
        const meaningDone = item.meaning.accepted === true;
        return !(readingDone && meaningDone) && !suspended;
    });
    if (incomplete.length === 0)
        return null;
    const randomIndex = Math.floor(Math.random() * incomplete.length);
    // The index is always in bounds.
    return incomplete[randomIndex];
}
function showCurrentItem() {
    if (appState.state === "learn") {
        const nextItem = appState.queue[appState.learning.studyIndex];
        if (!nextItem) {
            console.error("Learn state study index is out of queue bounds.");
            return;
        }
        appState.currentItem = nextItem;
        staticPageElements.submitButton.textContent = "next";
        staticPageElements.kanjiDisplay.textContent = appState.currentItem.literal;
        staticPageElements.progressLabel.textContent = `Learned: ${appState.learning.studyIndex} / ${appState.queue.length}`;
        staticPageElements.suspendButton.innerHTML = "suspend";
        staticPageElements.suspendButton.classList.remove("suspended");
        staticPageElements.overrideButton.style.display = "none";
        staticPageElements.infoButton.style.display = "none";
        staticPageElements.promptElement.style.display = "none";
        staticPageElements.answerInput.style.display = "none";
        renderItemInfo();
    }
    else {
        appState.currentItem = getNextItem();
        if (!appState.currentItem) {
            console.error("review: wanted to show next item but queue is empty");
            return;
        }
        staticPageElements.kanjiDisplay.textContent = appState.currentItem.literal;
        staticPageElements.overrideButton.classList.add("disabled");
        staticPageElements.suspendButton.style.display = config.allowSuspend ? "" : "none";
        let statusVerb = "";
        if (appState.review.missesRemaining !== null) {
            statusVerb = "Completed";
        }
        else {
            statusVerb = "Reviewed";
        }
        staticPageElements.progressLabel.textContent = `${statusVerb}: ${getCompletedCount()} / ${appState.queue.length}`;
        if (appState.review.missesRemaining !== null) {
            staticPageElements.progressLabel.textContent += `; Misses remaining: ${appState.review.missesRemaining}`;
        }
        // Show a component that the user has not already completed.
        const readingDone = appState.currentItem.reading.accepted === true;
        const meaningDone = appState.currentItem.meaning.accepted === true;
        if (!readingDone && !meaningDone) {
            appState.review.currentComponent = Math.random() < 0.5 ? "reading" : "meaning";
        }
        else if (!readingDone) {
            appState.review.currentComponent = "reading";
        }
        else if (!meaningDone) {
            appState.review.currentComponent = "meaning";
        }
        else {
            // Should be unreachable.
            throw new Error(`review-complete item ${appState.currentItem.literal} was still in the queue`);
        }
        appState.showItemInfo = false;
        renderItemInfo();
        showPrompt();
    }
}
function getCompletedCount() {
    return appState.queue.filter(item => {
        if (item.suspended) {
            // Older implementations left suspended items in the queue. We don't
            // expect any, but just in case...
            console.error("Found a suspended item in the queue.");
        }
        return (item.reading.accepted && item.meaning.accepted) || item.suspended;
    }).length;
}
function showPrompt() {
    staticPageElements.promptElement.style.display = "";
    staticPageElements.answerInput.style.display = "";
    if (appState.review.currentComponent === "reading") {
        staticPageElements.promptElement.textContent = "Reading";
        staticPageElements.answerInput.placeholder = "読み方";
        wanakana.bind(staticPageElements.answerInput);
    }
    else {
        staticPageElements.promptElement.textContent = "Meaning";
        staticPageElements.answerInput.placeholder = "meaning";
        try {
            wanakana.unbind(staticPageElements.answerInput);
        }
        catch (err) {
            // We'll get an error if we try to unbind on an elmement that we never
            // bound to. This can happen if we randomly select to quiz on meaning
            // before reading. It's fine to do nothing here.
        }
    }
    staticPageElements.answerInput.value = "";
    staticPageElements.answerInput.focus();
}
init();
//# sourceMappingURL=review.js.map
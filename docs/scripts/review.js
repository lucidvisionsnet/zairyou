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
import * as ItemHTML from "./itemHtml.js";
import * as Levenshtein from "./levenshtein.js";
import * as Loader from "./loader.js";
import * as StatusBar from "./statusBar.js";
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
    showResultsOnFinish = true;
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
let db;
let config = new Config();
let appState = new AppState();
const staticPageElements = {
    finishLink: document.getElementById("btn-finish"),
    infoButton: document.getElementById("btn-show-info"),
    infoContainer: document.getElementById("item-info"),
    kanjiDisplay: document.getElementById("kanji-review-display"),
    overrideButton: document.getElementById("btn-override"),
    progressLabel: document.getElementById("progress"),
    showInfoButton: document.getElementById("btn-show-info"),
    submitButton: document.getElementById("btn-submit"),
    suspendButton: document.getElementById("btn-suspend"),
    answerInput: document.getElementById("answer-input"),
    answerInputExplain: document.getElementById("answer-input-explain"),
};
async function init() {
    for (const [k, v] of Object.entries(staticPageElements)) {
        if (!v) {
            StatusBar.show(`Initialization failed: required page element ${k} was not found.`, "error");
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
    const mode = params.get("mode");
    if (mode === Constants.reviewModeUrlParam.LEARN) {
        appState.state = "learn";
        appState.showItemInfo = true;
        try {
            appState.queue = await loadLearnBatch();
        }
        catch (err) {
            StatusBar.show(`Initialization failed: ${err}`, "error");
            return;
        }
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
        const maxIncorrectParam = params.get("max_incorrect");
        if (maxIncorrectParam !== null) {
            const parsedMaxIncorrect = parseInt(maxIncorrectParam, 10);
            if (Number.isInteger(parsedMaxIncorrect) && parsedMaxIncorrect >= 1) {
                appState.review.missesRemaining = parsedMaxIncorrect - 1;
            }
        }
    }
    else {
        // If you update logic here, confirm state/config parity with the transition
        // from learn to review near the end of `handleSubmitOrContinue`.
        appState.state = "review";
        appState.queue = await loadDueItems();
        setDefaultReviewConfiguration();
    }
    if (appState.queue.length === 0) {
        // @todo(orphen): Display message about no items being available for review.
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
function attachEventListeners() {
    staticPageElements.finishLink.addEventListener("click", (event) => {
        event.preventDefault();
        navigateToResults();
    });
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
        StatusBar.show("Can't handle submit or continue: current item is null.", "error");
        return;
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
            // learning state, so there are no missed items to display on a results page.
            config.allowAnswerOverride = false;
            config.requireCorrectAnswer = true;
            config.showResultsOnFinish = false;
            resetForNextItem();
        }
        showCurrentItem();
    }
    else if (!appState.review.currentItemIsGraded && !appState.currentItem.suspended) {
        await submitAnswer();
    }
    else {
        await advance();
    }
}
async function submitAnswer() {
    if (!appState.currentItem) {
        StatusBar.show("Can't submit answer: current item is null.", "error");
        return;
    }
    const userAnswer = staticPageElements.answerInput.value.trim();
    if (!userAnswer)
        return;
    // Simple test for impossible answers. In this case, non-kana characters
    // when we are asking for kana-only input.
    if (appState.review.currentComponent === "reading" && !wanakana.isKana(userAnswer)) {
        staticPageElements.answerInputExplain.textContent = "Input contains non-kana characters.";
        staticPageElements.answerInputExplain.style.color = "var(--pico-del-color)";
        staticPageElements.answerInputExplain.style.display = "";
        return;
    }
    let correctAnswer;
    try {
        correctAnswer = await getCorrectAnswer();
    }
    catch (err) {
        StatusBar.show(`Cannot submit answer: ${err}`, "error");
        return;
    }
    const matchType = compareAnswer(userAnswer, correctAnswer);
    appState.currentItem[appState.review.currentComponent] = {
        correct: matchType === "exact" || matchType === "partial",
        accepted: false,
    };
    if (matchType === "exact") {
        staticPageElements.answerInput.classList.add("okay");
        staticPageElements.answerInputExplain.style.display = "none";
    }
    else if (matchType === "partial") {
        staticPageElements.answerInput.classList.add("okay");
        staticPageElements.answerInputExplain.textContent = "Partially correct.";
        staticPageElements.answerInputExplain.style.color = "var(--pico-ins-color)";
        staticPageElements.answerInputExplain.style.display = "";
    }
    else {
        staticPageElements.answerInput.classList.add("not-okay");
        staticPageElements.answerInputExplain.style.display = "none";
    }
    staticPageElements.answerInput.readOnly = true;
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
        StatusBar.show("Cannot toggle suspend: current item is null", "error");
        return;
    }
    appState.currentItem.suspended = !appState.currentItem.suspended;
    if (appState.currentItem.suspended) {
        staticPageElements.suspendButton.innerHTML = "unsuspend";
        staticPageElements.suspendButton.classList.add("outline");
    }
    else {
        staticPageElements.suspendButton.innerHTML = "suspend";
        staticPageElements.suspendButton.classList.remove("outline");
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
        StatusBar.show("Can't toggle override: current item is null.", "error");
        return;
    }
    if (appState.currentItem.suspended) {
        return;
    }
    const component = appState.review.currentComponent;
    const reviewComponent = appState.currentItem[component];
    reviewComponent.correct = !reviewComponent.correct;
    staticPageElements.answerInput.classList.add(reviewComponent.correct ? "okay" : "not-okay");
    staticPageElements.answerInput.classList.remove(reviewComponent.correct ? "not-okay" : "okay");
}
function toggleItemInfo() {
    appState.showItemInfo = !appState.showItemInfo;
    renderItemInfo();
}
async function renderItemInfo() {
    if (!appState.currentItem) {
        StatusBar.show("Can't render item info: current item is null.", "error");
        return;
    }
    if (!appState.showItemInfo) {
        staticPageElements.infoContainer.style.display = "none";
        return;
    }
    let config = new ItemHTML.KanjiInfoConfig();
    // The branch order here is important. Checking if the item is graded must
    // come after we check if we are in the learn state but before we check
    // if we are testing for a specific component.
    if (appState.state === "learn") {
        config = new ItemHTML.KanjiInfoConfig({
            elements: true,
            meanings: true,
            readings: true,
            radical: true,
            strokeDiagram: true,
            userHint: true
        });
    }
    else if (!appState.review.currentItemIsGraded) {
        config = new ItemHTML.KanjiInfoConfig({
            elements: true,
            radical: true,
            strokeDiagram: true,
            userHint: true
        });
    }
    else if (appState.review.currentComponent === "reading") {
        config = new ItemHTML.KanjiInfoConfig({
            elements: true,
            readings: true,
            radical: true,
            strokeDiagram: true,
            userHint: true
        });
    }
    else {
        config = new ItemHTML.KanjiInfoConfig({
            elements: true,
            meanings: true,
            radical: true,
            strokeDiagram: true,
            userHint: true
        });
    }
    try {
        const html = await ItemHTML.getKanjiInfoHTML(db, appState.currentItem.literal, config);
        staticPageElements.infoContainer.innerHTML = html;
        staticPageElements.infoContainer.style.display = "block";
        configureUserDataAutosave();
    }
    catch (err) {
        StatusBar.show(`Failed to load kanji information for ${appState.currentItem.literal}: ${err}`, "error");
    }
}
function configureUserDataAutosave() {
    const userMeaningsInput = document.getElementById("user-meanings-input");
    if (userMeaningsInput) {
        userMeaningsInput.addEventListener("blur", async () => {
            if (!appState.currentItem) {
                StatusBar.show("Cannot configure user data autosave: current item is null", "error");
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
                    StatusBar.show(`Cannot save user meanings: ${tx.error}`, "error");
                    reject(tx.error);
                };
            });
        });
    }
    const userHintInput = document.getElementById("user-hint-input");
    if (userHintInput) {
        userHintInput.addEventListener("blur", async () => {
            if (!appState.currentItem) {
                StatusBar.show("Cannot save user hints: current item is null", "error");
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
                    StatusBar.show(`Cannot save user hints: ${tx.error}`);
                    reject(tx.error);
                };
            });
        });
    }
}
async function advance() {
    if (!appState.currentItem) {
        StatusBar.show("Cannot advance: current item is null.", "error");
        return;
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
                navigateToResults(appState.currentItem);
                return;
            }
        }
    }
    if (config.saveReviewResult) {
        if (itemSuspended) {
            await saveSuspendedResult(appState.currentItem);
            const currentItemIndex = appState.queue.indexOf(appState.currentItem);
            appState.queue.splice(currentItemIndex, 1);
        }
        else if (appState.currentItem.reading.accepted && appState.currentItem.meaning.accepted) {
            await saveReviewResult(appState.currentItem);
        }
    }
    // @perf(orphen): Clumsy to call this here. Track done-state globally instead?
    if (getNextItem() === null) {
        navigateToResults();
        return;
    }
    resetForNextItem();
    showCurrentItem();
}
/**
 * Builds the `results.html` URL containing kanji-level review statistics
 * and any missed kanji literals.
 *
 * Only fully reviewed (non-suspended) items in `appState.queue` are counted,
 * unless `finalMissedItem` is provided (e.g., when exhausting misses in
 * challenge mode before both components of that item were prompted).
 *
 * @param {ItemState} [finalMissedItem] - Optional item whose final miss ended
 * the session before both components were accepted.
 * @return {string} The relative URL to the results page with encoded query
 * parameters.
 */
function buildResultsUrl(finalMissedItem) {
    const completedItems = appState.queue.filter(item => !item.suspended && item.reading.accepted && item.meaning.accepted);
    if (finalMissedItem && !finalMissedItem.suspended && !completedItems.includes(finalMissedItem)) {
        completedItems.push(finalMissedItem);
    }
    const missedLiterals = completedItems
        .filter(item => !(item.reading.correct && item.meaning.correct))
        .map(item => item.literal);
    const total = completedItems.length;
    const correct = total - missedLiterals.length;
    const source = config.saveReviewResult
        ? Constants.resultsSourceUrlParam.REVIEW
        : Constants.resultsSourceUrlParam.CHALLENGE;
    const params = new URLSearchParams({
        correct: `${correct}`,
        total: `${total}`,
        source,
    });
    if (source === Constants.resultsSourceUrlParam.CHALLENGE) {
        const component = new URLSearchParams(window.location.search).get("component");
        if (component) {
            params.set("component", component);
        }
    }
    if (missedLiterals.length > 0) {
        params.set("missed", missedLiterals.join(","));
    }
    return `results.html?${params.toString()}`;
}
/**
 * Navigates the browser to the results page with the current session's review
 * results encoded in the URL, or directly to `index.html` when
 * `config.showResultsOnFinish` is `false` (e.g., reviews following a learning batch).
 *
 * @param {ItemState} [finalMissedItem] - Optional item whose final miss ended
 * the session before both components were accepted.
 */
function navigateToResults(finalMissedItem) {
    if (!config.showResultsOnFinish) {
        window.location.href = "index.html";
        return;
    }
    window.location.href = buildResultsUrl(finalMissedItem);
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
        try {
            newInterval = getNextInterval(item.literal, userState.intervalId, now, userState.lastReviewed);
        }
        catch (err) {
            StatusBar.show(`Failed to save review result: ${err}`, "error");
            return;
        }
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
 * @param {string} literal - The current item's literal. Used only for debugging
 * purposes at this time.
 * @param {Constants.IntervalValue} currentInterval - The interval to increment.
 * @param {string} now - The current time as a Date string.
 * @param {string | null} lastReviewed - The time the item corresponding to
 * `currentInterval` was last reviewed, as a date string.
 * @return {Constants.IntervalValue} The next interval. The maximal value is
 * `COMPLETE`, meaning that if you provide `SUSPENDED`, the return value will be
 * `COMPLETE`.
 * @throws {Error} Thrown when we fail to look up or compute the next candidate
 * duration for the given literal.
 */
function getNextInterval(literal, currentInterval, now, lastReviewed) {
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
    let itemInterval = currentInterval;
    let candidateDuration = Constants.intervalDurations[itemInterval];
    if (!candidateDuration) {
        throw new Error(`Can't get next interval: failed to get candidate duration for ${literal} corresponding to interval ${itemInterval}.`);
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
            throw new Error(`Can't get next interval: failed to get candidate duration for ${literal} corresponding to interval ${itemInterval} while accumulating.`);
        }
    }
    console.log(`${literal}: current interval: ${currentInterval}; next interval: ${itemInterval}`);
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
        StatusBar.show(`Cannot get item's next available time: interval ${intervalId} out of range for duration lookup.`, "error");
        return null;
    }
    const fromInstant = Temporal.Instant.from(fromTimeString);
    const futureInstant = fromInstant.add(duration);
    return futureInstant.toString();
}
function resetForNextItem() {
    staticPageElements.answerInput.readOnly = false;
    staticPageElements.answerInput.classList.remove("okay", "not-okay");
    staticPageElements.answerInput.style.display = "none";
    staticPageElements.answerInputExplain.style.display = "none";
    staticPageElements.submitButton.textContent = "submit";
    appState.review.currentItemIsGraded = false;
    appState.showItemInfo = false;
    if (config.allowSuspend) {
        staticPageElements.suspendButton.style.display = "";
        staticPageElements.suspendButton.innerHTML = "suspend";
        staticPageElements.suspendButton.classList.remove("outline");
    }
    if (config.allowAnswerOverride) {
        staticPageElements.overrideButton.style.display = "";
    }
    staticPageElements.showInfoButton.style.display = "";
}
/**
 * @throws {Error} Thrown when the current item is null or when there is no
 * kanji data for the current item.
 */
async function getCorrectAnswer() {
    if (!appState.currentItem) {
        throw new Error("Can't get correct answer: current item is null.");
    }
    const kanjiData = await Database.getKanji(db, appState.currentItem.literal);
    if (!kanjiData) {
        throw new Error(`Can't get correct answer: no such data for kanji ${appState.currentItem.literal}.`);
    }
    if (appState.review.currentComponent === "reading") {
        const onyomi = [...kanjiData.primary_onyomi, ...kanjiData.other_onyomi].map(r => wanakana.toHiragana(r));
        const kunyomi = [...kanjiData.primary_kunyomi, ...kanjiData.other_kunyomi].map(r => wanakana.toHiragana(r));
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
        return "none";
    }
    const comparisons = correctAnswers
        .split(",")
        .map(ca => Levenshtein.compare(userAnswer, ca));
    let bestResult = comparisons[0] || new Levenshtein.CompareResult();
    for (let i = 1; i < comparisons.length; i++) {
        const current = comparisons[i];
        if (current.distance < bestResult.distance) {
            bestResult = current;
        }
    }
    if (bestResult.match) {
        if (bestResult.distance == 0) {
            return "exact";
        }
        return "partial";
    }
    return "none";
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
/**
 * @throws {Error} Thrown when we receive no literals parameter in the URL.
 */
async function loadLearnBatch() {
    const params = new URLSearchParams(window.location.search);
    const literalsParam = params.get("literals");
    if (!literalsParam) {
        throw new Error("Cannot load learn batch: received no literals param in URL");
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
    const groupsStr = params.get("groups");
    const literalsStr = params.get("literals");
    const allKanjiArray = await Database.getAllKanji(db);
    const allKanji = new Map(allKanjiArray.map(k => [k.literal, k]));
    const userKanji = await Database.getAllUserKanjiStates(db);
    let literals = [];
    if (content === "all") {
        literals = Array.from(allKanji.keys());
    }
    else if (content === "underway") {
        literals = userKanji
            .filter(u => u.intervalId > Constants.interval.NEW &&
            u.intervalId < Constants.interval.COMPLETE)
            .map(u => u.literal);
    }
    else if (content === "completed") {
        literals = userKanji
            .filter(u => u.intervalId === Constants.interval.COMPLETE ||
            u.intervalId === Constants.interval.SUSPENDED)
            .map(u => u.literal);
    }
    else if (content === "underway_completed") {
        literals = userKanji
            .filter(u => (u.intervalId > Constants.interval.NEW &&
            u.intervalId < Constants.interval.COMPLETE) ||
            u.intervalId === Constants.interval.COMPLETE ||
            u.intervalId === Constants.interval.SUSPENDED)
            .map(u => u.literal);
    }
    else if (content === "specific-groups" && groupsStr) {
        const groups = groupsStr.split(",");
        const curriculum = await Database.getCurriculum(db);
        groups.forEach(groupKey => {
            if (curriculum[groupKey]) {
                literals = literals.concat(curriculum[groupKey]);
            }
            else {
                console.log(`When loading challenge batch: invalid curriculum group key: ${groupKey}`);
                StatusBar.show("When loading challenge batch: invalid curriculum group key; see web console.", "error");
            }
        });
    }
    else if (content === "custom" && literalsStr) {
        literals = literalsStr
            .split(",")
            .map(literal => literal.trim())
            .filter(literal => literal.length > 0 && allKanji.has(literal));
    }
    else {
        StatusBar.show(`Cannot load challenge batch: unexpected content state: ${content}.`, "error");
        return [];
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
            StatusBar.show("Cannot show info for current item: learn state study index is out of queue bounds.", "error");
            return;
        }
        appState.currentItem = nextItem;
        staticPageElements.submitButton.textContent = "next";
        staticPageElements.kanjiDisplay.textContent = appState.currentItem.literal;
        staticPageElements.progressLabel.textContent = `Learned: ${appState.learning.studyIndex} / ${appState.queue.length}`;
        staticPageElements.finishLink.style.display = "none";
        staticPageElements.suspendButton.innerHTML = "suspend";
        staticPageElements.suspendButton.classList.remove("outline");
        staticPageElements.overrideButton.style.display = "none";
        staticPageElements.infoButton.style.display = "none";
        staticPageElements.answerInput.style.display = "none";
        staticPageElements.answerInputExplain.style.display = "none";
        renderItemInfo();
    }
    else {
        appState.currentItem = getNextItem();
        if (!appState.currentItem) {
            StatusBar.show("Cannot show info for current item: queue is empty.", "error");
            return;
        }
        staticPageElements.kanjiDisplay.textContent = appState.currentItem.literal;
        staticPageElements.finishLink.style.display = "";
        staticPageElements.overrideButton.classList.add("disabled");
        staticPageElements.suspendButton.style.display = config.allowSuspend ? "" : "none";
        const statusVerb = config.saveReviewResult ? "Reviewed" : "Completed";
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
            StatusBar.show(`Show current item: review-complete item ${appState.currentItem.literal} was still in the queue.`, "error");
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
            StatusBar.show(`Found a suspended item (${item.literal}) in the queue.`, "error");
        }
        return (item.reading.accepted && item.meaning.accepted) || item.suspended;
    }).length;
}
function showPrompt() {
    staticPageElements.answerInput.style.display = "";
    if (appState.review.currentComponent === "reading") {
        staticPageElements.answerInput.placeholder = "読み方";
        wanakana.bind(staticPageElements.answerInput);
    }
    else {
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
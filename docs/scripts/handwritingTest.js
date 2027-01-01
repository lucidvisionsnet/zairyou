/* Manages the Kanji Handwriting Test quiz mode in handwriting_test.html. */
import * as BatchBuilder from "./batchBuilder.js";
import * as ChamferRecognizer from "./chamferRecognizer.js";
import * as Constants from "./constants.js";
import * as Database from "./database.js";
import * as Loader from "./loader.js";
import * as StatusBar from "./statusBar.js";
import * as Types from "./types.js";
const DEFAULT_DISPLAY_SECONDS = 3;
const DEFAULT_MAX_INCORRECT = 3;
const TOP_K_MATCHES = 5;
let db;
let recognizer = new ChamferRecognizer.ChamferRecognizer();
let kanjiMap = new Map();
let strokeDiagramMap = new Map();
let queue = [];
let currentIndex = 0;
let completedCount = 0;
let correctCount = 0;
const missedLiterals = [];
let maxIncorrect = DEFAULT_MAX_INCORRECT;
let displayDurationMs = DEFAULT_DISPLAY_SECONDS * 1000;
let isPracticeMode = false;
let togglePeek = true;
let isGraded = false;
let referenceHideTimer = null;
// Canvas drawing state.
let strokes = [];
let activeStroke = null;
let activePointerId = null;
const staticPageElements = {
    loadingElement: document.getElementById("handwriting-loading"),
    quizContainerElement: document.getElementById("handwriting-quiz"),
    progressElement: document.getElementById("progress"),
    finishLinkElement: document.getElementById("btn-finish"),
    referenceKanjiElement: document.getElementById("reference-kanji"),
    referenceReadingsElement: document.getElementById("reference-readings"),
    referenceMeaningsElement: document.getElementById("reference-meanings"),
    candidatesRowElement: document.getElementById("candidates-row"),
    nextButtonElement: document.getElementById("btn-next"),
    clearButtonElement: document.getElementById("btn-clear"),
    undoButtonElement: document.getElementById("btn-undo"),
    showButtonElement: document.getElementById("btn-show"),
    canvasElement: document.getElementById("handwriting-canvas"),
};
/** Initializes IndexedDB, builds the handwriting recognizer templates, and starts the quiz. */
async function init() {
    for (const [key, element] of Object.entries(staticPageElements)) {
        if (!element) {
            StatusBar.show_error(`Initialization failed: required page element ${key} was not found.`);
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
    const parsedDisplaySeconds = parseFloat(params.get("display_seconds") ?? "");
    if (Number.isFinite(parsedDisplaySeconds) && parsedDisplaySeconds > 0) {
        displayDurationMs = parsedDisplaySeconds * 1000;
    }
    togglePeek = params.get("toggle_peek") !== "false";
    isPracticeMode = params.get("mode") === Constants.handwritingModeUrlParam.PRACTICE;
    const maxIncorrectParam = params.get("max_incorrect");
    if (!isPracticeMode && maxIncorrectParam !== null) {
        const parsedMaxIncorrect = parseInt(maxIncorrectParam, 10);
        maxIncorrect = Number.isInteger(parsedMaxIncorrect) && parsedMaxIncorrect >= 1
            ? parsedMaxIncorrect
            : DEFAULT_MAX_INCORRECT;
    }
    else {
        maxIncorrect = null;
    }
    try {
        const [allKanjiList, allStrokeDiagrams, batch] = await Promise.all([
            Database.getAllKanji(db),
            Database.getAllStrokeDiagrams(db),
            loadHandwritingBatch(params),
        ]);
        kanjiMap = new Map(allKanjiList.map((k) => [k.literal, k]));
        strokeDiagramMap = new Map(allStrokeDiagrams.map((record) => [record.literal, record.svg]));
        const shouldShuffle = !isPracticeMode || params.get("randomize") === "true";
        queue = shouldShuffle ? BatchBuilder.shuffle(batch) : batch;
        if (queue.length === 0) {
            staticPageElements.loadingElement.classList.add("not-displayed");
            StatusBar.show_error("No kanji matched the selected subset for the handwriting test.");
            return;
        }
        recognizer = new ChamferRecognizer.ChamferRecognizer();
        for (const record of allStrokeDiagrams) {
            const parsedStrokes = ChamferRecognizer.parseSvgStrokes(record.svg);
            if (parsedStrokes.length > 0) {
                recognizer.addTemplate(record.literal, parsedStrokes);
            }
        }
    }
    catch (err) {
        staticPageElements.loadingElement.classList.add("not-displayed");
        StatusBar.show_error(`Failed to initialize handwriting quiz: ${err}`);
        return;
    }
    staticPageElements.loadingElement.classList.add("not-displayed");
    staticPageElements.quizContainerElement.classList.remove("not-displayed");
    attachEventListeners();
    resizeCanvas();
    showCurrentKanji();
}
/**
 * Loads the configured kanji subset from URL query parameters (`content` and
 * optional `groups`).
 *
 * @param {URLSearchParams} params - Query parameters from `window.location.search`.
 * @return {Promise<string[]>} Deduplicated list of kanji literals in the subset.
 * @throws {Error} Thrown if `content` is an unexpected subset value (or
 * `specific-groups` is selected without any `groups` parameter).
 */
async function loadHandwritingBatch(params) {
    const content = params.get("content") ?? "all";
    const groupsParam = params.get("groups");
    const literalsParam = params.get("literals");
    let literals = [];
    if (content === "all") {
        literals = await BatchBuilder.buildBatchAll(db);
    }
    else if (content === "underway") {
        literals = await BatchBuilder.buildBatchUnderway(db);
    }
    else if (content === "completed") {
        literals = await BatchBuilder.buildBatchCompleted(db);
    }
    else if (content === "underway_completed") {
        literals = await BatchBuilder.buildBatchUnderwayAndCompleted(db);
    }
    else if (content === "specific-groups" && groupsParam) {
        const curriculum = await Database.getCurriculum(db);
        for (const groupKey of groupsParam.split(",")) {
            const groupLiterals = curriculum[groupKey];
            if (groupLiterals) {
                literals.push(...groupLiterals);
            }
            else {
                StatusBar.show_error(`Invalid curriculum group key: ${groupKey}.`);
            }
        }
    }
    else if (content === "custom" && literalsParam) {
        literals = literalsParam
            .split(",")
            .map(literal => literal.trim())
            .filter(literal => literal.length > 0);
    }
    else {
        throw new Error(`Unexpected kanji subset: ${content}.`);
    }
    return [...new Set(literals)];
}
/** Wires button, keyboard, resize, and canvas pointer listeners. */
function attachEventListeners() {
    staticPageElements.finishLinkElement.addEventListener("click", (event) => {
        event.preventDefault();
        navigateToResults();
    });
    staticPageElements.clearButtonElement.addEventListener("click", () => clearCanvas());
    staticPageElements.undoButtonElement.addEventListener("click", () => undoLastStroke());
    staticPageElements.showButtonElement.addEventListener("click", () => handleShowButtonClick());
    staticPageElements.nextButtonElement.addEventListener("click", () => advance());
    document.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && isGraded) {
            event.preventDefault();
            advance();
        }
    });
    const canvasElement = staticPageElements.canvasElement;
    // Prevent iOS Safari from triggering long-press text selection or copy
    // callouts on the canvas.
    canvasElement.addEventListener("touchstart", (event) => {
        event.preventDefault();
    }, { passive: false });
    canvasElement.addEventListener("pointerdown", (event) => handlePointerDown(event));
    canvasElement.addEventListener("pointermove", (event) => handlePointerMove(event));
    canvasElement.addEventListener("pointerup", (event) => handlePointerUp(event));
    canvasElement.addEventListener("pointercancel", (event) => handlePointerUp(event));
    window.addEventListener("resize", () => {
        resizeCanvas();
    });
    // Repaint the canvas immediately whenever the user toggles dark/light mode
    // or the OS color scheme changes.
    const themeObserver = new MutationObserver(() => redrawCanvas());
    themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
    });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
        redrawCanvas();
    });
}
/**
 * Formats a kanji's primary readings (onyomi followed by kunyomi) as a
 * comma-separated string.
 *
 * @param {Types.Kanji} kanji - Kanji record from IndexedDB.
 * @return {string} Formatted primary readings string.
 */
function formatPrimaryReadings(kanji) {
    const primary = [...(kanji.primary_onyomi || []), ...(kanji.primary_kunyomi || [])];
    return primary.join(", ");
}
/**
 * Renders a `<strong>label</strong> value` pair into `targetElement`, or clears
 * it when `value` is `null`.
 *
 * @param {HTMLElement} targetElement - Element to populate.
 * @param {string} label - Bold prefix label (e.g., `"Meanings:"`).
 * @param {string | null} value - Text value to append after the label.
 */
function setReferenceMeta(targetElement, label, value) {
    if (value === null) {
        targetElement.replaceChildren();
        return;
    }
    const labelElement = document.createElement("strong");
    labelElement.textContent = label;
    targetElement.replaceChildren(labelElement, ` ${value}`);
}
/** Updates the progress header text with completed count and misses count. */
function updateProgressDisplay() {
    const missesText = maxIncorrect !== null
        ? `Misses: ${missedLiterals.length}/${maxIncorrect}`
        : `Misses: ${missedLiterals.length}`;
    staticPageElements.progressElement.textContent =
        `Completed: ${completedCount}/${queue.length}; ${missesText}`;
}
/** Cancels any active reference-kanji hide timer. */
function cancelReferenceTimer() {
    if (referenceHideTimer !== null) {
        window.clearTimeout(referenceHideTimer);
        referenceHideTimer = null;
    }
}
/**
 * Updates the Show/Hide/Peek button label to match the configured mode and
 * current visibility of the reference kanji.
 */
function updateShowButtonLabel() {
    if (isPracticeMode || !togglePeek) {
        staticPageElements.showButtonElement.textContent = "Peek";
        return;
    }
    const isHidden = staticPageElements.referenceKanjiElement.classList.contains("handwriting-hidden");
    staticPageElements.showButtonElement.textContent = isHidden ? "Peek" : "Hide";
}
/**
 * Displays the reference kanji immediately and, if the kanji is not graded,
 * schedules hiding it after `displayDurationMs`.
 */
function displayReferenceTemporarily() {
    cancelReferenceTimer();
    staticPageElements.referenceKanjiElement.classList.remove("handwriting-hidden");
    updateShowButtonLabel();
    if (isGraded) {
        return;
    }
    referenceHideTimer = window.setTimeout(() => {
        referenceHideTimer = null;
        if (!isGraded) {
            staticPageElements.referenceKanjiElement.classList.add("handwriting-hidden");
            updateShowButtonLabel();
        }
    }, displayDurationMs);
}
/**
 * Handles clicks on the Show/Peek button. In toggle mode, toggles visibility
 * of the reference kanji indefinitely (cancelling any pending hide timer).
 * Otherwise, peeks at the reference kanji for `displayDurationMs`.
 */
function handleShowButtonClick() {
    if (isGraded) {
        return;
    }
    if (!togglePeek) {
        displayReferenceTemporarily();
        return;
    }
    cancelReferenceTimer();
    staticPageElements.referenceKanjiElement.classList.toggle("handwriting-hidden");
    updateShowButtonLabel();
}
/**
 * Displays the KanjiVG stroke diagram SVG for `literal` inside
 * `#reference-kanji`, falling back to the plain literal if unavailable.
 *
 * @param {string} literal - The kanji literal to render.
 */
function renderReferenceStrokeDiagram(literal) {
    const strokeSvg = strokeDiagramMap.get(literal);
    if (strokeSvg) {
        staticPageElements.referenceKanjiElement.innerHTML = strokeSvg;
        staticPageElements.referenceKanjiElement.setAttribute("aria-label", literal);
    }
    else {
        staticPageElements.referenceKanjiElement.textContent = literal;
        staticPageElements.referenceKanjiElement.removeAttribute("aria-label");
    }
}
/**
 * Renders the current kanji prompt and resets canvas and grading UI.
 * Navigates to results in the event there is no current kanji.
 */
function showCurrentKanji() {
    const literal = queue[currentIndex];
    if (!literal) {
        navigateToResults();
        return;
    }
    isGraded = false;
    staticPageElements.nextButtonElement.disabled = true;
    staticPageElements.clearButtonElement.disabled = false;
    staticPageElements.undoButtonElement.disabled = false;
    staticPageElements.showButtonElement.disabled = isPracticeMode;
    updateProgressDisplay();
    const kanji = kanjiMap.get(literal);
    setReferenceMeta(staticPageElements.referenceReadingsElement, "Primary readings:", kanji ? formatPrimaryReadings(kanji) : null);
    setReferenceMeta(staticPageElements.referenceMeaningsElement, "Meanings:", kanji ? kanji.meanings.join(", ") : null);
    clearCanvas();
    if (isPracticeMode) {
        cancelReferenceTimer();
        renderReferenceStrokeDiagram(literal);
        staticPageElements.referenceKanjiElement.classList.remove("handwriting-hidden");
        updateShowButtonLabel();
    }
    else {
        staticPageElements.referenceKanjiElement.textContent = literal;
        staticPageElements.referenceKanjiElement.removeAttribute("aria-label");
        displayReferenceTemporarily();
    }
}
/** Clears all strokes from the canvas and resets candidate matches. */
function clearCanvas() {
    strokes = [];
    activeStroke = null;
    activePointerId = null;
    redrawCanvas();
    if (!isGraded) {
        renderCandidates([]);
    }
}
/** Removes the most recently drawn stroke and re-runs recognition. */
function undoLastStroke() {
    if (isGraded || strokes.length === 0) {
        return;
    }
    strokes.pop();
    redrawCanvas();
    runRecognition();
}
/** Sizes the canvas backing buffer to match its CSS box at device pixel ratio. */
function resizeCanvas() {
    const canvasElement = staticPageElements.canvasElement;
    const rect = canvasElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
        return;
    }
    const dpr = window.devicePixelRatio || 1;
    canvasElement.width = Math.round(rect.width * dpr);
    canvasElement.height = Math.round(rect.height * dpr);
    redrawCanvas();
}
/** Converts a PointerEvent's client coordinates into canvas CSS-pixel coordinates. */
function getCanvasPoint(event, strokeId) {
    const rect = staticPageElements.canvasElement.getBoundingClientRect();
    return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        strokeId,
    };
}
/** Starts a new stroke on `pointerdown`. */
function handlePointerDown(event) {
    if (isGraded) {
        return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) {
        return;
    }
    if (activePointerId !== null) {
        return;
    }
    event.preventDefault();
    activePointerId = event.pointerId;
    staticPageElements.canvasElement.setPointerCapture(event.pointerId);
    const point = getCanvasPoint(event, strokes.length);
    activeStroke = [point];
    strokes.push(activeStroke);
    redrawCanvas();
}
/** Appends points to the active stroke on `pointermove`. */
function handlePointerMove(event) {
    if (activePointerId !== event.pointerId || !activeStroke) {
        return;
    }
    event.preventDefault();
    const point = getCanvasPoint(event, activeStroke[0].strokeId);
    const last = activeStroke[activeStroke.length - 1];
    // Skip sub-pixel jitter to keep stroke polylines clean and fast.
    if (Math.hypot(point.x - last.x, point.y - last.y) < 1.5) {
        return;
    }
    activeStroke.push(point);
    redrawCanvas();
}
/** Finishes the active stroke on `pointerup` / `pointercancel` and updates candidates. */
function handlePointerUp(event) {
    if (activePointerId !== event.pointerId) {
        return;
    }
    event.preventDefault();
    if (staticPageElements.canvasElement.hasPointerCapture(event.pointerId)) {
        staticPageElements.canvasElement.releasePointerCapture(event.pointerId);
    }
    activePointerId = null;
    activeStroke = null;
    redrawCanvas();
    runRecognition();
}
/** Redraws the practice crosshair guides and all user-drawn strokes on the canvas. */
function redrawCanvas() {
    const canvasElement = staticPageElements.canvasElement;
    const ctx = canvasElement.getContext("2d");
    if (!ctx) {
        return;
    }
    const dpr = window.devicePixelRatio || 1;
    const width = canvasElement.width / dpr;
    const height = canvasElement.height / dpr;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    // Subtle dashed crosshair guides (traditional kanji practice square).
    const styles = getComputedStyle(document.documentElement);
    const guideColor = styles.getPropertyValue("--pico-muted-color").trim() || "#888888";
    const strokeColor = styles.getPropertyValue("--pico-color").trim() || "#222222";
    ctx.save();
    ctx.strokeStyle = guideColor;
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(width / 2, 0);
    ctx.lineTo(width / 2, height);
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();
    ctx.restore();
    // User strokes.
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const stroke of strokes) {
        if (stroke.length === 0) {
            continue;
        }
        ctx.beginPath();
        const first = stroke[0];
        if (stroke.length === 1) {
            ctx.arc(first.x, first.y, 2, 0, Math.PI * 2);
            ctx.fillStyle = strokeColor;
            ctx.fill();
            continue;
        }
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < stroke.length; i++) {
            const p = stroke[i];
            ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
    }
    ctx.restore();
}
/** Runs the handwriting recognizer on the current strokes and displays the top-5 matches. */
function runRecognition() {
    if (isGraded) {
        return;
    }
    const matches = recognizer.recognizeTopK(strokes, TOP_K_MATCHES);
    renderCandidates(matches);
}
/**
 * Renders clickable candidate kanji buttons in `#candidates-row`.
 *
 * @param {ChamferRecognizer.RecognitionMatch[]} matches - Top matches from the recognizer.
 */
function renderCandidates(matches) {
    const rowElement = staticPageElements.candidatesRowElement;
    rowElement.replaceChildren();
    for (const match of matches) {
        const buttonElement = document.createElement("button");
        buttonElement.type = "button";
        buttonElement.className = "outline handwriting-candidate-btn";
        buttonElement.dataset["literal"] = match.literal;
        buttonElement.textContent = match.literal;
        // Handle touch taps directly on pointerup so iOS Safari does not require a
        // second tap after triggering :hover on the first tap.
        let touchPointerId = null;
        buttonElement.addEventListener("pointerdown", (event) => {
            if (event.pointerType === "touch") {
                touchPointerId = event.pointerId;
            }
        });
        buttonElement.addEventListener("pointercancel", (event) => {
            if (event.pointerId === touchPointerId) {
                touchPointerId = null;
            }
        });
        buttonElement.addEventListener("pointerup", (event) => {
            if (event.pointerType === "touch" && event.pointerId === touchPointerId) {
                touchPointerId = null;
                event.preventDefault();
                handleCandidateSelected(match.literal, buttonElement);
            }
        });
        buttonElement.addEventListener("click", () => handleCandidateSelected(match.literal, buttonElement));
        rowElement.appendChild(buttonElement);
    }
}
/**
 * Grades the user's selected candidate against the current kanji, re-displays
 * the reference kanji, highlights correctness, and enables the Next button.
 *
 * @param {string} selectedLiteral - The kanji literal chosen by the user.
 * @param {HTMLButtonElement} selectedButtonElement - The clicked candidate button.
 */
function handleCandidateSelected(selectedLiteral, selectedButtonElement) {
    if (isGraded) {
        return;
    }
    const expectedLiteral = queue[currentIndex];
    if (!expectedLiteral) {
        return;
    }
    const isCorrect = selectedLiteral === expectedLiteral;
    if (isPracticeMode && !isCorrect) {
        missedLiterals.push(expectedLiteral);
        selectedButtonElement.classList.add("handwriting-incorrect");
        selectedButtonElement.disabled = true;
        updateProgressDisplay();
        return;
    }
    isGraded = true;
    cancelReferenceTimer();
    renderReferenceStrokeDiagram(expectedLiteral);
    staticPageElements.referenceKanjiElement.classList.remove("handwriting-hidden");
    updateShowButtonLabel();
    completedCount++;
    if (isCorrect) {
        correctCount++;
        selectedButtonElement.classList.add("handwriting-correct");
    }
    else {
        missedLiterals.push(expectedLiteral);
        selectedButtonElement.classList.add("handwriting-incorrect");
        // Also highlight the correct answer if it was among the top candidates.
        const candidateButtons = staticPageElements.candidatesRowElement.querySelectorAll("button");
        for (const buttonElement of candidateButtons) {
            if (buttonElement.dataset["literal"] === expectedLiteral) {
                buttonElement.classList.add("handwriting-correct");
            }
        }
    }
    // Disable all candidate buttons and canvas controls once graded.
    const allButtons = staticPageElements.candidatesRowElement.querySelectorAll("button");
    for (const buttonElement of allButtons) {
        buttonElement.disabled = true;
    }
    staticPageElements.clearButtonElement.disabled = true;
    staticPageElements.undoButtonElement.disabled = true;
    staticPageElements.showButtonElement.disabled = true;
    updateProgressDisplay();
    staticPageElements.nextButtonElement.disabled = false;
    staticPageElements.nextButtonElement.focus();
}
/** Advances to the next kanji, or navigates to `results.html` if finished. */
function advance() {
    if (!isGraded) {
        return;
    }
    if (maxIncorrect !== null && missedLiterals.length >= maxIncorrect) {
        navigateToResults();
        return;
    }
    currentIndex++;
    if (currentIndex >= queue.length) {
        navigateToResults();
        return;
    }
    showCurrentKanji();
}
/**
 * Navigates to `results.html` with stroke-diagram display enabled, or directly
 * to `index.html` when in practice mode.
 */
function navigateToResults() {
    cancelReferenceTimer();
    if (isPracticeMode) {
        window.location.href = "index.html";
        return;
    }
    const params = new URLSearchParams({
        correct: `${correctCount}`,
        total: `${completedCount}`,
        display: "strokes",
        source: Constants.resultsSourceUrlParam.HANDWRITING,
        display_seconds: `${displayDurationMs / 1000}`,
        toggle_peek: String(togglePeek),
    });
    if (missedLiterals.length > 0) {
        params.set("missed", missedLiterals.join(","));
    }
    window.location.href = `results.html?${params.toString()}`;
}
init();
//# sourceMappingURL=handwritingTest.js.map
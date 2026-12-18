/* Populates the review results summary and missed kanji table in results.html. */

import * as Constants from "./constants.js";
import * as Database  from "./database.js";
import * as Loader    from "./loader.js";
import * as StatusBar from "./statusBar.js";
import * as Types     from "./types.js";

const staticPageElements = {
  summaryElement: document.getElementById("results-summary") as HTMLParagraphElement,
  noMissedMessageElement: document.getElementById("no-missed-message") as HTMLParagraphElement,
  missedSectionElement: document.getElementById("missed-section") as HTMLElement,
  missedTableBodyElement: document.getElementById("missed-table-body") as HTMLTableSectionElement,
  retryMissedLinkElement: document.getElementById("btn-retry-missed") as HTMLAnchorElement,
};

interface ParsedResults {
  correct: number;
  total: number;
  missedLiterals: string[];
  showStrokeDiagrams: boolean;
  source: string | null;
  component: string | null;
  displaySeconds: string | null;
  togglePeek: string | null;
}

/**
 * Parses and validates review result query parameters (`correct`, `total`,
 * optional `missed`, and optional `display=strokes`) from the current URL.
 *
 * @param {URLSearchParams} params - Query parameters from `window.location.search`.
 * @return {ParsedResults | null} Parsed results on success, or `null` if
 * required numeric parameters are missing or malformed.
 */
function parseResultsParams(params: URLSearchParams): ParsedResults | null {
  const correctRaw = params.get("correct");
  const totalRaw = params.get("total");

  // Matches a non-empty string of ASCII digits (non-negative whole integer).
  const nonNegativeIntPattern = /^\d+$/;
  if (!correctRaw || !totalRaw ||
      !nonNegativeIntPattern.test(correctRaw) ||
      !nonNegativeIntPattern.test(totalRaw)) {
    return null;
  }

  const missedRaw = params.get("missed");
  const missedLiterals = missedRaw
    ? missedRaw.split(",").map(literal => literal.trim()).filter(literal => literal.length > 0)
    : [];

  return {
    correct: parseInt(correctRaw, 10),
    total: parseInt(totalRaw, 10),
    missedLiterals,
    showStrokeDiagrams: params.get("display") === "strokes",
    source: params.get("source"),
    component: params.get("component"),
    displaySeconds: params.get("display_seconds"),
    togglePeek: params.get("toggle_peek"),
  };
}

/**
 * Formats a kanji's readings into display lines layered by primary and other
 * readings (onyomi followed by kunyomi in each). Omits the "Other" line when
 * the kanji has no other readings.
 *
 * @param {Types.Kanji} kanji - Kanji record from IndexedDB.
 * @return {string[]} One entry per non-empty reading tier (Primary / Other).
 */
function formatKanjiReadings(kanji: Types.Kanji): string[] {
  const primary = [...(kanji.primary_onyomi || []), ...(kanji.primary_kunyomi || [])];
  const other = [...(kanji.other_onyomi || []), ...(kanji.other_kunyomi || [])];

  const lines: string[] = [];
  if (primary.length > 0) {
    lines.push(`Primary: ${primary.join(", ")}`);
  }
  if (other.length > 0) {
    lines.push(`Other: ${other.join(", ")}`);
  }
  return lines;
}

/**
 * Appends `lines` to `cellElement` separated by `<br>` elements.
 *
 * @param {HTMLTableCellElement} cellElement - Target table cell.
 * @param {string[]} lines - Text lines to render inside `cellElement`.
 */
function appendLinesToCell(cellElement: HTMLTableCellElement, lines: string[]): void {
  lines.forEach((line, index) => {
    if (index > 0) {
      cellElement.appendChild(document.createElement("br"));
    }
    cellElement.appendChild(document.createTextNode(line));
  });
}

/**
 * Builds a table row displaying a missed kanji literal or stroke diagram
 * (linked to its detail page), its readings, and its meanings.
 *
 * @param {string} literal - The missed kanji literal.
 * @param {Types.Kanji | undefined} kanji - The corresponding kanji record from
 * IndexedDB, if found.
 * @param {string | null} strokeSvg - Optional KanjiVG SVG markup to render in
 * place of the plain kanji literal.
 * @return {HTMLTableRowElement} The populated table row element.
 */
function createMissedKanjiRow(
  literal: string,
  kanji: Types.Kanji | undefined,
  strokeSvg: string | null
): HTMLTableRowElement {
  const rowElement = document.createElement("tr");

  const literalCellElement = document.createElement("td");
  const detailLinkElement = document.createElement("a");
  detailLinkElement.href = `material_detail.html?type=kanji&literal=${encodeURIComponent(literal)}`;
  detailLinkElement.setAttribute("aria-label", literal);

  if (strokeSvg) {
    detailLinkElement.className = "stroke-diagram-link";
    const diagramContainerElement = document.createElement("div");
    diagramContainerElement.className = "stroke-diagram-container";
    diagramContainerElement.innerHTML = strokeSvg;
    detailLinkElement.appendChild(diagramContainerElement);
  } else {
    const kbdElement = document.createElement("kbd");
    kbdElement.textContent = literal;
    detailLinkElement.appendChild(kbdElement);
  }
  literalCellElement.appendChild(detailLinkElement);

  const readingsCellElement = document.createElement("td");
  const meaningsCellElement = document.createElement("td");

  if (kanji) {
    appendLinesToCell(readingsCellElement, formatKanjiReadings(kanji));
    meaningsCellElement.textContent = kanji.meanings.join(", ");
  } else {
    readingsCellElement.textContent = "N/A";
    meaningsCellElement.textContent = "N/A";
  }

  rowElement.append(literalCellElement, readingsCellElement, meaningsCellElement);
  return rowElement;
}

/**
 * Loads kanji records (and optionally stroke diagrams) for missed literals
 * from IndexedDB and populates the missed kanji table.
 *
 * @param {string[]} missedLiterals - Kanji literals answered incorrectly.
 * @param {boolean} showStrokeDiagrams - When `true`, renders KanjiVG stroke
 * diagrams instead of plain kanji literals.
 */
async function renderMissedKanjiTable(
  missedLiterals: string[],
  showStrokeDiagrams: boolean
): Promise<void> {
  const db = await Loader.initDatabase();
  const [kanjiRecords, strokeSvgs] = await Promise.all([
    Promise.all(missedLiterals.map(literal => Database.getKanji(db, literal))),
    showStrokeDiagrams
      ? Promise.all(missedLiterals.map(literal => Database.getStrokeDiagramFor(db, literal)))
      : Promise.resolve(missedLiterals.map(() => null)),
  ]);

  for (let i = 0; i < missedLiterals.length; i++) {
    const literal = missedLiterals[i]!;
    const kanji = kanjiRecords[i];
    const strokeSvg = strokeSvgs[i] ?? null;
    const rowElement = createMissedKanjiRow(literal, kanji, strokeSvg);
    staticPageElements.missedTableBodyElement.appendChild(rowElement);
  }

  staticPageElements.missedSectionElement.classList.remove("not-displayed");
}

/**
 * Builds the URL to retry only the missed kanji for supported source modes
 * (challenge and handwriting), with no cap on misses. Returns `null` when
 * there are no missed kanji or the source mode does not support retrying.
 *
 * @param {ParsedResults} results - Parsed review results from URL parameters.
 * @return {string | null} Target retry URL, or `null` if unavailable.
 */
function buildRetryUrl(results: ParsedResults): string | null {
  if (results.missedLiterals.length === 0) {
    return null;
  }

  if (results.source === Constants.resultsSourceUrlParam.HANDWRITING) {
    const params = new URLSearchParams({
      content: "custom",
      literals: results.missedLiterals.join(","),
    });
    if (results.displaySeconds !== null) {
      params.set("display_seconds", results.displaySeconds);
    }
    if (results.togglePeek !== null) {
      params.set("toggle_peek", results.togglePeek);
    }
    return `handwriting_test.html?${params.toString()}`;
  }

  if (results.source === Constants.resultsSourceUrlParam.CHALLENGE) {
    const params = new URLSearchParams({
      mode: Constants.reviewModeUrlParam.CHALLENGE,
      content: "custom",
      literals: results.missedLiterals.join(","),
      component: results.component ?? "both",
    });
    return `review.html?${params.toString()}`;
  }

  return null;
}

/** Initializes the review results page from URL query parameters. */
async function init(): Promise<void> {
  for (const [key, element] of Object.entries(staticPageElements)) {
    if (!element) {
      StatusBar.show_error(`Initialization failed: required page element ${key} was not found.`);
      return;
    }
  }

  const params = new URLSearchParams(window.location.search);
  const results = parseResultsParams(params);
  if (!results) {
    StatusBar.show_error("Invalid or missing review results parameters in URL.");
    return;
  }

  if (results.total === 0) {
    staticPageElements.summaryElement.textContent = "No kanji were completed in this session.";
    return;
  }

  const percentage = Math.round((results.correct / results.total) * 100);
  staticPageElements.summaryElement.textContent =
    `Grade: ${percentage}% (${results.correct} / ${results.total} correct)`;

  const retryUrl = buildRetryUrl(results);
  if (retryUrl) {
    staticPageElements.retryMissedLinkElement.href = retryUrl;
    staticPageElements.retryMissedLinkElement.classList.remove("not-displayed");
  }

  if (results.missedLiterals.length > 0) {
    try {
      await renderMissedKanjiTable(results.missedLiterals, results.showStrokeDiagrams);
    } catch (err) {
      StatusBar.show_error(`Failed to load missed kanji details: ${err}`);
    }
  } else {
    staticPageElements.noMissedMessageElement.classList.remove("not-displayed");
  }
}

init();

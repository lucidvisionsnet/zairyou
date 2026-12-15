/* Populates the review results summary and missed kanji table in results.html. */

import * as Database  from "./database.js";
import * as Loader    from "./loader.js";
import * as StatusBar from "./statusBar.js";
import * as Types     from "./types.js";

const staticPageElements = {
  summaryElement: document.getElementById("results-summary") as HTMLParagraphElement,
  noMissedMessageElement: document.getElementById("no-missed-message") as HTMLParagraphElement,
  missedSectionElement: document.getElementById("missed-section") as HTMLElement,
  missedTableBodyElement: document.getElementById("missed-table-body") as HTMLTableSectionElement,
};

interface ParsedResults {
  correct: number;
  total: number;
  missedLiterals: string[];
}

/**
 * Parses and validates review result query parameters (`correct`, `total`,
 * and optional `missed`) from the current URL.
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
 * Builds a table row displaying a missed kanji literal (linked to its detail
 * page), its readings, and its meanings.
 *
 * @param {string} literal - The missed kanji literal.
 * @param {Types.Kanji | undefined} kanji - The corresponding kanji record from
 * IndexedDB, if found.
 * @return {HTMLTableRowElement} The populated table row element.
 */
function createMissedKanjiRow(literal: string, kanji: Types.Kanji | undefined): HTMLTableRowElement {
  const rowElement = document.createElement("tr");

  const literalCellElement = document.createElement("td");
  const detailLinkElement = document.createElement("a");
  detailLinkElement.href = `material_detail.html?type=kanji&literal=${encodeURIComponent(literal)}`;
  const kbdElement = document.createElement("kbd");
  kbdElement.textContent = literal;
  detailLinkElement.appendChild(kbdElement);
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
 * Loads kanji records for missed literals from IndexedDB and populates the
 * missed kanji table.
 *
 * @param {string[]} missedLiterals - Kanji literals answered incorrectly.
 */
async function renderMissedKanjiTable(missedLiterals: string[]): Promise<void> {
  const db = await Loader.initDatabase();
  const kanjiRecords = await Promise.all(
    missedLiterals.map(literal => Database.getKanji(db, literal))
  );

  for (let i = 0; i < missedLiterals.length; i++) {
    const literal = missedLiterals[i]!;
    const kanji = kanjiRecords[i];
    const rowElement = createMissedKanjiRow(literal, kanji);
    staticPageElements.missedTableBodyElement.appendChild(rowElement);
  }

  staticPageElements.missedSectionElement.classList.remove("not-displayed");
}

/**
 * Attaches keyboard shortcut handling so pressing `Enter` returns to
 * `index.html` unless a link or button currently has focus.
 */
function attachEventListeners(): void {
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") {
      return;
    }
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLAnchorElement || activeElement instanceof HTMLButtonElement) {
      return;
    }
    event.preventDefault();
    window.location.href = "index.html";
  });
}

/** Initializes the review results page from URL query parameters. */
async function init(): Promise<void> {
  attachEventListeners();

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

  if (results.missedLiterals.length > 0) {
    try {
      await renderMissedKanjiTable(results.missedLiterals);
    } catch (err) {
      StatusBar.show_error(`Failed to load missed kanji details: ${err}`);
    }
  } else {
    staticPageElements.noMissedMessageElement.classList.remove("not-displayed");
  }
}

init();

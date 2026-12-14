/** Functionality for kanji and radical tables and rescheduling in materials.html. */

// @todo(orphen): Allow filtering by user meanings.

import * as Constants from "./constants.js";
import * as Database  from "./database.js";
import * as StatusBar from "./statusBar.js";
import * as Types     from "./types.js";
import * as wanakana  from "wanakana";

let db: IDBDatabase | null = null;

// In-memory caches loaded on `init()` so filtering all 2,136 kanji is instant
// without issuing per-row IndexedDB reads.
let allKanjiMap = new Map<string, Types.Kanji>();
let userKanjiMap = new Map<string, Types.KanjiState>();
const groupByLiteral = new Map<string, string>();
let radicalMap: Record<string, number> = {};

// Tracks literals selected in Reschedule Mode across filter changes.
const selectedLiterals = new Set<string>();

const staticPageElements = {
  filterGroupElement: document.getElementById("filter-group") as HTMLSelectElement,
  filterIntervalElement: document.getElementById("filter-interval") as HTMLSelectElement,
  filterFieldElement: document.getElementById("filter-field") as HTMLSelectElement,
  kanjiSearchElement: document.getElementById("kanji-search") as HTMLInputElement,
  filterButtonElement: document.getElementById("filter-button") as HTMLDivElement,
  filterStatusElement: document.getElementById("filter-status") as HTMLElement,
  clearFiltersLinkElement: document.getElementById("clear-filters-link") as HTMLAnchorElement,
  rescheduleModeToggleElement: document.getElementById("reschedule-mode-toggle") as HTMLInputElement,
  rescheduleBarElement: document.getElementById("reschedule-bar") as HTMLElement,
  selectedCountElement: document.getElementById("selected-count") as HTMLElement,
  clearSelectionLinkElement: document.getElementById("clear-selection-link") as HTMLAnchorElement,
  rescheduleIntervalElement: document.getElementById("reschedule-interval") as HTMLSelectElement,
  rescheduleDueNowElement: document.getElementById("reschedule-due-now") as HTMLInputElement,
  rescheduleButtonElement: document.getElementById("reschedule-button") as HTMLButtonElement,
  kanjiTablePlaceholderElement: document.getElementById("kanji-table-placeholder") as HTMLElement,
  kanjiTableElement: document.getElementById("kanji-table") as HTMLTableElement,
  kanjiTableBodyElement: document.getElementById("kanji-table-body") as HTMLTableSectionElement,
  selectAllVisibleElement: document.getElementById("select-all-visible") as HTMLInputElement,
  radicalsBodyElement: document.getElementById("radicals-body") as HTMLTableSectionElement,
  confirmDialogElement: document.getElementById("reschedule-confirm-dialog") as HTMLDialogElement,
  confirmDialogCloseElement: document.getElementById("reschedule-dialog-close") as HTMLButtonElement,
  confirmSummaryElement: document.getElementById("reschedule-confirm-summary") as HTMLParagraphElement,
  confirmPreviewElement: document.getElementById("reschedule-confirm-preview") as HTMLDivElement,
  confirmCancelButtonElement: document.getElementById("reschedule-cancel-button") as HTMLButtonElement,
  confirmRescheduleButtonElement: document.getElementById("reschedule-confirm-button") as HTMLButtonElement,
};

/** Initializes the materials page, caches DB data, and renders tables. */
async function init() {
  for (const [key, element] of Object.entries(staticPageElements)) {
    if (!element) {
      StatusBar.show_error(`Initialization failed: required page element ${key} was not found.`);
      return;
    }
  }

  db = await Database.init();

  populateFilterAndRescheduleDropdowns();
  updateDueNowToggleState();
  attachEventListeners();

  showKanjiTablePlaceholder(true);
  await loadMaterialAndRenderTables();
  showKanjiTablePlaceholder(false);
}

/**
 * Populates the Curriculum Group, Current Interval, and Target Interval
 * `<select>` dropdowns from `Constants`.
 */
function populateFilterAndRescheduleDropdowns() {
  for (const [groupKey, displayLabel] of Object.entries(Constants.groupDisplay)) {
    const optionElement = document.createElement("option");
    optionElement.value = groupKey;
    optionElement.textContent = displayLabel;
    staticPageElements.filterGroupElement.appendChild(optionElement);
  }

  const orderedIntervals = Object.values(Constants.interval);
  for (const intervalValue of orderedIntervals) {
    const label = Constants.intervalDisplay[intervalValue];

    const filterOptionElement = document.createElement("option");
    filterOptionElement.value = `${intervalValue}`;
    filterOptionElement.textContent = label;
    staticPageElements.filterIntervalElement.appendChild(filterOptionElement);

    const targetOptionElement = document.createElement("option");
    targetOptionElement.value = `${intervalValue}`;
    targetOptionElement.textContent = label;
    staticPageElements.rescheduleIntervalElement.appendChild(targetOptionElement);
  }
}

/**
 * Returns whether `intervalId` participates in SRS time scheduling (i.e., has
 * an `availableAt` timestamp).
 *
 * @param {Constants.IntervalValue} intervalId - Interval ID to inspect.
 * @return {boolean} `true` for active SRS intervals.
 */
function isSchedulableInterval(intervalId: Constants.IntervalValue): boolean {
  return intervalId !== Constants.interval.NEW &&
         intervalId !== Constants.interval.COMPLETE &&
         intervalId !== Constants.interval.SUSPENDED;
}

/**
 * Enables or disables the "Make due immediately" switch based on whether the
 * currently selected target interval participates in SRS scheduling.
 */
function updateDueNowToggleState() {
  const targetInterval = parseInt(staticPageElements.rescheduleIntervalElement.value, 10) as Constants.IntervalValue;
  const schedulable = isSchedulableInterval(targetInterval);
  staticPageElements.rescheduleDueNowElement.disabled = !schedulable;
  if (!schedulable) {
    staticPageElements.rescheduleDueNowElement.checked = false;
  }
}

/**
 * Toggles visibility between the loading placeholder and the kanji table.
 *
 * @param {boolean} show - `true` to show the loading placeholder and hide the
 * table; `false` to show the table.
 */
function showKanjiTablePlaceholder(show: boolean) {
  staticPageElements.kanjiTablePlaceholderElement.classList.toggle("not-displayed", !show);
  staticPageElements.kanjiTableElement.classList.toggle("not-displayed", show);
}

/** Wires event listeners for filtering, selection, rescheduling, and modal confirmation. */
function attachEventListeners() {
  staticPageElements.filterGroupElement.addEventListener("change", () => filterKanjiTable());
  staticPageElements.filterIntervalElement.addEventListener("change", () => filterKanjiTable());
  staticPageElements.kanjiSearchElement.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { filterKanjiTable(); }
  });
  staticPageElements.filterButtonElement.addEventListener("click", () => filterKanjiTable());
  staticPageElements.clearFiltersLinkElement.addEventListener("click", (event) => {
    event.preventDefault();
    clearFilters();
  });

  staticPageElements.rescheduleModeToggleElement.addEventListener("change", () => {
    setRescheduleMode(staticPageElements.rescheduleModeToggleElement.checked);
  });

  staticPageElements.rescheduleIntervalElement.addEventListener("change", () => {
    updateDueNowToggleState();
  });

  staticPageElements.clearSelectionLinkElement.addEventListener("click", (event) => {
    event.preventDefault();
    clearSelection();
  });

  staticPageElements.selectAllVisibleElement.addEventListener("change", () => {
    toggleSelectAllVisible(staticPageElements.selectAllVisibleElement.checked);
  });

  staticPageElements.kanjiTableBodyElement.addEventListener("change", (event) => {
    const target = event.target as HTMLElement | null;
    if (!target || !target.classList.contains("kanji-select")) {
      return;
    }
    const checkboxElement = target as HTMLInputElement;
    const literal = checkboxElement.dataset["literal"];
    if (!literal) {
      return;
    }
    if (checkboxElement.checked) {
      selectedLiterals.add(literal);
    } else {
      selectedLiterals.delete(literal);
    }
    updateSelectionUI();
  });

  staticPageElements.rescheduleButtonElement.addEventListener("click", () => {
    openRescheduleConfirmDialog();
  });

  staticPageElements.confirmDialogCloseElement.addEventListener("click", () => {
    staticPageElements.confirmDialogElement.close();
  });
  staticPageElements.confirmCancelButtonElement.addEventListener("click", () => {
    staticPageElements.confirmDialogElement.close();
  });
  staticPageElements.confirmRescheduleButtonElement.addEventListener("click", () => {
    void executeReschedule();
  });
}

/**
 * Loads all kanji, user kanji states, curriculum, and radicals from IndexedDB
 * into memory and renders both tables.
 */
async function loadMaterialAndRenderTables() {
  if (!db) {
    StatusBar.show_error("Can't load material and render tables: database is uninitialized.");
    return;
  }

  const [allKanjiList, userKanjiList, curriculum, radicalsList] = await Promise.all([
    Database.getAllKanji(db),
    Database.getAllUserKanjiStates(db),
    Database.getCurriculum(db),
    Database.getAllRadicals(db)
  ]) as [Types.Kanji[], Types.KanjiState[], Types.Curriculum, Types.Radical[]];

  allKanjiMap = new Map(allKanjiList.map(k => [k.literal, k]));
  userKanjiMap = new Map(userKanjiList.map(u => [u.literal, u]));
  radicalMap = Object.fromEntries(radicalsList.map(r => [r.glyph, r.number])) as Record<string, number>;

  groupByLiteral.clear();
  for (const [groupKey, literals] of Object.entries(curriculum)) {
    for (const literal of literals) {
      groupByLiteral.set(literal, groupKey);
    }
  }

  renderKanjiTable(curriculum);
  renderRadicalsTable(radicalsList);
}

/**
 * Renders the full kanji table in curriculum order.
 *
 * @param {Types.Curriculum} curriculum - Curriculum mapping group keys to kanji
 * literal arrays.
 */
function renderKanjiTable(curriculum: Types.Curriculum) {
  let html = "";
  Object.entries(curriculum).forEach(([_, curriculumGroup]) => {
    curriculumGroup.forEach(literal => {
      const kanjiState = userKanjiMap.get(literal);
      const interval = kanjiState ? kanjiState.intervalId : Constants.interval.NEW;

      let intervalText = "Unknown";
      if (interval >= Constants.interval.NEW) {
        intervalText = Constants.intervalDisplay[interval];
      }

      html += `
        <tr data-literal="${literal}">
          <td class="select-col">
            <input type="checkbox" class="kanji-select" data-literal="${literal}" aria-label="Select ${literal}" />
          </td>
          <td>
            <a href="material_detail.html?type=kanji&literal=${literal}">
              <kbd>${literal}</kbd>
            </a>
          </td>
          <td class="interval-cell">${intervalText}</td>
        </tr>
      `;
    });
  });

  staticPageElements.kanjiTableBodyElement.innerHTML = html;
}

/**
 * Renders the Kangxi radicals table, omitting radicals with zero jouyou kanji.
 *
 * @param {Types.Radical[]} radicalsList - Radicals loaded from IndexedDB.
 */
function renderRadicalsTable(radicalsList: Types.Radical[]) {
  staticPageElements.radicalsBodyElement.innerHTML = "";

  for (const radical of radicalsList) {
    // Don't advertise radicals that don't correspond to any jouyou kanji.
    if (radical.numRootInKanji === 0) { continue; }

    const row = document.createElement("tr");
    row.innerHTML = `
      <td><a href="material_detail.html?type=radical&number=${radical.number}">
        <kbd data-number="${radical.number}">${radical.glyph}</kbd>
      </a></td>
      <td>${radical.variants.map(r => r.glyph).join(", ")}</td>
      <td>${radical.number}</td>
    `;
    staticPageElements.radicalsBodyElement.appendChild(row);
  }
}

/**
 * Enables or disables Reschedule Mode, toggling visibility of the Reschedule
 * bar and checkbox column. Disabling clears any active selection.
 *
 * @param {boolean} enabled - `true` to enter Reschedule Mode; `false` to exit.
 */
function setRescheduleMode(enabled: boolean) {
  staticPageElements.rescheduleBarElement.classList.toggle("not-displayed", !enabled);
  staticPageElements.kanjiTableElement.classList.toggle("reschedule-mode", enabled);
  if (!enabled) {
    clearSelection();
  }
}

/** Clears all selected kanji literals and unchecks all row checkboxes. */
function clearSelection() {
  selectedLiterals.clear();
  const checkboxes = staticPageElements.kanjiTableBodyElement.querySelectorAll<HTMLInputElement>(".kanji-select");
  for (const checkboxElement of checkboxes) {
    checkboxElement.checked = false;
  }
  updateSelectionUI();
}

/**
 * Selects or deselects all currently visible (unfiltered) kanji rows.
 *
 * @param {boolean} selected - `true` to select visible rows; `false` to deselect.
 */
function toggleSelectAllVisible(selected: boolean) {
  const rows = staticPageElements.kanjiTableBodyElement.querySelectorAll<HTMLTableRowElement>("tr");
  for (const row of rows) {
    if (row.classList.contains("not-displayed")) {
      continue;
    }
    const literal = row.dataset["literal"];
    const checkboxElement = row.querySelector<HTMLInputElement>(".kanji-select");
    if (!literal || !checkboxElement) {
      continue;
    }
    checkboxElement.checked = selected;
    if (selected) {
      selectedLiterals.add(literal);
    } else {
      selectedLiterals.delete(literal);
    }
  }
  updateSelectionUI();
}

/**
 * Synchronizes the selection counter, Clear Selection link, Reschedule button
 * disabled state, and the header Select-All checkbox (checked / indeterminate).
 */
function updateSelectionUI() {
  const count = selectedLiterals.size;
  staticPageElements.selectedCountElement.textContent = `${count} selected`;
  staticPageElements.clearSelectionLinkElement.classList.toggle("not-displayed", count === 0);
  staticPageElements.rescheduleButtonElement.disabled = count === 0;

  let visibleCount = 0;
  let visibleSelectedCount = 0;
  const rows = staticPageElements.kanjiTableBodyElement.querySelectorAll<HTMLTableRowElement>("tr");
  for (const row of rows) {
    if (row.classList.contains("not-displayed")) {
      continue;
    }
    visibleCount++;
    const literal = row.dataset["literal"];
    if (literal && selectedLiterals.has(literal)) {
      visibleSelectedCount++;
    }
  }

  staticPageElements.selectAllVisibleElement.checked =
    visibleCount > 0 && visibleSelectedCount === visibleCount;
  staticPageElements.selectAllVisibleElement.indeterminate =
    visibleSelectedCount > 0 && visibleSelectedCount < visibleCount;
}

/** Resets all group, interval, and search filters and restores all kanji rows. */
function clearFilters() {
  staticPageElements.filterGroupElement.value = "";
  staticPageElements.filterIntervalElement.value = "";
  staticPageElements.kanjiSearchElement.value = "";
  filterKanjiTable();
}

// @todo(orphen): There is a graphical gotcha here. Because the table has the
// `striped` class, if we show only select rows, the every-other-row-is-striped
// pattern is typically going to be broken. Rows retain the shading assigned to
// their place in the full table. Maybe make this nicer. Turning off striping
// when filtering feels odd, though, especially if the filter turns up a lot
// of results.

/**
 * Filters `#kanji-table` synchronously using the active Curriculum Group,
 * Current Interval, and text search criteria (combined with logical AND).
 */
function filterKanjiTable() {
  const selectedGroup = staticPageElements.filterGroupElement.value;
  const selectedIntervalRaw = staticPageElements.filterIntervalElement.value;
  const selectedInterval = selectedIntervalRaw !== ""
    ? (parseInt(selectedIntervalRaw, 10) as Constants.IntervalValue)
    : null;
  const criteria = staticPageElements.kanjiSearchElement.value;
  const filterField = staticPageElements.filterFieldElement.value;

  const normalizeKana = (text: string): string => wanakana.toHiragana(text);
  const normalizedCriteria = criteria.toLowerCase().trim();
  const normalizedKanaCriteria = normalizeKana(normalizedCriteria);

  let textFilter = (_kanji: Types.Kanji): boolean => true;
  if (normalizedCriteria.length > 0) {
    switch (filterField) {
      case "literal":
        textFilter = (k: Types.Kanji) => k.literal === normalizedCriteria;
        break;
      case "radical":
        textFilter = (k: Types.Kanji) => {
          const radicalNumber = radicalMap[normalizedCriteria] || -1;
          return k.radical === radicalNumber;
        };
        break;
      case "meanings":
        textFilter = (k: Types.Kanji) => k.meanings.includes(normalizedCriteria);
        break;
      case "onyomi":
        textFilter = (k: Types.Kanji) => {
          const normalizedOnyomi = [...k.primary_onyomi, ...k.other_onyomi].map(normalizeKana);
          return normalizedOnyomi.includes(normalizedKanaCriteria);
        };
        break;
      case "kunyomi":
        textFilter = (k: Types.Kanji) => {
          const normalizedKunyomi = [...k.primary_kunyomi, ...k.other_kunyomi].map(normalizeKana);
          return normalizedKunyomi.includes(normalizedKanaCriteria);
        };
        break;
      case "readings":
        textFilter = (k: Types.Kanji) => {
          const normalizedOnyomi = [...k.primary_onyomi, ...k.other_onyomi].map(normalizeKana);
          const normalizedKunyomi = [...k.primary_kunyomi, ...k.other_kunyomi].map(normalizeKana);
          return [...normalizedOnyomi, ...normalizedKunyomi].includes(normalizedKanaCriteria);
        };
        break;
      default:
        StatusBar.show_error(`Can't filter the kanji table: invalid filter field: ${filterField}.`);
        return;
    }
  }

  let matches = 0;
  const rows = staticPageElements.kanjiTableBodyElement.querySelectorAll<HTMLTableRowElement>("tr");
  for (const row of rows) {
    const literal = row.dataset["literal"];
    if (!literal) {
      StatusBar.show_error("Can't filter the kanji table: a row is missing its data literal.");
      break;
    }
    const kanji = allKanjiMap.get(literal);
    if (!kanji) {
      StatusBar.show_error(`Can't filter the kanji table: no kanji info for ${literal}.`);
      break;
    }

    const matchesGroup = !selectedGroup || groupByLiteral.get(literal) === selectedGroup;
    const kanjiState = userKanjiMap.get(literal);
    const currentInterval = kanjiState ? kanjiState.intervalId : Constants.interval.NEW;
    const matchesInterval = selectedInterval === null || currentInterval === selectedInterval;
    const match = matchesGroup && matchesInterval && textFilter(kanji);

    matches += match ? 1 : 0;
    row.classList.toggle("not-displayed", !match);
  }

  const hasActiveFilter = selectedGroup !== "" || selectedInterval !== null || normalizedCriteria.length > 0;
  staticPageElements.filterStatusElement.classList.toggle("not-displayed", !hasActiveFilter);
  staticPageElements.filterStatusElement.textContent = `matches: ${matches}`;
  staticPageElements.clearFiltersLinkElement.classList.toggle("not-displayed", !hasActiveFilter);

  updateSelectionUI();
}

/**
 * Populates and opens the confirmation `<dialog>` summarizing the pending
 * reschedule operation before writing to IndexedDB.
 */
function openRescheduleConfirmDialog() {
  if (selectedLiterals.size === 0) {
    return;
  }

  const targetInterval = parseInt(staticPageElements.rescheduleIntervalElement.value, 10) as Constants.IntervalValue;
  const intervalLabel = Constants.intervalDisplay[targetInterval];
  const dueImmediately = staticPageElements.rescheduleDueNowElement.checked && isSchedulableInterval(targetInterval);

  let scheduleDetail = "";
  if (isSchedulableInterval(targetInterval)) {
    scheduleDetail = dueImmediately ? " (due immediately)" : ` (due in ${intervalLabel})`;
  }

  const count = selectedLiterals.size;
  staticPageElements.confirmSummaryElement.textContent =
    `Reschedule ${count} kanji to "${intervalLabel}"${scheduleDetail}?`;

  staticPageElements.confirmPreviewElement.replaceChildren();
  for (const literal of selectedLiterals) {
    const kbdElement = document.createElement("kbd");
    kbdElement.textContent = literal;
    staticPageElements.confirmPreviewElement.appendChild(kbdElement);
  }

  staticPageElements.confirmDialogElement.showModal();
}

/**
 * Computes the updated `Types.KanjiState` for a rescheduled kanji, preserving
 * any existing `userMeanings` and `userHint`.
 *
 * @param {string} literal - Kanji literal being rescheduled.
 * @param {Constants.IntervalValue} targetInterval - New SRS interval ID.
 * @param {boolean} dueImmediately - When `true` for active SRS intervals,
 * schedules `availableAt` to `now` instead of `now + duration`.
 * @param {string} now - Current ISO timestamp string.
 * @return {Types.KanjiState} The updated kanji state record.
 * @throws {Error} Thrown when no duration is defined for the target interval.
 */
function buildRescheduledKanjiState(
  literal: string,
  targetInterval: Constants.IntervalValue,
  dueImmediately: boolean,
  now: string
): Types.KanjiState {
  const existing = userKanjiMap.get(literal) ?? new Types.KanjiState(literal);

  if (targetInterval === Constants.interval.NEW) {
    return new Types.KanjiState(literal, {
      ...existing,
      intervalId: Constants.interval.NEW,
      lastReviewed: null,
      availableAt: null,
    });
  }

  if (targetInterval === Constants.interval.COMPLETE ||
      targetInterval === Constants.interval.SUSPENDED) {
    return new Types.KanjiState(literal, {
      ...existing,
      intervalId: targetInterval,
      availableAt: null,
    });
  }

  let availableAt: string;
  if (dueImmediately) {
    availableAt = now;
  } else {
    const duration = Constants.intervalDurations[targetInterval];
    if (!duration) {
      throw new Error(`No duration defined for interval ${targetInterval} for literal ${literal}.`);
    }
    availableAt = Temporal.Instant.from(now).add(duration).toString();
  }

  return new Types.KanjiState(literal, {
    ...existing,
    intervalId: targetInterval,
    lastReviewed: now,
    availableAt,
  });
}

/**
 * Commits the confirmed reschedule to IndexedDB in a single atomic transaction,
 * refreshes the table cells and active filters, and clears the selection.
 */
async function executeReschedule() {
  staticPageElements.confirmDialogElement.close();

  if (!db) {
    StatusBar.show_error("Failed to reschedule kanji: database is not initialized.");
    return;
  }
  if (selectedLiterals.size === 0) {
    return;
  }

  const targetInterval = parseInt(staticPageElements.rescheduleIntervalElement.value, 10) as Constants.IntervalValue;
  const intervalLabel = Constants.intervalDisplay[targetInterval];
  const dueImmediately = staticPageElements.rescheduleDueNowElement.checked && isSchedulableInterval(targetInterval);
  const literalsToUpdate = Array.from(selectedLiterals);
  const now = new Date().toISOString();

  try {
    const updatedStates = literalsToUpdate.map(literal =>
      buildRescheduledKanjiState(literal, targetInterval, dueImmediately, now)
    );

    const tx = Database.getTransaction(db, ["userKanji", "metadata"], "readwrite");
    const userKanjiStore = tx.objectStore("userKanji");
    for (const updatedState of updatedStates) {
      userKanjiStore.put(updatedState);
    }
    tx.objectStore("metadata").put({
      key: "userStateLastUpdatedAt",
      value: now,
    });

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error("Reschedule transaction aborted."));
    });

    for (const updatedState of updatedStates) {
      userKanjiMap.set(updatedState.literal, updatedState);
      const row = staticPageElements.kanjiTableBodyElement.querySelector<HTMLTableRowElement>(
        `tr[data-literal="${updatedState.literal}"]`
      );
      const intervalCellElement = row?.querySelector<HTMLTableCellElement>(".interval-cell");
      if (intervalCellElement) {
        intervalCellElement.textContent = intervalLabel;
      }
    }

    clearSelection();
    filterKanjiTable();
    StatusBar.show_success(`Rescheduled ${updatedStates.length} kanji to "${intervalLabel}".`);
  } catch (err) {
    StatusBar.show_error(`Failed to reschedule kanji: ${err}`);
  }
}

init();

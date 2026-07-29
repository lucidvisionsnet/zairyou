/** Functionality for kanji and radical tables in kanji_and_radicals.html. */
// @todo(orphen): Allow filtering by interval.
// @todo(orphen): Allow filtering by user meanings.
import * as Constants from "./constants.js";
import * as Database from "./database.js";
import * as Types from "./types.js";
import * as wanakana from "wanakana";
let db = null;
async function init() {
    db = await Database.init();
    attachEventListeners();
    await loadMaterialAndRenderTables();
}
function attachEventListeners() {
    const showKanjiButton = document.getElementById("btn-show-kanji");
    const showRadicalsButton = document.getElementById("btn-show-radicals");
    const searchInput = document.getElementById("kanji-search");
    const filterField = document.getElementById("filter-field");
    const exactReading = document.getElementById("exact-reading");
    if (!showKanjiButton || !showRadicalsButton || !searchInput || !filterField || !exactReading) {
        console.error("Couldn't get a handle to a required UI element.");
        return;
    }
    showKanjiButton.addEventListener("click", () => switchView("kanji"));
    showRadicalsButton.addEventListener("click", () => switchView("radicals"));
    searchInput.addEventListener("input", () => filterKanjiTable());
    filterField.addEventListener("change", () => filterKanjiTable());
    exactReading.addEventListener("change", () => filterKanjiTable());
}
async function loadMaterialAndRenderTables() {
    if (!db) {
        console.error("Database is uninitialized.");
        return;
    }
    const [kanjiList, userKanjiList, curriculum, radicalsList] = await Promise.all([
        Database.getAllKanji(db),
        Database.getAllUserKanjiStates(db),
        Database.getCurriculum(db),
        Database.getAllRadicals(db)
    ]);
    const userMap = new Map(userKanjiList.map(u => [u.literal, u]));
    const sortedKanji = getCurriculumOrderedKanji(kanjiList, curriculum);
    renderKanjiTable(sortedKanji, userMap, radicalsList);
    renderRadicalsTable(radicalsList);
}
function getCurriculumOrderedKanji(kanjiList, curriculum) {
    const kanjiMap = new Map(kanjiList.map(k => [k.literal, k]));
    const ordered = Object.entries(curriculum)
        .filter(([key]) => key.startsWith("group_"))
        .flatMap(([_, groupLiterals]) => groupLiterals)
        .map(literal => kanjiMap.get(literal))
        .filter((kanji) => !!kanji);
    return ordered;
}
function renderKanjiTable(kanjiList, userMap, radicalsList) {
    const tbody = document.getElementById("kanji-body");
    if (!tbody) {
        console.error("Failed to get a handle on kanji body UI element.");
        return;
    }
    tbody.innerHTML = "";
    kanjiList.forEach(kanji => {
        const state = userMap.get(kanji.literal);
        const interval = state ? state.intervalId : Constants.interval.NEW;
        let intervalText = "Unknown";
        if (interval >= Constants.interval.NEW) {
            intervalText = Constants.intervalDisplay[interval];
        }
        const row = document.createElement("tr");
        const radical = radicalsList[kanji.radical - 1];
        if (!radical) {
            console.error(`No such radical with number ${kanji.radical}.`);
            return;
        }
        row.innerHTML = `
      <td><span class="kanji-glyph" data-literal="${kanji.literal}">${kanji.literal}</span></td>
      <td>${radical.glyph}</td>
      <td>${kanji.meanings.slice(0, 2).join(", ")}</td>
      <td>${kanji.onyomi.slice(0, 2).join(", ")}</td>
      <td>${kanji.kunyomi.slice(0, 2).join(", ")}</td>
      <td>${kanji.grade}</td>
      <td>${intervalText}</td>
      <td>
        <button class="action-btn" data-literal="${kanji.literal}" data-action="reschedule">Reschedule</button>
      </td>
    `;
        tbody.appendChild(row);
    });
    tbody.querySelectorAll(".kanji-glyph").forEach(el => {
        el.addEventListener("click", (e) => {
            const span = e.target;
            const literal = span.dataset["literal"];
            window.location.href = `kanji_and_radical_detail.html?type=kanji&literal=${literal}`;
        });
    });
}
function renderRadicalsTable(radicalsList) {
    const tbody = document.getElementById("radicals-body");
    if (!tbody) {
        console.error("Couldn't get a handle to the radical tables body.");
        return;
    }
    tbody.innerHTML = "";
    for (const radical of radicalsList) {
        // Don't advertise radicals that don't correspond to any jouyou kanji.
        if (radical.numRootInKanji === 0) {
            continue;
        }
        const row = document.createElement("tr");
        row.innerHTML = `
      <td><span class="kanji-glyph" data-number="${radical.number}">${radical.glyph}</span></td>
      <td>${radical.variants.map(r => r.glyph).join(", ")}</td>
      <td>${radical.reading}</td>
      <td>${radical.meanings.join(", ")}</td>
      <td>${radical.number}</td>
    `;
        tbody.appendChild(row);
    }
    tbody.querySelectorAll(".kanji-glyph").forEach(el => {
        el.addEventListener("click", () => {
            const number = el.dataset["number"];
            window.location.href = `kanji_and_radical_detail.html?type=radical&number=${number}`;
        });
    });
}
function switchView(view) {
    const kanjiSection = document.getElementById("kanji-list-section");
    const radicalsSection = document.getElementById("radicals-list-section");
    const kanjiButton = document.getElementById("btn-show-kanji");
    const radicalsButton = document.getElementById("btn-show-radicals");
    if (!kanjiSection || !radicalsSection || !kanjiButton || !radicalsButton) {
        console.error("Couldn't get a handle to required UI elements.");
        return;
    }
    if (view === "kanji") {
        kanjiSection.style.display = "block";
        radicalsSection.style.display = "none";
        kanjiButton.classList.add("active");
        radicalsButton.classList.remove("active");
    }
    else {
        kanjiSection.style.display = "none";
        radicalsSection.style.display = "block";
        kanjiButton.classList.remove("active");
        radicalsButton.classList.add("active");
    }
}
function filterKanjiTable() {
    const queryElement = document.getElementById("kanji-search");
    const filterFieldElement = document.getElementById("filter-field");
    const exactReadingElement = document.getElementById("exact-reading");
    const rows = document.querySelectorAll("#kanji-body tr");
    if (!queryElement || !filterFieldElement || !exactReadingElement || !rows) {
        console.error("Couldn't get a handle to the required UI elements.");
        return;
    }
    const query = queryElement.value;
    const filterField = filterFieldElement.value;
    const exactReading = exactReadingElement.checked;
    // `toLowerCase` is also important when searching for kana, as WanaKana will
    // convert romaji entered in all caps to katakana.
    const q = query.toLowerCase().trim();
    rows.forEach(row => {
        const cells = row.cells;
        const normalizeKana = (text) => {
            return wanakana.toHiragana(text);
        };
        const getCellOrFail = (index) => {
            const cell = cells[index];
            if (!cell) {
                throw new Error(`${index} is not a valid cell number.`);
            }
            return cell;
        };
        let match = false;
        let normalizedText = "";
        let normalizedQuery = normalizeKana(q);
        switch (filterField) {
            case "literal":
                match = getCellOrFail(0).textContent.toLowerCase().includes(q);
                break;
            case "radical":
                match = getCellOrFail(1).textContent.toLowerCase().includes(q);
                break;
            case "meanings":
                match = getCellOrFail(2).textContent.toLowerCase().includes(q);
                break;
            case "onyomi":
                // WanaKana will convert ASCII commas to Japanese commas, and we don't
                // want to have to anticipate that, so we replace our
                // ASCII-comma-and-space separator with just a space.
                normalizedText = normalizeKana(getCellOrFail(3).textContent.replace(", ", " "));
                if (exactReading) {
                    match = normalizedText.split(" ").includes(normalizedQuery);
                }
                else {
                    match = normalizedText.includes(normalizedQuery);
                }
                break;
            case "kunyomi":
                normalizedText = normalizeKana(getCellOrFail(4).textContent.replace(", ", " "));
                if (exactReading) {
                    match = normalizedText.split(" ").includes(normalizedQuery);
                }
                else {
                    match = normalizedText.includes(normalizedQuery);
                }
                break;
            case "readings":
                const cell_3 = getCellOrFail(3);
                const cell_4 = getCellOrFail(4);
                if (cell_3.textContent && cell_4.textContent) {
                    normalizedText = normalizeKana((cell_3.textContent + ", " + cell_4.textContent).replace(", ", " "));
                }
                else {
                    normalizedText = normalizeKana((cell_3.textContent + cell_4.textContent).replace(", ", " "));
                }
                if (exactReading) {
                    match = normalizedText.split(" ").includes(normalizedQuery);
                }
                else {
                    match = normalizedText.includes(normalizedQuery);
                }
                break;
            case "grade":
                match = getCellOrFail(5).textContent.toLowerCase().includes(q);
                break;
            case "all":
            default:
                match = Array.from(cells).some(cell => cell.textContent.toLowerCase().includes(q));
                break;
        }
        row.style.display = match ? "" : "none";
    });
}
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => init());
}
else {
    init();
}
//# sourceMappingURL=kanji_and_radical_tables.js.map
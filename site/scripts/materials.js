/** Functionality for kanji and radical tables in materials.html. */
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
    showKanjiTablePlaceholder(true);
    await loadMaterialAndRenderTables();
    showKanjiTablePlaceholder(false);
}
function showKanjiTablePlaceholder(show) {
    const kanjiTablePlaceholder = document.getElementById("kanji-table-placeholder");
    const kanjiTable = document.getElementById("kanji-table");
    if (!kanjiTablePlaceholder || !kanjiTable) {
        console.error("Couldn't get a handle to the kanji table or placeholder.");
        return;
    }
    kanjiTablePlaceholder.classList.toggle("not-displayed", !show);
    kanjiTable.classList.toggle("not-displayed", show);
}
function attachEventListeners() {
    const kanjiSearch = document.getElementById("kanji-search");
    const filterButton = document.getElementById("filter-button");
    const filterField = document.getElementById("filter-field");
    if (!kanjiSearch || !filterButton || !filterField) {
        console.error("Couldn't get a handle to a required UI element.");
        return;
    }
    kanjiSearch.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            filterKanjiTable();
        }
    });
    filterButton.addEventListener("click", () => filterKanjiTable());
}
async function loadMaterialAndRenderTables() {
    if (!db) {
        console.error("Database is uninitialized.");
        return;
    }
    const [userKanjiList, curriculum, radicalsList] = await Promise.all([
        Database.getAllUserKanjiStates(db),
        Database.getCurriculum(db),
        Database.getAllRadicals(db)
    ]);
    const userKanjiMap = new Map(userKanjiList.map(u => [u.literal, u]));
    renderKanjiTable(curriculum, userKanjiMap);
    renderRadicalsTable(radicalsList);
}
// @todo(orphen): Show an indefinite progress bar while rendering.
function renderKanjiTable(curriculum, userKanjiMap) {
    const tableBody = document.getElementById("kanji-table-body");
    if (!tableBody) {
        console.error(`Failed to get a handle on the kanji table body.`);
        return;
    }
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
        <tr data-literal=${literal}>
          <td>
            <a href="material_detail.html?type=kanji&literal=${literal}">
            <kbd>${literal}</kbd>
          </a>
          </td>
          <td>${intervalText}</td>
        </tr>
      `;
        });
    });
    tableBody.innerHTML = html;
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
      <td><a href="material_detail.html?type=radical&number=${radical.number}">
        <kbd data-number="${radical.number}">${radical.glyph}</kbd>
      </a></td>
      <td>${radical.variants.map(r => r.glyph).join(", ")}</td>
      <td>${radical.number}</td>
    `;
        tbody.appendChild(row);
    }
}
// @todo(orphen): Add ability to search by grade (1-6, 8), Zairyou curriculum
// group, and interval.
// @todo(orphen): There is a graphical gotcha here. Because the table has the
// `striped` class, if we show only select rows, the every-other-row-is-stiped
// pattern is typically going to be broken. Rows retain the shading assigned to
// their place in the full table. Maybe make this nicer. Turning off striping
// when filtering feels odd, though, especially if the filter turns up a lot
// of results.
async function filterKanjiTable() {
    const criteriaInputElement = document.getElementById("kanji-search");
    const filterFieldElement = document.getElementById("filter-field");
    if (!criteriaInputElement || !filterFieldElement) {
        console.error("Couldn't get a handle to the required UI elements.");
        return;
    }
    const criteria = criteriaInputElement.value;
    const filterField = filterFieldElement.value;
    if (!db) {
        console.error("Database is not ready.");
        return;
    }
    // const kanjiMap = (await Database.getAllKanji(db)).map(k => [k.literal, k]);
    // const userStateMap = (await Database.getAllUserKanjiStates(db)).map(u => [u.literal, u]);
    const radicalMap = Object.fromEntries((await Database.getAllRadicals(db))
        .map(r => [r.glyph, r.number]));
    const normalizeKana = (text) => {
        return wanakana.toHiragana(text);
    };
    let normalizedCriteria = criteria.toLowerCase().trim();
    let normalizedKanaCriteria = normalizeKana(normalizedCriteria);
    // Build a filter.
    let filter = (k) => { k; return true; };
    if (normalizedCriteria.length) {
        switch (filterField) {
            case "literal":
                filter = (k) => k.literal === normalizedCriteria;
                break;
            case "radical":
                filter = (k) => {
                    const radicalNumber = radicalMap[normalizedCriteria] || -1;
                    return k.radical === radicalNumber;
                };
                break;
            case "meanings":
                filter = (k) => k.meanings.includes(normalizedCriteria);
                break;
            case "onyomi":
                filter = (k) => {
                    const normalizedOnyomi = [...k.primary_onyomi, ...k.other_onyomi].map(m => normalizeKana(m));
                    return normalizedOnyomi.includes(normalizedKanaCriteria);
                };
                break;
            case "kunyomi":
                filter = (k) => {
                    const normalizedKunyomi = [...k.primary_kunyomi, ...k.other_kunyomi].map(m => normalizeKana(m));
                    return normalizedKunyomi.includes(normalizedKanaCriteria);
                };
                break;
            case "readings":
                filter = (k) => {
                    const normalizedOnyomi = [...k.primary_onyomi, ...k.other_onyomi].map(m => normalizeKana(m));
                    const normalizedKunyomi = [...k.primary_kunyomi, ...k.other_kunyomi].map(m => normalizeKana(m));
                    return [...normalizedOnyomi, ...normalizedKunyomi].includes(normalizedKanaCriteria);
                };
                break;
            default:
                console.error(`Invalid filter field: ${filterField}.`);
                break;
        }
    }
    // To avoid UI thrashing, hide the table body while we are updating the
    // display properties of its rows. Restore the view when finished.
    showKanjiTablePlaceholder(true);
    // Apply the filter.
    let matches = 0;
    const rows = document.querySelectorAll("#kanji-table-body tr");
    for (const row of rows) {
        const literal = row.dataset["literal"];
        if (!literal) {
            console.error("Row is missing data literal in kanji table.");
            break;
        }
        // Trust that both the database is initialized (it is up above).
        const kanji = await Database.getKanji(db, literal);
        if (!kanji) {
            console.error(`No kanji info for ${literal}.`);
            break;
        }
        const match = filter(kanji);
        matches += match ? 1 : 0;
        row.classList.toggle("not-displayed", !match);
    }
    showKanjiTablePlaceholder(false);
    const filterStatus = document.getElementById("filter-status");
    if (!filterStatus) {
        console.error("Failed to get a handle on the filter status element.");
        return;
    }
    filterStatus.classList.toggle("not-displayed", !(normalizedCriteria.length > 0));
    filterStatus.innerHTML = `matches: ${matches}`;
}
init();
//# sourceMappingURL=materials.js.map
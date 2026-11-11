/** Functionality for editor.html. */
import * as Database from "./database.js";
let db = await Database.init();
const kanjiList = await Database.getAllKanji(db);
const kanjiMap = new Map(kanjiList.map(k => [k.literal, k]));
const kanjiListElement = document.getElementById("kanji-list");
const btnExport = document.getElementById("btn-export");
const btnImport = document.getElementById("btn-import");
async function init() {
    if (!kanjiListElement || !btnExport || !btnImport) {
        console.error("Couldn't get a handle to the required UI elements.");
        return;
    }
    btnExport.addEventListener("click", () => exportData());
    btnImport.addEventListener("click", () => importData());
}
function exportData() {
    const rows = document.querySelectorAll("#kanji-list tr");
    const exportedData = [];
    // Build data to export.
    rows.forEach(row => {
        const literalElement = row.querySelector(".kanji-literal");
        const onyomiElement = row.querySelector(".onyomi");
        const kunyomiElement = row.querySelector(".kunyomi");
        const examplesElement = row.querySelector(".examples");
        if (!literalElement || !onyomiElement || !kunyomiElement || !examplesElement) {
            console.error("Couldn't get a handle to the kanji item elements on a row.");
            return;
        }
        const kanji = literalElement.textContent.trim();
        const onyomiString = onyomiElement.value.trim();
        const onyomi = onyomiString === "" ? [] : onyomiString.split(",").map(i => i.trim());
        const kunyomiString = kunyomiElement.value.trim();
        const kunyomi = kunyomiString === "" ? [] : kunyomiString.split(",").map(i => i.trim());
        const examplesString = examplesElement.value.trim();
        const examples = examplesString === "" ? [] : examplesString.split(/[,，]/).map(i => i.trim());
        exportedData.push({ kanji, onyomi, kunyomi, examples });
    });
    // Export data.
    const blob = new Blob([JSON.stringify(exportedData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kanji-edits.json';
    link.click();
    URL.revokeObjectURL(url);
}
function importData() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (e) => {
        const files = e.target?.files;
        if (!files) {
            console.error("No file provided by user for import.");
            return;
        }
        const file = files[0];
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const result = event.target?.result;
                if (typeof result !== "string") {
                    console.error("Provided file appears to be binary, not text.");
                    return;
                }
                const imported = JSON.parse(result);
                // Build the UI. Only render kanji from the imported data that also
                // appear in our jouyou database. This is the first filter of mis-parsed
                // data from the MEXT PDF.
                let html = "";
                imported.forEach((kanji, index) => {
                    const internalKanjiData = kanjiMap.get(kanji.kanji);
                    if (!internalKanjiData) {
                        console.log(`Skipping imported kanji ${kanji.kanji} as it's not in our database.`);
                        return;
                    }
                    const innerHtml = `
          <tr>
            <td>
              <div class="kanji-literal">${kanji.kanji}</div>
              <small style="font-size:0.5rem;">${index + 1}</small>
            </td>
            <td>
              <input type="text" class="onyomi"   value="${kanji.onyomi.join(",").replaceAll("，", ",")}">
              <small>${internalKanjiData.onyomi}</small>
            </td>
            <td>
              <input type="text" class="kunyomi"  value="${kanji.kunyomi.join(",").replaceAll("，", ",")}">
              <small>${internalKanjiData.kunyomi}</small>
            </td>
            <td><textarea class="examples">${kanji.examples.join(",").replaceAll("，", ",")}</textarea></td>
          </tr>
          `;
                    html += innerHtml;
                });
                const importedMap = new Map(imported.map(k => [k.kanji, k]));
                kanjiList.forEach(kanji => {
                    if (!importedMap.has(kanji.literal)) {
                        console.log(`Missing ${kanji.literal} in imported data.`);
                    }
                });
                kanjiListElement.innerHTML = html;
                console.log("imported successfully");
            }
            catch (err) {
                console.log(`invalid JSON file; error: ${err}`);
            }
        };
        if (!file) {
            console.error("Can't read file as file handle is undefined.");
            return;
        }
        reader.readAsText(file);
    };
    input.click();
}
init();
//# sourceMappingURL=editor.js.map
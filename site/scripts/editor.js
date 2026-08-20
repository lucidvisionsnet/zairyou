/** Functionality for editor.html. */
import * as Database from "./database.js";
let db = null;
async function init() {
    db = await Database.init();
    // Fetch all kanji data from our database.
    const kanjiList = await Database.getAllKanji(db);
    // Build the UI.
    let html = "";
    kanjiList.forEach(kanji => {
        const innerHtml = `
    <tr data-literal="${kanji.literal}">
      <td class="kanji-literal">${kanji.literal}</td>
      <td><input type="text" class="onyomi"   value="" data-literal="${kanji.literal}" placeholder="onyomi"></td>
      <td><input type="text" class="kunyomi"  value="" data-literal="${kanji.literal}" placeholder="kunyomi"></td>
      <td><input type="text" class="examples" value="" data-literal="${kanji.literal}" placeholder="examples"></td>
    </tr>
    `;
        html += innerHtml;
    });
    const kanjiListElement = document.getElementById("kanji-list");
    const btnExport = document.getElementById("btn-export");
    const btnImport = document.getElementById("btn-import");
    if (!kanjiListElement || !btnExport || !btnImport) {
        console.error("Couldn't get a handle to the required UI elements.");
        return;
    }
    kanjiListElement.innerHTML = html;
    btnExport.addEventListener("click", () => exportData());
    btnImport.addEventListener("click", () => importData());
}
function exportData() {
    const rows = document.querySelectorAll("#kanji-list tr");
    const exportedData = new Map();
    let numRowsWithUserData = 0;
    // Build data to export.
    rows.forEach(row => {
        const literalData = row.dataset["literal"];
        if (!literalData) {
            console.error("Required kanji literal is missing.");
            return;
        }
        const literal = literalData;
        const onyomiElement = row.querySelector(".onyomi");
        const kunyomiElement = row.querySelector(".kunyomi");
        const examplesElement = row.querySelector(".examples");
        if (!onyomiElement || !kunyomiElement || !examplesElement) {
            console.error("Couldn't get a handle to the kanji item elements on a row.");
            return;
        }
        const onyomiString = onyomiElement.value.trim();
        const onyomi = onyomiString === "" ? [] : onyomiString.split(",").map(i => i.trim());
        const kunyomiString = kunyomiElement.value.trim();
        const kunyomi = kunyomiString === "" ? [] : kunyomiString.split(",").map(i => i.trim());
        const examplesString = examplesElement.value.trim();
        const examples = examplesString === "" ? [] : examplesString.split(/[,，]/).map(i => i.trim());
        exportedData.set(literal, { onyomi, kunyomi, examples });
        if (onyomi.length || kunyomi.length || examples.length) {
            numRowsWithUserData += 1;
        }
    });
    // Update progress.
    const totalKanji = rows.length;
    const percentComplete = Math.round((numRowsWithUserData / totalKanji) * 100);
    const progressElement = document.getElementById("progress");
    if (!progressElement) {
        console.error("Couldn't get a handle to the progress element.");
        return;
    }
    progressElement.innerHTML =
        `Completion: ${numRowsWithUserData} / ${totalKanji} (${percentComplete}%)`;
    progressElement.classList.toggle("not-displayed", false);
    // Export data.
    const blob = new Blob([JSON.stringify(Object.fromEntries(exportedData), null, 2)], { type: "application/json" });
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
                const rows = document.querySelectorAll("#kanji-list tr");
                rows.forEach(row => {
                    const literal = row.dataset["literal"];
                    if (!literal) {
                        console.log("Row has no corresponding kanji literal.");
                        return;
                    }
                    const match = imported[literal];
                    if (match) {
                        const onyomiInput = row.querySelector(".onyomi");
                        const kunyomiInput = row.querySelector(".kunyomi");
                        const examplesInput = row.querySelector(".examples");
                        if (!onyomiInput || !kunyomiInput || !examplesInput) {
                            console.error("Couldn't get a handle to a required input element.");
                            return;
                        }
                        onyomiInput.value = match.onyomi.join(", ") || "";
                        kunyomiInput.value = match.kunyomi.join(", ") || "";
                        examplesInput.value = match.examples.join(", ") || "";
                    }
                    else {
                        console.error(`missing row for ${literal}`);
                    }
                });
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
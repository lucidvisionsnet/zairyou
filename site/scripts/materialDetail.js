/** This script populates content in material_details.html. */
// @todo(orphen): Hook up event listeners on user meanings and user hints to
// write modifications into the database.
import * as Database from "./database.js";
import * as ItemHTML from "./itemHtml.js";
async function init() {
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    const literal = params.get("literal");
    const number = params.get("number");
    const contentDiv = document.getElementById("detail-content");
    if (!contentDiv) {
        console.error("Failed to get a handle on the detail content element.");
        return;
    }
    try {
        if (type === "kanji" && literal) {
            await renderKanjiDetail(literal, contentDiv);
        }
        else if (type === "radical" && number) {
            await renderRadicalDetail(parseInt(number), contentDiv);
        }
        else {
            contentDiv.innerHTML = '<p class="error">Invalid detail request.</p>';
        }
    }
    catch (err) {
        console.error(`error when selecting display type: ${err}`);
        contentDiv.innerHTML = `<p class="error">Failed to load detailed view.</p>`;
    }
}
async function renderKanjiDetail(literal, container) {
    const db = await Database.init();
    const config = new ItemHTML.KanjiInfoConfig({
        gradeFrequencyGroup: true,
        elements: true,
        readings: true,
        meanings: true,
        radical: true,
        strokeDiagram: true,
        userHint: true
    });
    const html = await ItemHTML.getKanjiInfoHTML(db, literal, config);
    container.innerHTML = `
    <div class="large-centered-kanji">${literal}</div>
    <article>
    ${html}
    </article>
  `;
}
async function renderRadicalDetail(radicalNumber, container) {
    const db = await Database.init();
    const radical = await Database.getRadical(db, radicalNumber);
    if (!radical) {
        container.innerHTML = `<p>No such radical number: ${radicalNumber}.`;
    }
    const html = await ItemHTML.getRadicalInfoHTML(db, radicalNumber);
    container.innerHTML = `
    <div class="large-centered-kanji">${radical.glyph}</div>
    <article>
    ${html}
    </article>
  `;
}
init();
//# sourceMappingURL=materialDetail.js.map
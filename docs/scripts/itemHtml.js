import * as Constants from "./constants.js";
import * as Database from "./database.js";
import * as Types from "./types.js";
export class KanjiInfoConfig {
    gradeFrequencyGroup = false;
    elements = false;
    readings = false;
    meanings = false;
    radical = false;
    strokeDiagram = false;
    userHint = false;
    constructor(props) {
        if (props) {
            Object.assign(this, props);
        }
    }
}
/**
 * @param {IDBDatabase} db - A handle to an IndexedDB database instance.
 * @param {string} literal - The kanji literal to fetch information for.
 * @param {KanjiInfoConfig} config - Configuration describing which kanji
 * information to include in the returned HTML.
 * @return {Promise<string>} A promise wrapping an HTML string containing kanji
 * info in the order properties are listed in `config`.
 */
export async function getKanjiInfoHTML(db, literal, config) {
    let userState = await Database.getUserStateForItem(db, literal);
    const kanji = await Database.getKanji(db, literal);
    if (!kanji) {
        throw new Error(`No kanji data for ${literal}.`);
    }
    let html = "";
    if (config.gradeFrequencyGroup) {
        const curriculum = await Database.getCurriculum(db);
        const group = Object.keys(curriculum)
            .find(key => curriculum[key].includes(literal));
        if (!group) {
            throw new Error("Failed to find kanji in curriculum.");
        }
        const groupDisplay = Constants.groupDisplay[group];
        let gradeFrequencyGroup = `
      <p>
        <small>Grade:</small> ${kanji.grade}<br />
        <small>Frequency:</small> ${kanji.frequency ?? "N/A"}<br />
        <small>Curriculum Group:</small> ${groupDisplay}<br />
      </p>
    `;
        html += gradeFrequencyGroup;
    }
    if (config.elements) {
        let elements = `
      <dl>
        <dt><small>Elements</small></dt>
        <dd>${kanji.elements.join(", ")}</dd>
      </dl>
    `;
        html += elements;
    }
    if (config.readings) {
        let readings = `
      <dl>
        <dt><small>Onyomi</small></dt>
          <dd><small>Primary:</small> ${(kanji.primary_onyomi || []).join(", ")}</dd>
          <dd><small>Other:</small> ${(kanji.other_onyomi || []).join(", ")}</dd>
        <dt><small>Kunyomi</small></dt>
          <dd><small>Primary:</small> ${(kanji.primary_kunyomi || []).join(", ")}</dd>
          <dd><small>Other:</small> ${(kanji.other_kunyomi || []).join(", ")}</dd>
      </dl>
    `;
        html += readings;
    }
    if (config.meanings) {
        let meanings = `
      <dl>
        <dt><small>Meanings</small></dt>
        <dd>${kanji.meanings.join(", ")}</dd>
      </dl>
    `;
        const userMeanings = `
      <small>User Meanings</small>
      <input type="text" id="user-meanings-input" value="${userState.userMeanings}"
             placeholder="add comma-separated meanings">
    `;
        html += meanings;
        html += userMeanings;
    }
    if (config.radical) {
        const radical = await Database.getRadical(db, kanji.radical);
        if (!radical) {
            throw new Error(`No radical corresponding to radical number ${kanji.radical}.`);
        }
        const radicalHtml = `
    <dl>
      <dt><small>Radical</small></dt>
      <dd>
        <a href="material_detail.html?type=radical&number=${radical.number}"><kbd>${radical.glyph}</kbd></a>
        ${radical.variants.length ? ` (${radical.variants.map(v => v.glyph).join(", ")})` : ""}
      </dd>
    </dl>
    `;
        html += radicalHtml;
    }
    if (config.strokeDiagram) {
        const svg = await Database.getStrokeDiagramFor(db, literal);
        const svgHtml = `
      <small>Stroke Diagram</small>
      <div class="stroke-diagram-container">
        ${svg}
      </div>
    `;
        html += svgHtml;
    }
    if (config.userHint) {
        const userHint = `
      <small>User Hint</small>
      <input type="text" id="user-hint-input" value="${userState.userHint}"
             placeholder="add your own hint">
    `;
        html += userHint;
    }
    return html;
}
/**
 * @param {IDBDatabase} db - A handle to an IndexedDB database instance.
 * @param {number} radicalNumber - The kangxi radical number to get info for.
 * @return {Promise<string>} A promise wrapping an HTML string containing
 * radical info.
 */
export async function getRadicalInfoHTML(db, radicalNumber) {
    const allKanji = await Database.getAllKanji(db);
    const radical = await Database.getRadical(db, radicalNumber);
    if (!radical) {
        throw new Error(`No such radical number in the database: ${radicalNumber}.`);
    }
    let variantLiterals = "";
    if (radical.variants.length) {
        variantLiterals = `
      <dt><small>Variants</small></dt>
      <dd>${radical.variants.map(v => v.glyph).join(", ")}</dd>
    `;
    }
    let variantsAndReadings = "";
    radical.variants.forEach(v => {
        variantsAndReadings += `${v.glyph}: ${v.reading}<br />`;
    });
    let rootOf = allKanji
        .filter(k => k.radical === radical.number)
        .map(k => `<a href="material_detail.html?type=kanji&literal=${k.literal}"><kbd>${k.literal}</kbd></a>`)
        .join("");
    const html = `
    <dl>
      ${variantLiterals}

      <dt><small>Kangxi Number</small></dt>
      <dd>${radical.number}</dd>

      <dt><small>Meanings</small></dt>
      <dd>${radical.meanings.join(", ")}</dd>

      <dt><small>Readings</small></dt>
      <dd>
        ${radical.glyph}: ${radical.reading}<br />
        ${variantsAndReadings}
      </dd>

      <dt><small>Root Of</small></dt>
      <dd><div class="kbd-badge-cloud">${rootOf}</div></dd>
    </dl>
  `;
    return html;
}
//# sourceMappingURL=itemHtml.js.map
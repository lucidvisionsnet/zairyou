import * as Database from "./database.js";
export class KanjiInfoConfig {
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
 * @return {Promise<string>} A promise wrapping a string containing info,
 * requested via `config`, for a kanji `literal`, in the order properties are
 * listed in `KanjiInfoConfig`. This info is meant to be nested in an HTML
 * `article`.
 */
export async function getKanjiInfoHTML(db, literal, config) {
    let userState = await Database.getUserStateForItem(db, literal);
    const fullKanjiData = await Database.getKanji(db, literal);
    if (!fullKanjiData) {
        throw new Error(`No kanji data for ${literal}.`);
    }
    let html = "";
    if (config.elements) {
        let elements = `
      <dl>
        <dt><small>Elements</small></dt>
        <dd>${fullKanjiData.elements.join(", ")}</dd>
      </dl>
    `;
        html += elements;
    }
    if (config.readings) {
        let readings = `
      <dl>
        <dt><small>Onyomi</small></dt>
          <dd>${(fullKanjiData.onyomi || []).join(", ")}</dd>
        <dt><small>Kunyomi</small></dt>
          <dd>${(fullKanjiData.kunyomi || []).join(", ")}</dd>
      </dl>
    `;
        html += readings;
    }
    if (config.meanings) {
        let meanings = `
      <dl>
        <dt><small>Meanings</small></dt>
        <dd>${fullKanjiData.meanings.join(", ")}</dd>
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
        const radical = await Database.getRadical(db, fullKanjiData.radical);
        if (!radical) {
            throw new Error(`No radical corresponding to radical number ${fullKanjiData.radical}.`);
        }
        let radicalString = `${radical.glyph}`;
        if (radical.variants.length) {
            radicalString += ` (${radical.variants.map(v => v.glyph).join(", ")})`;
        }
        radicalString += ` (${radical.meanings.join(", ")})`;
        const radicalHtml = `
    <dl>
      <dt><small>Radical</small></dt>
      <dd>${radicalString}</dd>
    </dl>
    `;
        html += radicalHtml;
    }
    if (config.strokeDiagram) {
        const svg = await Database.getStrokeDiagramFor(db, literal);
        const svgHtml = `
      <small>Stroke Diagram</small>
      <div>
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
//# sourceMappingURL=item_info.js.map
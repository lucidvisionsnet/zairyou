/** This script populates content in kanji_and_radical_detail.html. */

// @todo(orphen): Have a kanji's detail page link to its corresponding radical's
// detail page.
// @todo(orphen): Render user meanings.

import { Database  } from "./database.js";
import { Constants } from "./constants.js";

const KanjiAndRadicalDetailView = {
  async init() {
    const params = new URLSearchParams(window.location.search);
    const type = params.get("type");
    const literal = params.get("literal");
    const number = params.get("number");

    const content_div = document.getElementById("detail-content");

    try {
      if (type === "kanji" && literal) {
        await this.render_kanji_detail(literal, content_div);
      } else if (type === "radical" && number) {
        await this.render_radical_detail(parseInt(number), content_div);
      } else {
        content_div.innerHTML = '<p class="error">Invalid detail request.</p>';
      }
    } catch (err) {
      console.error(`kanji_and_radical_detail: error when selecting display type: ${err}`);
      content_div.innerHTML = `<p class="error">Failed to load detailed view.</p>`;
    }
  },

  async render_kanji_detail(literal, container) {
    const db = await Database.init();
    const kanji = await this.get_kanji_by_literal(db, literal);
    const radical = await this.get_radical_by_number(db, kanji.radical);
    if (!kanji) {
      container.innerHTML = `<p>No such kanji in the database: ${literal}</p>`;
      return;
    }

    const svg_data = await Database.get_stroke_diagram_for(db, literal);
    const svg = svg_data ? `<div class="stroke-diagram">${svg_data}</div>` : "<p>None.</p>";

    const curriculum = await Database.get_curriculum(db);
    const group = Object.keys(curriculum).find(key => curriculum[key].includes(literal));
    const group_display = Constants.GroupDisplay[group];

    container.innerHTML = `
      <h1 style="font-size: 6rem; margin: 0;">${kanji.literal}</h1>
      <p><strong>Grade:</strong> ${kanji.grade}</p>
      <p><strong>Frequency:</strong> ${kanji.frequency ?? "N/A"}</p>
      <p><strong>Curriculum Group:</strong> ${group_display}</p>

      <h2>Radical</h2>
      <p><span class="kanji-box">${radical.glyph}</span>
         ${radical.variants.length ? " (" + radical.variants.map(v => v.glyph).join(", ") + ")" : ""}
         (${radical.meanings.join(", ")})
      </p>

      <h2>Meanings</h2>
      <ul>${kanji.meanings.map(m => `<li>${m}</li>`).join("")}</ul>

      <h2>Onyomi</h2>
      <p>${kanji.onyomi.join(", ")}</p>

      <h2>Kunyomi</h2>
      <p>${kanji.kunyomi.join(", ")}</p>

      <h2>Stroke Diagram</h2>
      ${svg}

      <button onclick="history.back()">← Back</button>
    `;
  },

  async render_radical_detail(number, container) {
    const db = await Database.init();
    const kanji = await new Promise((resolve) => {
      const tx = Database.get_transaction(db, ["kanji"]);
      const req = tx.objectStore("kanji").getAll();
      req.onsuccess = () => resolve(req.result);
    });
    const radical = await this.get_radical_by_number(db, number);
    if (!radical) {
      container.innerHTML = `<p>No such radical number in the database: ${number}</p>`;
      return;
    }

    let variant_literals = "";
    if (radical.variants) {
      variant_literals = `<strong>Variants:</strong> ${radical.variants.map(v => v.glyph).join(", ")}`;
    }

    let variants_and_readings = "";
    radical.variants.forEach(v => {
      variants_and_readings += `<p>${v.glyph} (${v.reading})</p>`;
    });

    container.innerHTML = `
      <h1 style="font-size: 5rem;">${radical.glyph}</h1>
      <p>${variant_literals}</p>
      <p><strong>Radical number:</strong> ${radical.number}</p>

      <h2>Meanings</h2>
      <p>${radical.meanings.join(", ")}</p>

      <h2>Readings</h2>
      <p>${radical.glyph}: ${radical.reading}</p>
      ${variants_and_readings}

      <h2>Root Of</h2>
      <p>${kanji.filter(k => k.radical === radical.number).map(k => k.literal).join(", ")}</p>

      <button onclick="history.back()">← Back</button>
    `;
  },

  async get_kanji_by_literal(db, literal) {
    return new Promise((resolve, reject) => {
      const tx = Database.get_transaction(db, ["kanji"]);
      const req = tx.objectStore("kanji").get(literal);
      req.onsuccess = () => resolve(req.result); // req.result is an object or undefined.
      req.onerror = () => reject(req.error || new Error(`Failed to get kanji ${literal}`));
    });
  },

  async get_radical_by_number(db, number) {
    return new Promise((resolve, reject) => {
      const tx = Database.get_transaction(db, ["radicals"]);
      const req = tx.objectStore("radicals").get(number);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error(`Failed to get radical ${number}`));
    });
  },
};

KanjiAndRadicalDetailView.init();

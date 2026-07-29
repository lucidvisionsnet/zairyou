/** This script populates content in kanji_and_radical_detail.html. */

// @todo(orphen): Have a kanji's detail page link to its corresponding radical's
// detail page.
// @todo(orphen): Render user meanings.

import * as Constants from "./constants.js";
import * as Database  from "./database.js";
import * as Types     from "./types.js";

async function init() {
  const params = new URLSearchParams(window.location.search);
  const type = params.get("type");
  const literal = params.get("literal");
  const number = params.get("number");

  const contentDiv = document.getElementById("detail-content") as HTMLDivElement;
  if (!contentDiv) {
    console.error("Failed to get a handle on the detail content element.");
    return;
  }

  try {
    if (type === "kanji" && literal) {
      await renderKanjiDetail(literal, contentDiv);
    } else if (type === "radical" && number) {
      await renderRadicalDetail(parseInt(number), contentDiv);
    } else {
      contentDiv.innerHTML = '<p class="error">Invalid detail request.</p>';
    }
  } catch (err) {
    console.error(`error when selecting display type: ${err}`);
    contentDiv.innerHTML = `<p class="error">Failed to load detailed view.</p>`;
  }
}

async function renderKanjiDetail(literal: string, container: HTMLDivElement) {
  const db = await Database.init();

  const kanji = await getKanjiByLiteral(db, literal);
  if (!kanji) {
    container.innerHTML = `<p>No such kanji in the database: ${literal}</p>`;
    return;
  }

  const radical = await getRadicalByNumber(db, kanji.radical);
  if (!radical) {
    console.error(`No such radical "${kanji.radical}" in database.`);
    return;
  }

  const svgData = await Database.getStrokeDiagramFor(db, literal);
  const svg = svgData ? `<div class="stroke-diagram">${svgData}</div>` : "<p>None.</p>";

  const curriculum = await Database.getCurriculum(db);
  const group = (Object.keys(curriculum) as Array<keyof Types.Curriculum>)
                  .find(key => curriculum[key].includes(literal));
  if (!group) {
    console.error("Failed to find kanji in curriculum.");
    return;
  }
  const groupDisplay = Constants.groupDisplay[group];

  container.innerHTML = `
    <h1 style="font-size: 6rem; margin: 0;">${kanji.literal}</h1>
    <p><strong>Grade:</strong> ${kanji.grade}</p>
    <p><strong>Frequency:</strong> ${kanji.frequency ?? "N/A"}</p>
    <p><strong>Curriculum Group:</strong> ${groupDisplay}</p>

    <h2>Radical</h2>
    <p><span class="kanji-box">${radical.glyph}</span>
       ${radical.variants.length ? " (" + radical.variants.map(v => v.glyph).join(", ") + ")" : ""}
       (${radical.meanings.join(", ")})
    </p>

    <h2>Graphical Elements</h2>
    <p>${kanji.elements.join(", ")}</p>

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
}

async function renderRadicalDetail(number: number, container: HTMLDivElement) {
  const db = await Database.init();
  const kanji = await new Promise<Types.Kanji[]>((resolve) => {
    const tx = Database.getTransaction(db, ["kanji"]);
    const req = tx.objectStore("kanji").getAll();
    req.onsuccess = () => resolve(req.result);
  });
  const radical = await getRadicalByNumber(db, number);
  if (!radical) {
    container.innerHTML = `<p>No such radical number in the database: ${number}</p>`;
    return;
  }

  let variantLiterals = "";
  if (radical.variants) {
    variantLiterals = `<strong>Variants:</strong> ${radical.variants.map(v => v.glyph).join(", ")}`;
  }

  let variantsAndReadings = "";
  radical.variants.forEach(v => {
    variantsAndReadings += `<p>${v.glyph} (${v.reading})</p>`;
  });

  container.innerHTML = `
    <h1 style="font-size: 5rem;">${radical.glyph}</h1>
    <p>${variantLiterals}</p>
    <p><strong>Radical number:</strong> ${radical.number}</p>

    <h2>Meanings</h2>
    <p>${radical.meanings.join(", ")}</p>

    <h2>Readings</h2>
    <p>${radical.glyph}: ${radical.reading}</p>
    ${variantsAndReadings}

    <h2>Root Of</h2>
    <p>${kanji.filter(k => k.radical === radical.number).map(k => k.literal).join(", ")}</p>

    <button onclick="history.back()">← Back</button>
  `;
}

async function getKanjiByLiteral(db: IDBDatabase, literal: string): Promise<Types.Kanji | null> {
  return new Promise<Types.Kanji | null>((resolve, reject) => {
    const tx = Database.getTransaction(db, ["kanji"]);
    const req = tx.objectStore("kanji").get(literal);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error(`Failed to get kanji ${literal}`));
  });
}

async function getRadicalByNumber(db: IDBDatabase, number: number): Promise<Types.Radical | null> {
  return new Promise<Types.Radical | null>((resolve, reject) => {
    const tx = Database.getTransaction(db, ["radicals"]);
    const req = tx.objectStore("radicals").get(number);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error(`Failed to get radical ${number}`));
  });
}

init();

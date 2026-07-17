/** Functionality for kanji and radical tables in kanji_and_radicals.html. */

// @todo(orphen): Allow filtering by interval.
// @todo(orphen): Allow filtering by user meanings.

import { Database  } from "./database.js";
import { Constants } from "./constants.js";

const KanjiAndRadicalTables = {
  db: null,

  async init() {
    this.db = await Database.init();

    this.attach_event_listeners();
    await this.load_material_and_render_tables();
  },

  attach_event_listeners() {
    document.getElementById("btn-show-kanji").addEventListener("click", () => {
      this.switch_view("kanji");
    });

    document.getElementById("btn-show-radicals").addEventListener("click", () => {
      this.switch_view("radicals");
    });

    const search_input = document.getElementById("kanji-search");
    search_input.addEventListener("input", () => this.filter_kanji_table());

    const filter_field = document.getElementById("filter-field");
    filter_field.addEventListener("change", () => this.filter_kanji_table());

    const exact_reading = document.getElementById("exact-reading");
    exact_reading.addEventListener("change", () => this.filter_kanji_table());
  },

  async load_material_and_render_tables() {
    const [kanji_list, user_kanji_list, curriculum, radicals_list] = await Promise.all([
      this.get_all_kanji(),
      Database.get_all_user_kanji_states(this.db),
      Database.get_curriculum(this.db),
      this.get_all_radicals()
    ]);

    const user_map = new Map(user_kanji_list.map(u => [u.literal, u]));
    const sorted_kanji = this.get_curriculum_ordered_kanji(kanji_list, curriculum);

    this.render_kanji_table(sorted_kanji, user_map, radicals_list);
    this.render_radicals_table(radicals_list);
  },

  get_curriculum_ordered_kanji(kanji_list, curriculum) {
    if (!curriculum) return kanji_list;

    const kanji_map = new Map(kanji_list.map(k => [k.literal, k]));
    const ordered =[];

    Object.keys(curriculum)
      .filter(key => key.startsWith("group_"))
      .forEach(group_key => {
        const group_literals = curriculum[group_key];
        group_literals.forEach(literal => {
          if (kanji_map.has(literal)) {
            ordered.push(kanji_map.get(literal));
          }
        });
      });

    return ordered;
  },

  async get_all_kanji() {
    return new Promise((resolve, reject) => {
      const tx = Database.get_transaction(this.db, ["kanji"]);
      const store = tx.objectStore("kanji");
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  async get_all_radicals() {
    return new Promise((resolve, reject) => {
      const tx = Database.get_transaction(this.db, ["radicals"]);
      const store = tx.objectStore("radicals");
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  render_kanji_table(kanji_list, user_map, radicals_list) {
    const tbody = document.getElementById("kanji-body");
    tbody.innerHtml = "";

    kanji_list.forEach(kanji => {
      const state = user_map.get(kanji.literal);
      const interval = state ? state.interval_id : 0;

      let interval_text = "Unknown";
      if (interval >= Constants.Interval.NEW) {
        interval_text = Constants.IntervalDisplay[interval];
      }

      const row = document.createElement("tr");
      row.innerHTML = `
        <td><span class="kanji-glyph" data-literal="${kanji.literal}">${kanji.literal}</span></td>
        <td>${radicals_list[kanji.radical - 1].glyph}</td>
        <td>${kanji.meanings.slice(0, 2).join(", ")}</td>
        <td>${kanji.onyomi.slice(0, 2).join(", ")}</td>
        <td>${kanji.kunyomi.slice(0, 2).join(", ")}</td>
        <td>${kanji.grade}</td>
        <td>${interval_text}</td>
        <td>
          <button class="action-btn" data-literal="${kanji.literal}" data-action="reschedule">Reschedule</button>
        </td>
      `;
      tbody.appendChild(row);
    });

    tbody.querySelectorAll(".kanji-glyph").forEach(el => {
      el.addEventListener("click", (e) => {
        const literal = e.target.dataset.literal;
        window.location.href = `kanji_and_radical_detail.html?type=kanji&literal=${literal}`;
      });
    });
  },

  render_radicals_table(radicals_list) {
    const tbody = document.getElementById("radicals-body");
    tbody.innerHTML = "";

    for (const radical of radicals_list) {
      // Don't advertise radicals that don't correspond to any jouyou kanji.
      if (radical.num_root_in_kanji === 0) { continue; }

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
        const number = el.dataset.number;
        window.location.href = `kanji_and_radical_detail.html?type=radical&number=${number}`;
      });
    });
  },

  switch_view(view) {
    const kanji_section = document.getElementById("kanji-list-section");
    const radicals_section = document.getElementById("radicals-list-section");

    const kanji_button = document.getElementById("btn-show-kanji");
    const radicals_button = document.getElementById("btn-show-radicals");

    if (view === "kanji") {
      kanji_section.style.display = "block";
      radicals_section.style.display = "none";
      kanji_button.classList.add("active");
      radicals_button.classList.remove("active");
    } else {
      kanji_section.style.display = "none";
      radicals_section.style.display = "block";
      kanji_button.classList.remove("active");
      radicals_button.classList.add("active");
    }
  },

  filter_kanji_table() {
    const query = document.getElementById("kanji-search").value;
    const field = document.getElementById("filter-field").value;
    const exact_reading = document.getElementById("exact-reading").checked;
    const rows = document.querySelectorAll("#kanji-body tr");
    // `toLowerCase` is also important when searching for kana, as WanaKana will
    // convert romaji entered in all caps to katakana.
    const q = query.toLowerCase().trim();

    rows.forEach(row => {
      const cells = row.cells;

      const normalize_kana = (text) => {
        return wanakana.toHiragana(text);
      }

      let match = false;
      let normalized_text = "";
      let normalized_query = normalize_kana(q);
      switch (field) {
        case "literal":
          match = cells[0].textContent.toLowerCase().includes(q);
          break;
        case "radical":
          match = cells[1].textContent.toLowerCase().includes(q);
          break;
        case "meanings":
          match = cells[2].textContent.toLowerCase().includes(q);
          break;
        case "onyomi":
          // WanaKana will convert ASCII commas to Japanese commas, and we don't
          // want to have to anticipate that, so we replace our
          // ASCII-comma-and-space separator with just a space.
          normalized_text = normalize_kana(cells[3].textContent.replace(", ", " "));
          if (exact_reading) {
            match = normalized_text.split(" ").includes(normalized_query);
          } else {
            match = normalized_text.includes(normalized_query);
          }
          break;
        case "kunyomi":
          normalized_text = normalize_kana(cells[4].textContent.replace(", ", " "));
          if (exact_reading) {
            match = normalized_text.split(" ").includes(normalized_query);
          } else {
            match = normalized_text.includes(normalized_query);
          }
          break;
        case "readings":
          if (cells[3].textContent.length && cells[4].textContent.length) {
            normalized_text = normalize_kana((cells[3].textContent + ", " + cells[4].textContent).replace(", ", " "));
          } else {
            normalized_text = normalize_kana((cells[3].textContent + cells[4].textContent).replace(", ", " "));
          }
          if (exact_reading) {
            match = normalized_text.split(" ").includes(normalized_query);
          } else {
            match = normalized_text.includes(normalized_query);
          }
          break;
        case "grade":
          match = cells[5].textContent.toLowerCase().includes(q);
          break;
        case "all":
        default:
          match = Array.from(cells).some(cell =>
            cell.textContent.toLowerCase().includes(q)
          );
          break;
      }

      row.style.display = match ? "" : "none";
    });
  },
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => KanjiAndRadicalTables.init());
} else {
  KanjiAndRadicalTables.init();
}

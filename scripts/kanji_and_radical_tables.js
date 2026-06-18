/** Functionality for kanji and radical tables in kanji_and_radicals.html. */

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
    search_input.addEventListener("input", () => this.filter_kanji_table(search_input.value));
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

      let status_class = "status-new";
      let status_text = "New";

      if (interval === Constants.Interval.COMPLETE) {
        status_class = "status-complete";
        status_text = "Complete";
      } else if (interval === Constants.Interval.SUSPENDED) {
        status_class = "status-suspended";
        status_text = "Suspended";
      } else if (interval > Constants.Interval.NEW) {
        status_class = "status-learning";
        status_text = "Learning";
      }

      const row = document.createElement("tr");
      row.innerHTML = `
        <td><span class="kanji-glyph" data-literal="${kanji.literal}">${kanji.literal}</span></td>
        <td>${radicals_list[kanji.radical - 1].glyph}</td>
        <td>${kanji.meanings.slice(0, 2).join(", ")}</td>
        <td>${kanji.onyomi.slice(0, 2).join(", ")}</td>
        <td>${kanji.kunyomi.slice(0, 2).join(", ")}</td>
        <td>${kanji.grade}</td>
        <td class="${status_class}">${status_text}</td>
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

    radicals_list.forEach(radical => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td><span class="kanji-glyph" data-number="${radical.number}">${radical.glyph}</span></td>
        <td>${radical.variants.join(", ")}</td>
        <td>${radical.number}</td>
        <td>${radical.meanings.join(", ")}</td>
      `;
      tbody.appendChild(row);
    });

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

  filter_kanji_table(query) {
    const rows = document.querySelectorAll("#kanji-body tr");
    const q = query.toLowerCase().trim();

    rows.forEach(row => {
      const kanji_cell = row.cells[0].textContent;
      row.style.display = kanji_cell.includes(q) ? "" : "none";
    });
  },
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => KanjiAndRadicalTables.init());
} else {
  KanjiAndRadicalTables.init();
}

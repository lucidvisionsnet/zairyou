/** This code populates content in learn.html. */

import { Database  } from "./database.js";
import { Constants } from "./constants.js";

const Learn = {
  db: null,
  recommended_batch: [],
  selected_kanji: new Set(),

  async init() {
    this.db = await Database.init();
    await this.load_data();
    this.attach_event_listeners();
  },

  async load_data() {
    const curriculum = await Database.get_curriculum(this.db);
    const user_kanji_list = await Database.get_all_user_kanji_states(this.db);
    const user_map = new Map(user_kanji_list.map(u => [u.literal, u]));

    const unlearned = [];
    const all_kanji = await this.get_all_kanji();

    all_kanji.forEach(kanji => {
      const state = user_map.get(kanji.literal);
      if (!state || state.interval_id === Constants.Interval.NEW) {
        unlearned.push(kanji);
      }
    });

    const batch_size = await Database.get_user_configured_batch_size(this.db) ||
                       Constants.DEFAULT_BATCH_SIZE;
    console.log(`batch size: ${batch_size}`);
    this.recommended_batch = this.get_recommended_batch(curriculum, user_map, batch_size);
    this.render_recommended_batch(this.recommended_batch);

    this.render_unlearned_grid(unlearned, user_map);
  },

  async get_all_kanji() {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["kanji"]);
      const req = tx.objectStore("kanji").getAll();
      req.onsuccess = () => resolve(req.result);
    });
  },

  get_recommended_batch(curriculum, user_map, batch_size) {
    if (!curriculum) { return; }
    const batch = [];

    for (const group_key of Object.keys(curriculum).filter(k => k.startsWith("group_"))) {
      const group = curriculum[group_key];

      for (const literal of group) {
        const state = user_map.get(literal);
        const is_unlearned = !state || state.interval_id === Constants.Interval.NEW;

        if (is_unlearned) {
          batch.push({ literal });
          if (batch.length >= batch_size) {
            return batch;
          }
        }
      }
    }

    return batch;
  },

  render_recommended_batch(batch) {
    const container = document.getElementById("recommended-grid");
    container.innerHTML = "";
    const info = document.getElementById("batch-info");

    if (batch.length === 0) {
      info.textContent = "No new kanji to learn in curriculum.";
      return;
    }

    info.textContent = `Next ${batch.length} kanji in curriculum order:`;

    batch.forEach(item => {
      const div = document.createElement("div");
      div.className = "kanji-item";
      div.textContent = item.literal;
      container.appendChild(div);
    });
  },

  render_unlearned_grid(unlearned, user_map) {
    const container = document.getElementById("all-unlearned-grid");
    container.innerHTML = "";

    // Have to call this so that button states get reset in the event we are
    // being called again in the lifetime of the page.
    this.update_selection_ui();

    unlearned.forEach(kanji => {
      const div = document.createElement("div");
      div.className = "kanji-item selectable";
      div.textContent = kanji.literal;
      div.dataset.literal = kanji.literal;

      div.addEventListener("click", () => {
        if (this.selected_kanji.has(kanji.literal)) {
          this.selected_kanji.delete(kanji.literal);
          div.classList.remove("selected");
        } else {
          this.selected_kanji.add(kanji.literal);
          div.classList.add("selected");
        }
        this.update_selection_ui();
      });

      container.appendChild(div);
    });
  },

  update_selection_ui() {
    const count_element = document.getElementById("selected-count");
    const start_button = document.getElementById("btn-start-custom");
    const clear_button = document.getElementById("btn-clear-selection");

    const count = this.selected_kanji.size;

    count_element.textContent = `${count} selected`;

    start_button.disabled = count === 0;
    clear_button.disabled = count === 0;
  },

  attach_event_listeners() {
    document.getElementById("btn-start-recommended").addEventListener("click", () => {
      this.start_batch(this.recommended_batch.map(k => k.literal));
    });

    document.getElementById("btn-start-custom").addEventListener("click", () => {
      this.start_batch(Array.from(this.selected_kanji));
    });

    document.getElementById("btn-clear-selection").addEventListener("click", () => {
      this.selected_kanji.clear();
      this.load_data(); // Refresh the grid.
    });
  },

  async start_batch(literals) {
    if (literals.length === 0) return;

    const tx = Database.get_transaction(this.db, ["user_kanji"], "readwrite");
    const store = tx.objectStore("user_kanji");

    literals.forEach(literal => {
      store.put({
        literal,
        interval_id: Constants.Interval.NEW,
        previous_interval_id: null,
        last_reviewed: null,
        available_at: null,
      });
    });

    await new Promise(resolve => tx.oncomplete = resolve);
    await Database.update_user_state_last_update_time(this.db);

    const encoded = literals.join(",");
    window.location.href = `review.html?mode=${Constants.ReviewMode.LEARN}&literals=${encoded}`;
  },
};

Learn.init();

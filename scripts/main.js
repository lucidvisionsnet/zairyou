import { Database } from "./database.js";
import { Loader   } from "./loader.js";

export const App = {
  db: null,

  async init() {
    console.log("main: initializing application");

    try {
      this.db = await Database.init();
      console.log("main: database object stores are ready");

      await Loader.load_static_data();
      console.log("main: static data is loaded");

      this.render_progress_table();
      this.update_review_count();

      this.attach_event_listeners();

      console.log("main: application is fully initialized");
    } catch (err) {
      console.error("main: application initialization failed:", err);
      this.show_error("Failed to initialize the app. Try refreshing the page.");
    }
  },

  attach_event_listeners() {
    document.getElementById("btn-learn").addEventListener("click", () => {
      // @todo(orphen): Navigate to Learn page.
    });
    document.getElementById("btn-review").addEventListener("click", () => {
      // @todo(orphen): Navigate to Review page.
    });
    document.getElementById("btn-kanji").addEventListener("click", () => {
      // @todo(orphen): Navigate to Kanji page.
    });
    document.getElementById("btn-settings").addEventListener("click", ()  => {
      // @todo(orphen): Navigate to Settings page.
    });
  },

  async render_progress_table() {
    const curriculum = await Database.get_curriculum(this.db);
    if (!curriculum) {
      console.error("main: can't populate progress table; missing curriculum");
      return;
    }

    const user_kanji_list = await Database.get_all_user_kanji_states(this.db);
    const user_map = new Map(user_kanji_list.map(u => [u.literal, u]));

    const tbody = document.getElementById("progress-body");
    tbody.innerHTML = ""; // Clear any previous content.

    const group_keys = Object.keys(curriculum).filter(k => k.startsWith("group_"));
    group_keys.forEach(group_key => {
      const kanji_list = curriculum[group_key];
      const total = kanji_list.length;

      let new_count = 0;
      let complete_count = 0;
      let suspended_count = 0;

      kanji_list.forEach(literal => {
        const state = user_map.get(literal);
        if (!state || state.interval_id === 0) {
          new_count++;
        } else if (state.interval_id === 20) {
          complete_count++;
        } else if (state.interval_id === 30) {
          suspended_count++;
        }
      });

      // @todo(orphen): Populate the other columns and compute the percentage complete.
      const row = document.createElement("tr");
      row.innerHTML = `
        <td><strong>${group_key.replace("group_", "").replace("_", ".")}</strong></td>
        <td>${new_count}</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
        <td>${complete_count + suspended_count} (0%)</td>
      `;
      tbody.appendChild(row);
    });
  },

  async update_review_count() {
    // @todo(orphen): Query the database for user kanji items with `available_at <= now`.
    const count_element = document.getElementById("review-count");
    count_element.textContent = "0";
  },

  show_error(msg) {
    const error_div = document.createElement("div");
    error_div.style.cssText = "background:#fee; color:#c00; padding:1rem; margin:1rem; border-radius:6px;";
    error_div.textContent = msg;
    document.querySelector(".content").prepend(error_div);
  },
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => App.init());
} else {
  App.init();
}

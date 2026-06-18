import { Constants } from "./constants.js";
import { Database  } from "./database.js";
import { Loader    } from "./loader.js";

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

    const header = document.getElementById("progress-header");
    const header_row = document.createElement("tr");
    header_row.innerHTML = `
        <tr>
          <th>Group</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.NEW]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.HOURS_6]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.HOURS_12]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.DAYS_1]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.DAYS_2]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.DAYS_4]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.DAYS_8]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.DAYS_16]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.MONTHS_1]}</th>
          <th>${Constants.IntervalDisplay[Constants.Interval.MONTHS_2]}</th>
          <th>Done</th>
        </tr>
    `;
    header.appendChild(header_row);

    const user_kanji_list = await Database.get_all_user_kanji_states(this.db);
    const user_map = new Map(user_kanji_list.map(u => [u.literal, u]));

    const tbody = document.getElementById("progress-body");
    tbody.innerHTML = "";

    const group_keys = Object.keys(curriculum).filter(k => k.startsWith("group_"));
    group_keys.forEach(group_key => {
      const kanji_list = curriculum[group_key];
      const total = kanji_list.length;

      const interval_bucket = new Array(Constants.Interval.SUSPENDED + 1).fill(0);
      let percent_complete = 0.0;
      // Add 1 to count for both the complete and suspended interval. Since
      // the new interval has value `0`, it is conveniently not counted here.
      let effective_num_intervals = Constants.Interval.MONTHS_2 + 1;
      kanji_list.forEach(literal => {
        // For a given group of kanji, percentage complete is computed as follows.
        // Each item (kanji) contributes to the completion percentage as it moves
        // through the review intervals. If there are 10 items in a group, each
        // item is maximally worth 10% of the completion percentage for that
        // group. Completion percentage per item is weighted by the item's current
        // interval. "new" is weighted by 0.0, meaning no completion credit is
        // given. "completed" and "suspended" are weighted by 1.0, meaning full
        // credit.

        const state = user_map.get(literal);
        if (!state) {
          interval_bucket[Constants.Interval.NEW]++;
        } else if (state.interval_id < Constants.Interval.SUSPENDED) {
          interval_bucket[state.interval_id]++;

          if (state.interval_id === Constants.Interval.COMPLETE ||
              state.interval_id === Constants.Interval.SUSPENDED) {
            percent += (1.0 / total);
          } else {
            percent += (1.0 / total) * (state.interval_id / effective_num_intervals);
          }
        } else {
          console.error(`main: invalid interval ID ${state.interval_id} in state for kanji ${literal}`);
        }
      });

      const row = document.createElement("tr");
      const num_complete_suspended = interval_bucket[Constants.Interval.COMPLETE] +
                                     interval_bucket[Constants.Interval.SUSPENDED];
      row.innerHTML = `
        <td><strong>${group_key.replace("group_", "").replace("_", ".")}</strong></td>
        <td>${interval_bucket[Constants.Interval.NEW]}</td>
        <td>${interval_bucket[Constants.Interval.HOURS_6]}</td>
        <td>${interval_bucket[Constants.Interval.HOURS_12]}</td>
        <td>${interval_bucket[Constants.Interval.DAYS_1]}</td>
        <td>${interval_bucket[Constants.Interval.DAYS_2]}</td>
        <td>${interval_bucket[Constants.Interval.DAYS_4]}</td>
        <td>${interval_bucket[Constants.Interval.DAYS_8]}</td>
        <td>${interval_bucket[Constants.Interval.DAYS_16]}</td>
        <td>${interval_bucket[Constants.Interval.MONTHS_1]}</td>
        <td>${interval_bucket[Constants.Interval.MONTHS_2]}</td>
        <td>${num_complete_suspended} (${percent_complete}%)</td>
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

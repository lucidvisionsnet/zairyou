import { Constants } from "./constants.js";
import { Database  } from "./database.js";
import { Loader    } from "./loader.js";

export const App = {
  db: null,

  async init() {
    console.log("index: initializing application");

    try {
      this.db = await Database.init();
      console.log("index: database object stores are ready");

      await Loader.load_static_data();
      console.log("index: static data is loaded");

      this.render_progress_table();
      this.update_review_count();

      console.log("index: application is fully initialized");
    } catch (err) {
      console.error("index: application initialization failed:", err);
      this.show_error("Failed to initialize the app. Try refreshing the page.");
    }

    this.add_event_listeners();
    this.render_next_available_review_time();
  },

  add_event_listeners() {
    // If we don't re-render the table on page resize, the CSS media property
    // will change the display style of the wide and narrow tables, but we won't
    // build one or the other. So we react to window resize and re-render
    // on demand. We debounce rendering so that we don't react too aggressively.
    let resize_timeout = 0;

    // At least Safari on mobile will trigger a resize event on scroll because
    // the browser dynamically adds toolbars (address bar, bottom navigation).
    // This causes the app to snap the view position back to the top of the page
    // after we re-render the progress table. So, we filter resize events based
    // on whether the page width actually changed.
    let current_width = window.innerWidth;

    window.addEventListener("resize", () => {
      if (window.innerWidth === current_width) { return; }

      clearTimeout(resize_timeout);
      resize_timeout = setTimeout(() => {
        this.render_progress_table();
        current_width = window.innerWidth;
      }, 150);
    });
  },

  async render_next_available_review_time() {
    try {
      const user_kanji = await Database.get_all_user_kanji_states(this.db);
      const now = new Date();

      let earliest = null;
      for (const item of user_kanji) {
        if (item.available_at &&
            item.interval_id > Constants.Interval.NEW &&
            item.interval_id < Constants.Interval.COMPLETE) {
          const available = new Date(item.available_at);
          if (!earliest || available < earliest) {
            earliest = available;
          }
        }
      }

      const time_element = document.getElementById("next-review-time");
      if (!earliest) {
        // No reviews scheduled.
        time_element.style.display = "none";
        return;
      }

      const diff_ms = earliest - now;
      if (diff_ms <= 0) {
        // Reviews are available now. This is indicated by the review button
        // being enabled and the review count being shown in the button.
        time_element.style.display = "none";
        return;
      }

      const diff_hours = Math.ceil(diff_ms / (1000 * 60 * 60));

      const days_in_month = 30;
      const hours_in_day = 24;
      const hours_in_month = days_in_month * hours_in_day;

      if (diff_hours / hours_in_month > 1) {
        const diff_months = Math.ceil(diff_hours / hours_in_month);
        const unit = `month${diff_months > 1 ? "s" : ""}`;
        time_element.textContent = `Next review available in about ${diff_months} ${unit}.`;
      } else if (diff_hours / hours_in_day > 1) {
        const diff_days = Math.ceil(diff_hours / hours_in_day);
        const unit = `day${diff_days > 1 ? "s" : ""}`;
        time_element.textContent = `Next review available in about ${diff_days} ${unit}.`;
      } else {
        const unit = `hour${diff_hours > 1 ? "s" : ""}`;
        time_element.textContent = `Next review available in about ${diff_hours} ${unit}.`;
      }
    } catch (err) {
      console.error(`index: failed to determine time until next review: ${err}`);
    }
  },

  async render_progress_table() {
    const curriculum = await Database.get_curriculum(this.db);
    if (!curriculum) {
      console.error("index: can't populate progress table; missing curriculum");
      return;
    }

    const is_narrow_display = window.innerWidth < Constants.MIN_WIDE_WINDOW_SIZE_PX;

    let tbody = null;
    if (is_narrow_display) {
      const header = document.getElementById("progress-table-narrow-header");
      header.innerHTML = "";
      const header_row = document.createElement("tr");
      header_row.innerHTML = `
          <tr>
            <th>Group</th>
            <th>${Constants.IntervalDisplay[Constants.Interval.NEW]}</th>
            <th>Scheduled</th>
            <th>Completion</th>
          </tr>
      `;
      header.appendChild(header_row);
      tbody = document.getElementById("progress-table-narrow-body");
    } else {
      const header = document.getElementById("progress-table-wide-header");
      header.innerHTML = "";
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
            <th>Completion</th>
          </tr>
      `;
      header.appendChild(header_row);
      tbody = document.getElementById("progress-table-wide-body");
    }
    tbody.innerHTML = "";

    const user_kanji_list = await Database.get_all_user_kanji_states(this.db);
    const user_map = new Map(user_kanji_list.map(u => [u.literal, u]));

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
        } else if (state.interval_id <= Constants.Interval.SUSPENDED) {
          interval_bucket[state.interval_id]++;

          if (state.interval_id === Constants.Interval.COMPLETE ||
              state.interval_id === Constants.Interval.SUSPENDED) {
            percent_complete += (1.0 / total) * 100;
          } else {
            percent_complete += (1.0 / total) * (state.interval_id / effective_num_intervals) * 100;
          }
        } else {
          console.error(`index: invalid interval ID ${state.interval_id} in state for kanji ${literal}`);
        }
      });

      const row = document.createElement("tr");
      if (is_narrow_display) {
        const learning_count = total -
          interval_bucket[Constants.Interval.NEW] -
          interval_bucket[Constants.Interval.COMPLETE] -
          interval_bucket[Constants.Interval.SUSPENDED];

        row.innerHTML = `
          <td><strong>${Constants.GroupDisplay[group_key]}</strong></td>
          <td>${interval_bucket[Constants.Interval.NEW]}</td>
          <td>${learning_count}</td>
          <td>${Math.trunc(percent_complete)}%</td>
        `;
      } else {
        row.innerHTML = `
          <td><strong>${Constants.GroupDisplay[group_key]}</strong></td>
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
          <td>${Math.trunc(percent_complete)}%</td>
        `;
      }
      tbody.appendChild(row);
    });
  },

  async update_review_count() {
    try {
      const count = await Database.get_num_items_reviewable(this.db);
      const btn = document.querySelector('a[href="review.html"]');
      const review_button = document.getElementById("review-btn");

      review_button.textContent += ` (${count})`;

      if (count === 0) {
        btn.classList.add("disabled");
        btn.style.pointerEvents = "none";
        btn.style.opacity = "0.6";
      } else {
        btn.classList.remove("disabled");
        btn.style.pointerEvents = "auto";
        btn.style.opacity = "1";
      }
    } catch (err) {
      console.error(`index: failed to fetch number of items available for review: ${err}`);
    }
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

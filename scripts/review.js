/*
 * This script handles content on review.html.
 *
 * `Review` is a state machine with discrete states in `State`.
 *
 * In review mode, we populate a queue with items that are available for review
 * right now, determined by comparing the item's `available_at` property with
 * the current time. Once the user has accepted the grading provided for all
 * user answers given in review, the review is finished, and we navigate away.
 *
 * In learning mode, we assume the user has come from the Learn feature, and the
 * items to "review" are provided to us as parameters encoded in the URL. This
 * mode has two phases: study and review. In study, we present items in the
 * queue in order to the user, and the user advances through the items at their
 * leisure. After the user has advanced through all items, we switch to the
 * review phase which is similar to review mode except some features are
 * limited (ex: the user cannot override an answer) and the user must eventually
 * answer all prompts correctly to complete the review.
 *
 * In all forms of review, the user provides an answer, we determine its
 * correctness, and then the user has a chance to inspect additional item
 * information before accepting the grading.
 */

import { Constants } from "./constants.js";
import { Database  } from "./database.js";
import { Types     } from "./types.js";

const State = {
  LEARN_STATE_STUDY_PHASE: 0,
  LEARN_STATE_REVIEW_PHASE: 1,
  REVIEW_STATE: 2,
  CHALLENGE_STATE: 3,
}

const PromptedComponent = {
  READING: "reading",
  MEANING: "meaning",
}

/**
 * @param {Object} [props] - Properties to initialize the review state with.
 *   This function prints a warning if unsupported properties exist in the
 *   provided object. If the caller does not provide a property needed to
 *   initialize the object, a default value is used.
 *
 *   Properties:
 *   - meaning_correct: {bool}
 *   - meaning_accepted: {bool}
 *   - reading_correct: {bool}
 *   - reading_accepted: {bool}
 *   - suspended: {bool}
 *
 * @return {Object} A review state object with all properties set to default
 * values.
 */
function create_review_state({
  meaning_correct,
  meaning_accepted,
  reading_correct,
  reading_accepted,
  suspended,
  ...unsupported_keys} = {}
) {
  if (unsupported_keys.length) {
    console.error(`types: unsupported keys provided to create_user_state: ${unsupported_keys}`);
  }

  return {
    "meaning": {
      "correct":  meaning_correct  || false,
      "accepted": meaning_accepted || false
    },
    "reading": {
      "correct":  reading_correct  || false,
      "accepted": reading_accepted || false
    },
    "suspended": suspended || false,
  };
}

const Review = {
  db: null,
  /** Holds items to review. */
  queue: [],
  /** The item we are currently presenting to the user. */
  current_item: null,
  /** Tracks whether we are in answer-not-yet-graded or answer-graded state. */
  current_item_is_graded: false,
  /** If true, additional item information is rendered. */
  show_item_info: false,
  /** A `PromptedComponent` tracking which component we're asking for. */
  current_component: null,
  /** A `State` value representing the current state of the state machine. */
  state: null,
  /**
   * The index into our queue, used only when in the study phase of the learning
   * mode.
   */
  learn_state_study_index: 0,
  /**
   * Whether to repopulate the batch using the batch cache when the user
   * suspends items in the queue.
   */
  repopulate_batch: true,
  /**
   * A list of additional items that can be added to the queue in the event the
   * user suspends an item. This is only used in the learning state.
   */
  learn_batch_cache: [],
  /** This tracks the review state of items. kanji_literal -> review_state. */
  review_states: {},
  /**
   * All kanji from the backing database; we'll need this to look up readings,
   * meanings, etc. We keep the entire collection around in case the user
   * suspends many items, causing us to frequently repopulate our queue.
   */
  all_kanji: new Map(),
  /** The entire collection of radicals. Used when providing info about an item. */
  radicals: [],
  /**
   * The number of times a user can accept an incorrect answer in challenge mode
   * before the session is ended.
   */
  challenge_misses_remaining: 0,

  async init() {
    this.db = await Database.init();
    await this.load_full_kanji_data();
    await this.load_radical_data();

    const params = new URLSearchParams(window.location.search);
    const mode = params.get("mode");
    if (mode === Constants.ReviewModeUrlParam.LEARN) {
      this.state = State.LEARN_STATE_STUDY_PHASE;
    } else if (mode === Constants.ReviewModeUrlParam.LEARN_CUSTOM) {
      this.state = State.LEARN_STATE_STUDY_PHASE;
      this.repopulate_batch = false;
    } else if (mode === Constants.ReviewModeUrlParam.CHALLENGE) {
      this.state = State.CHALLENGE_STATE;
    } else {
      this.state = State.REVIEW_STATE;
    }

    if (this.state === State.REVIEW_STATE) {
      await this.load_due_items();
    } else if (this.state === State.LEARN_STATE_STUDY_PHASE) {
      this.show_item_info = true;
      await this.load_learn_batch();
    } else if (this.state === State.CHALLENGE_STATE) {
      await this.load_challenge_batch();
      this.challenge_misses_remaining = Number(params.get("max_incorrect")) - 1;
      document.getElementById("btn-suspend").style.display = "none";
    } else {
      console.error(`review: invalid state: ${this.state}`);
    }

    if (this.queue.length === 0) {
      document.getElementById("review-card").innerHTML =
        "<p>No items to review at this time.</p>";
      return;
    }

    this.attach_event_listeners();
    this.show_current_item();
  },

  async load_full_kanji_data() {
    const kanji_list = await this.get_all_kanji();
    this.all_kanji = new Map(kanji_list.map(k => [k.literal, k]));
  },

  get_all_kanji() {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["kanji"]);
      const req = tx.objectStore("kanji").getAll();
      req.onsuccess = () => resolve(req.result);
    });
  },

  async load_radical_data() {
    const radicals_list = await this.get_all_radicals();
    this.radicals = radicals_list.sort((a, b) => a.number - b.number);
  },

  get_all_radicals() {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(this.db, ["radicals"]);
      const req = tx.objectStore("radicals").getAll();
      req.onsuccess = () => resolve(req.result);
    });
  },

  attach_event_listeners() {
    const suspend_button = document.getElementById("btn-suspend");
    suspend_button.addEventListener("click", () => this.toggle_suspend());

    const override_button = document.getElementById("btn-override");
    override_button.addEventListener("click", () => {
      if ((this.state === State.REVIEW_STATE || this.state === State.CHALLENGE_STATE)
          && this.current_item_is_graded) {
        this.toggle_override();
      }
    });

    const show_info_button = document.getElementById("btn-show-info");
    show_info_button.addEventListener("click", () => this.toggle_item_info());

    const submit_button = document.getElementById("btn-submit");
    submit_button.addEventListener("click", () => this.handle_submit_or_continue());

    // Have to attach to `document`, not the user-facing `input`, here because
    // we disable that `input` when presenting the answer correctness. Disabling
    // stops the `keydown` event from triggering on the `input`.
    document.addEventListener("keydown", (e) => {
      // @todo(orphen): Figure out a cleaner way to avoid reacting when an
      // input has focus.
      const user_meanings_input = document.getElementById("user-meanings-input");
      const user_hint_input = document.getElementById("user-help-input");
      if ((user_meanings_input && user_meanings_input === document.activeElement) ||
          (user_hint_input && user_hint_input === document.activeElement)) {
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();
        this.handle_submit_or_continue();
      } else if (e.key.toLowerCase() === "o" &&
          (this.state === State.REVIEW_STATE || this.state === State.CHALLENGE_STATE)
           && this.current_item_is_graded) {
        this.toggle_override();
      } else if (e.key.toLowerCase() === "s" &&
                 (this.state === State.LEARN_STATE_STUDY_PHASE || this.current_item_is_graded)) {
        e.preventDefault();
        this.toggle_suspend();
      } else if (e.key.toLowerCase() === "i" && this.current_item_is_graded) {
        this.toggle_item_info();
      }
    });
  },

  async handle_submit_or_continue() {
    if (this.state === State.LEARN_STATE_STUDY_PHASE) {
      const item_suspended = this.review_states[this.current_item.literal]?.suspended === true;
      if (item_suspended) {
        // We need to adjust the queue. Save the state of the suspended item,
        // remove it from the queue.
        this.save_suspended_result(this.current_item);
        this.queue.splice(this.learn_state_study_index, 1);
        // We mutated item states to track suspended state. Have to clean up our
        // tracking artifacts.
        delete this.review_states[this.current_item.literal];

        if (this.repopulate_batch) {
          // Try to replace the suspended item in the queue with a new item.
          if (!this.learn_batch_cache.length) {
            const curriculum = await Database.get_curriculum(this.db);
            const user_kanji_list = await Database.get_all_user_kanji_states(this.db);
            const user_map = new Map(user_kanji_list.map(u => [u.literal, u]));
            const batch_size = 5;
            this.learn_batch_cache = Database.get_recommended_batch(curriculum, user_map, batch_size, this.queue);
          }
          this.queue.push(this.learn_batch_cache.shift());
        } else if (this.queue.length === 0) {
          // @todo(orphen): Consolidate exit handling.
          window.location.href = "index.html";
          return;
        }
      } else {
        this.learn_state_study_index++;
      }

      if (this.learn_state_study_index >= this.queue.length) {
        this.state = State.LEARN_STATE_REVIEW_PHASE;
        this.reset_for_next_item();
      }
      this.show_current_item();
    } else if (!this.current_item_is_graded && this.review_states[this.current_item.literal]?.suspended !== true) {
      await this.submit_answer();
    } else {
      this.advance();
    }
  },

  async submit_answer() {
    const input = document.getElementById("answer-input");
    const user_answer = input.value.trim();

    if (!user_answer) return;

    const correct_answer = await this.get_correct_answer();
    const is_correct = this.compare_answer(user_answer, correct_answer);

    const item_key = this.current_item.literal;
    if (!this.review_states[item_key]) {
      this.review_states[item_key] = create_review_state();
    }

    this.review_states[item_key][this.current_component] = {
      correct: is_correct,
      accepted: false,
    };

    input.classList.remove("correct", "incorrect");
    input.classList.add(is_correct ? "correct" : "incorrect");
    input.disabled = true;

    const override_button = document.getElementById("btn-override");
    const show_info_button = document.getElementById("btn-show-info");
    if (this.state === State.LEARN_STATE_STUDY_PHASE || this.state === State.LEARN_STATE_REVIEW_PHASE) {
      show_info_button.classList.remove("disabled");
    } else {
      override_button.classList.remove("disabled");
      show_info_button.classList.remove("disabled");
    }

    // If the user was showing item info before submitting their answer, the
    // item info display will be for a different state than we are now in.
    // Simply hide the item info.
    this.show_item_info = false;
    this.render_item_info();

    this.current_item_is_graded = true;

    document.getElementById("btn-submit").textContent = "continue";
  },

  async toggle_suspend() {
    if (!this.current_item) {
      console.error("review: tried to suspend an item, but there is no current item");
      return;
    }

    if (this.state === State.CHALLENGE_STATE) {
      return;
    }

    const item_key = this.current_item.literal;
    if (!this.review_states[item_key]) {
      this.review_states[item_key] = {};
      this.review_states[item_key].suspended = true;
    } else {
      this.review_states[item_key].suspended = !this.review_states[item_key].suspended;
    }

    const suspend_button = document.getElementById("btn-suspend");
    const answer_input = document.getElementById("answer-input");
    if (this.review_states[item_key].suspended) {
      suspend_button.innerHTML = "unsuspend";
      suspend_button.classList.add("suspended");
      answer_input.classList.add("suspended");
    } else {
      suspend_button.innerHTML = "suspend";
      suspend_button.classList.remove("suspended");
      answer_input.classList.remove("suspended");
    }
  },

  toggle_override() {
    if (!this.current_item_is_graded) { return; }
    if (this.review_states[this.current_item]?.suspended) { return; }

    const item_key = this.current_item.literal;
    const component = this.current_component;
    const state = this.review_states[item_key][component];

    state.correct = !state.correct;

    const input = document.getElementById("answer-input");
    input.classList.remove("correct", "incorrect");
    input.classList.add(state.correct ? "correct" : "incorrect");
  },

  toggle_item_info() {
    this.show_item_info = !this.show_item_info;
    this.render_item_info();
  },

  async render_item_info() {
    let info_container = document.getElementById("item-info");

    if (!this.show_item_info) {
      info_container.style.display = "none";
      return;
    }

    let user_state = await Database.get_user_state_for_item(this.db, this.current_item.literal);
    const full_kanji_data = this.all_kanji.get(this.current_item.literal);

    const radical = this.radicals[full_kanji_data.radical - 1];
    let radical_string = `${radical.glyph}`;
    if (radical.variants.length) {
      radical_string += ` (${radical.variants.map(v => v.glyph).join(", ")})`;
    }
    radical_string += ` (${radical.meanings.join(", ")})`;

    let readings = `
      <p><strong>Onyomi:</strong> ${(full_kanji_data.onyomi || []).join(", ")}</p>
      <p><strong>Kunyomi:</strong> ${(full_kanji_data.kunyomi || []).join(", ")}</p>
    `;
    let meanings = `
      <p><strong>Meanings:</strong> ${full_kanji_data.meanings.join(", ")}</p>
    `;

    const user_meanings = `
      <div class="user-section">
        <strong>User Meanings</strong>
        <input type="text" id="user-meanings-input" value="${user_state.user_meanings}"
               placeholder="(add comma-separated meanings here)">
      </div>
    `;

    const radical_html = `<p><strong>Radical:</strong> ${radical_string}</p>`;

    const svg = await Database.get_stroke_diagram_for(this.db, this.current_item.literal);
    const svg_html = `
      <p><strong>Stroke Diagram:</strong></p>
      <div class="stroke-diagram">
        ${svg}
      </div>
    `;

    const user_hint = `
      <div class="user-section">
        <strong>User Hint</strong>
        <input type="text" id="user-hint-input" value="${user_state.user_hint}"
               placeholder="(add your own hint here)">
      </div>
    `;


    let html = "";
    // The branch order here is important. Checking if the item is graded must
    // come after we check if we are in the learning phase but before we check
    // if we are testing for a specific component.
    if (this.state === State.LEARN_STATE_STUDY_PHASE) {
      html += meanings;
      html += user_meanings;
      html += readings;
      html += radical_html;
      html += svg_html;
      html += user_hint;
    } else if (!this.current_item_is_graded) {
      html += user_hint;
    } else if (this.current_component === PromptedComponent.READING) {
      html += readings;
      html += radical_html;
      html += svg_html;
      html += user_hint;
    } else {
      html += meanings;
      html += user_meanings;
      html += radical_html;
      html += svg_html;
      html += user_hint;
    }

    info_container.innerHTML = html;
    info_container.style.display = "block";

    this.configure_user_data_autosave();
  },

  configure_user_data_autosave() {
    const user_meanings_input = document.getElementById("user-meanings-input");
    if (user_meanings_input) {
      user_meanings_input.addEventListener("blur", async () => {
        const new_meanings = user_meanings_input.value.trim();

        let user_state = await Database.get_user_state_for_item(this.db, this.current_item.literal);
        const tx = Database.get_transaction(this.db, ["user_kanji"], "readwrite");
        const store = tx.objectStore("user_kanji");
        const new_state = Types.create_user_state(
          this.current_item.literal,
          { ...user_state, user_meanings: new_meanings }
        );
        store.put(new_state);

        await new Promise((resolve, reject) => {
          tx.oncomplete = () => { resolve(); };
          tx.onerror = () => {
            console.error(`review: error when saving user meanings: ${tx.error}`);
            reject(tx.error);
          };
        });
      });
    }

    const user_hint_input = document.getElementById("user-hint-input");
    if (user_hint_input) {
      user_hint_input.addEventListener("blur", async () => {
        const new_hint = user_hint_input.value.trim();

        let user_state = await Database.get_user_state_for_item(this.db, this.current_item.literal);
        const tx = Database.get_transaction(this.db, ["user_kanji"], "readwrite");
        const store = tx.objectStore("user_kanji");
        const new_state = Types.create_user_state(
          this.current_item.literal,
          { ...user_state, user_hint: new_hint }
        );
        store.put(new_state);

        await new Promise((resolve, reject) => {
          tx.oncomplete = () => { resolve(); };
          tx.onerror = () => {
            console.error(`review: error when saving user hint: ${tx.error}`);
            reject(tx.error);
          };
        });
      });
    }
  },

  advance() {
    const item_key = this.current_item.literal;
    const state = this.review_states[item_key];
    if (!state) {
      console.error("review: in `advance` but current item has no state");
    }
    const item_suspended = state.suspended === true;

    if (!this.current_item_is_graded && !item_suspended) { return; }

    if (item_suspended) {
      // No special logic.
    } else if (!state[this.current_component]) {
      console.error(`review: in "advance" but current item is missing component "${this.current_component}"`);
    } else if (this.state === State.LEARN_STATE_STUDY_PHASE || this.state === State.LEARN_STATE_REVIEW_PHASE) {
      // When learning, only mark an answer as accepted if the answer was
      // correct. In other words, require the user to get the answer correct.
      if (state[this.current_component].correct) {
        state[this.current_component].accepted = true;
      }
    } else {
      state[this.current_component].accepted = true;
    }

    if (this.state === State.CHALLENGE_STATE) {
      // @todo(orphen): Consolidate exit routine with the exit handling below,
      // likely by addressing the todo about not calling `get_next_item` to
      // check if we should finish.
      if (!state[this.current_component].correct) {
        this.challenge_misses_remaining -= 1;
        if (this.challenge_misses_remaining < 0) {
          // @todo(orphen): Implement a challenge results/statistics page?
          window.location.href = "index.html";
          return;
        }
      }
      // Don't touch any user progress when in challenge mode.
    } else if (item_suspended) {
      this.save_suspended_result(this.current_item);
    } else if (state.reading?.accepted && state.meaning?.accepted) {
      this.save_review_result(this.current_item, state);
    }

    // @perf(orphen): A bit inefficient to call this here. Track state globally
    // instead?
    if (this.get_next_item() === null) {
      window.location.href = "index.html";
      return;
    }

    this.reset_for_next_item();
    this.show_current_item();
  },

  async save_suspended_result(item) {
    let user_state = await Database.get_user_state_for_item(this.db, item.literal);
    const tx = Database.get_transaction(this.db, ["user_kanji"], "readwrite");
    const new_state = Types.create_user_state(
      item.literal,
      { ...user_state, interval_id: Constants.Interval.SUSPENDED }
    );
    tx.objectStore("user_kanji").put(new_state);

    await new Promise(resolve => tx.oncomplete = resolve);
    await Database.update_user_state_last_update_time(this.db);
  },

  async save_review_result(item, result) {
    const now = new Date().toISOString();
    let user_state = await Database.get_user_state_for_item(this.db, item.literal);

    const was_correct = result.reading.correct && result.meaning.correct;
    const incorrect_behavior = await Database.get_user_configured_incorrect_behavior(this.db);

    let new_interval = user_state.interval_id;

    if (was_correct) {
      new_interval = this.get_next_interval(user_state.interval_id, now, user_state.last_reviewed);
    } else {
      if (incorrect_behavior === Constants.IncorrectBehavior.PREVIOUS) {
        new_interval = Math.max(1, user_state.interval_id - 1);
      } else {
        new_interval = Constants.Interval.HOURS_6;
      }
    }

    const tx = Database.get_transaction(this.db, ["user_kanji"], "readwrite");
    const new_state = Types.create_user_state(
      item.literal,
      {
        ...user_state,
        interval_id: new_interval,
        last_reviewed: now,
        available_at: this.get_next_available_at(new_interval, now)
      }
    );
    tx.objectStore("user_kanji").put(new_state);

    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(new Error("transaction aborted"));
    });
    await Database.update_user_state_last_update_time(this.db);
  },

  get_next_interval(current_interval, now, last_reviewed) {
    if (current_interval >= Constants.Interval.MONTHS_2) {
      return Constants.Interval.COMPLETE;
    }

    if (last_reviewed === null) {
      return current_interval + 1;
    }

    // Compute potential multi-interval credit.
    const start_instant = Temporal.Instant.from(last_reviewed);
    const end_instant = Temporal.Instant.from(now);
    let accumulated_duration = end_instant.since(start_instant, { largestUnit: "hour" });

    // Keep this around for debugging's sake for now, until we build empirical
    // confidence with this function's implementation, introduce tests, etc.
    console.log(`previous interval: ${current_interval}, ` +
                `time since last review: ${accumulated_duration}`);

    let item_interval = current_interval;
    let candidate_duration = Constants.IntervalDurations[item_interval]

    // While our accumulated duration is 0 or positive...
    while (Temporal.Duration.compare(accumulated_duration, candidate_duration) >= 0) {
      item_interval += 1;
      if (item_interval > Constants.Interval.MONTHS_2) {
        item_interval = Constants.Interval.COMPLETE;
        break;
      }

      accumulated_duration = accumulated_duration.subtract(candidate_duration);
      candidate_duration = Constants.IntervalDurations[item_interval]
    }

    console.log(`next interval: ${item_interval}`);
    return item_interval;
  },

  get_next_available_at(interval_id, from_time_string) {
    if (interval_id == Constants.Interval.COMPLETE ||
        interval_id == Constants.Interval.SUSPENDED) {
      return null;
    }

    const duration = Constants.IntervalDurations[interval_id];
    if (!duration) {
      console.error("review: interval out of range for duration lookup");
    }

    // We intentionally do math on instants and not timezoned times because
    // Zairyou treats "one month" as 30 days.
    const from_instant = Temporal.Instant.from(from_time_string);
    const future_instant = from_instant.add(duration);
    return future_instant.toString();
  },

  reset_for_next_item() {
    this.current_item_is_graded = false;
    this.show_item_info = false;
    const input = document.getElementById("answer-input");
    input.disabled = false;
    input.classList.remove("correct", "incorrect", "suspended");
    document.getElementById("btn-submit").textContent = "submit";

    if (this.state !== State.CHALLENGE_STATE) {
      const suspend_button = document.getElementById("btn-suspend");
      suspend_button.style.display = "";
      suspend_button.innerHTML = "suspend";
      suspend_button.classList.remove("suspended");
    }
    document.getElementById("btn-override").style.display = "";
    document.getElementById("btn-show-info").style.display = "";

    const info = document.getElementById("item-info");
    info.style.display = "none";
  },

  async get_correct_answer() {
    if (!this.current_item) { return; }

    const kanji_data = this.all_kanji.get(this.current_item.literal);

    if (this.current_component === "reading") {
      const onyomi = (kanji_data.onyomi || []).map(r => wanakana.toHiragana(r));
      const kunyomi = (kanji_data.kunyomi || []).map(r => wanakana.toHiragana(r));
      return [...onyomi, ...kunyomi].join(",");
    } else {
      // @todo(orphen): Remove `this.all_kanji` entirely and always look up item
      // state on demand? See comment immediately below.

      // Can't rely on `this.all_kanji` because that state may be stale if the
      // user has added custom meanings to kanji during the review session.
      const user_state = await Database.get_user_state_for_item(this.db, this.current_item.literal);
      return [...kanji_data.meanings, user_state.user_meanings || ""].join(",");
    }
  },

  compare_answer(user_answer, correct_answers) {
    if (!user_answer || !correct_answers) { return false; }

    const user_answer_lower = user_answer.toLowerCase().trim();
    const possibilities = correct_answers.toLowerCase()
      .split(",")
      .map(a => a.trim())
      .filter(a => a.length > 0);

    return possibilities.some(correct => user_answer_lower === correct);
  },

  async load_due_items() {
    const now = new Date().toISOString();
    const user_kanji = await Database.get_all_user_kanji_states(this.db);

    this.queue = user_kanji.filter(item => {
      if (!item.available_at) {
        // An item in this state is likely suspended before having ever been
        // reviewed via SRS.
        return false;
      }

      let interval_ok = item.interval_id > Constants.Interval.NEW &&
                        item.interval_id !== Constants.Interval.COMPLETE &&
                        item.interval_id !== Constants.Interval.SUSPENDED;

      return interval_ok && new Date(item.available_at) <= new Date(now);
    });
  },

  async load_learn_batch() {
    const params = new URLSearchParams(window.location.search);
    const literals_param = params.get("literals");

    if (!literals_param) {
      console.error("review: want to load learn batch but received no literals param");
      this.queue = [];
      return;
    }

    const literals = literals_param.split(",");

    const user_kanji = await Database.get_all_user_kanji_states(this.db);
    const user_map = new Map(user_kanji.map(item => [item.literal, item]));

    this.queue = literals.map(lit => {
      const existing = user_map.get(lit);
      return existing ||
        Types.create_user_state(lit, { interval_id: Constants.Interval.NEW });
    });

    // If the user suspends an item in Learn mode and then refreshes the page
    // with items to learn embedded in the URL, we will present those items
    // even though they are suspended. We need to remove such from the queue.
    this.queue = this.queue.filter(i => i.interval_id !== Constants.Interval.SUSPENDED);
  },

  async load_challenge_batch() {
    const params = new URLSearchParams(window.location.search);
    const content = params.get("content");
    const components = params.get("component");
    const grades_str = params.get("grades")

    let literals = [];

    const user_kanji = await Database.get_all_user_kanji_states(this.db);
    const user_map = new Map(user_kanji.map(item => [item.literal, item]));

    if (content === "all") {
      literals = Array.from(this.all_kanji.keys());
    } else if (content === "learned") {
      literals = user_kanji
        .filter(u => u.interval_id > Constants.Interval.NEW &&
                     u.interval_id < Constants.Interval.COMPLETE)
        .map(u => u.literal);
    } else if (content === "specific-grades" && grades_str) {
      const grades = grades_str.split(",");
      const curriculum = await Database.get_curriculum(this.db);
      grades.forEach(group_key => {
        if (curriculum[group_key]) {
          literals = literals.concat(curriculum[group_key]);
        } else {
          console.error(`review: invalid curriculum group key: ${group_key}`);
        }
      });
    } else {
      console.error(`review: unexpected content state: ${content}`);
    }

    // Deduplicate the literals. We should never need to do this, but maybe the
    // end user provides their own curriculum or some other configuration that
    // results in duplicates.
    literals = [...new Set(literals)];

    this.queue = literals.map(lit => {
      const user_state = user_map.get(lit) ||
        Types.create_user_state(lit, { interval_id: Constants.Interval.NEW });
      return user_state;
    });

    // If the user is quizzing on a specific component, preset correct/accepted
    // to `true` for the component they are not quizzing on.
    if (components !== "both") {
      const skip_component = components === "reading"? "meaning" : "reading";
      this.queue.forEach(item => {
        if (components === "reading") {
          this.review_states[item.literal] = create_review_state(
            { "meaning_correct": true, "meaning_accepted": true }
          );
        } else {
          this.review_states[item.literal] = create_review_state(
            { "reading_correct": true, "reading_accepted": true }
          );
          console.log(JSON.stringify(this.review_states[item.literal], null, 2));
        }
      });
    }

    console.log(`review: loaded challenge batch of ${this.queue.length} items`);
  },

  get_next_item() {
    const incomplete = this.queue.filter(item => {
      const state = this.review_states[item.literal];
      const suspended = state?.suspended === true;
      const reading_done = state?.reading?.accepted === true;
      const meaning_done = state?.meaning?.accepted === true;
      return !(reading_done && meaning_done) && !suspended;
    });

    if (incomplete.length === 0) return null;

    const random_index = Math.floor(Math.random() * incomplete.length);
    return incomplete[random_index];
  },

  show_current_item() {
    if (this.state === State.LEARN_STATE_STUDY_PHASE) {
      this.current_item = this.queue[this.learn_state_study_index];

      document.getElementById("kanji-display").textContent = this.current_item.literal;
      document.getElementById("progress").textContent = `Learning: ${this.learn_state_study_index + 1} / ${this.queue.length}`;
      document.getElementById("btn-submit").textContent = "next";

      const suspend_button = document.getElementById("btn-suspend");
      suspend_button.innerHTML = "suspend";
      suspend_button.classList.remove("suspended");
      document.getElementById("btn-override").style.display = "none";
      document.getElementById("btn-show-info").style.display = "none";

      document.getElementById("prompt").style.display = "none";
      document.getElementById("answer-input").style.display = "none";

      this.render_item_info();
    } else {
      this.current_item = this.get_next_item();

      if (!this.current_item) {
        console.error("review: wanted to show next item but queue is empty");
        return;
      }

      document.getElementById("btn-override").classList.add("disabled");

      document.getElementById("kanji-display").textContent = this.current_item.literal;

      let status_verb = "";
      if (this.state === State.REVIEW_STATE) {
        status_verb = "Reviewed";
      } else if (this.state === State.CHALLENGE_STATE) {
        status_verb = "Completed";
      } else {
        status_verb = "Learned";
      }

      const progress_label = document.getElementById("progress");
      progress_label.textContent = `${status_verb}: ${this.get_completed_count()} / ${this.queue.length}`;

      if (this.state === State.CHALLENGE_STATE) {
        progress_label.textContent += `; Misses remaining: ${this.challenge_misses_remaining}`;
      }

      // Show a component that the user has not already completed.
      const reading_done = this.review_states[this.current_item.literal]?.reading?.accepted === true;
      const meaning_done = this.review_states[this.current_item.literal]?.meaning?.accepted === true;

      if (!reading_done && !meaning_done) {
        this.current_component = Math.random() < 0.5 ? "reading" : "meaning";
      } else if (!reading_done) {
        this.current_component = "reading";
      } else if (!meaning_done) {
        this.current_component = "meaning";
      } else {
        // Should be unreachable.
        console.error("review: a review-complete item was still in the queue");
        this.advance();
        return;
      }

      this.show_prompt();
    }
  },

  get_completed_count() {
    return this.queue.filter(item => {
      const state = this.review_states[item.literal];
      return (state?.reading?.accepted && state?.meaning?.accepted) || state?.suspended;
    }).length;
  },

  show_prompt() {
    const prompt_element = document.getElementById("prompt");
    const input = document.getElementById("answer-input");

    prompt_element.style.display = "";
    input.style.display = "";

    if (this.current_component === "reading") {
      prompt_element.textContent = "Reading";
      input.placeholder = "読み方";
      wanakana.bind(input);
    } else {
      prompt_element.textContent = "Meaning";
      input.placeholder = "meaning";
      try {
        wanakana.unbind(input);
      } catch (err) {
        // We'll get an error if we try to unbind on an elmement that we never
        // bound to. This can happen if we randomly select to quiz on meaning
        // before reading. It's fine to do nothing here.
      }
    }

    input.value = "";
    input.focus();
  },
};

Review.init();

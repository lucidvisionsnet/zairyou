/* Basic interface with IndexedDB. */

import { Constants } from "./constants.js";
import { Types     } from "./types.js";

export const Database = {
  DB_NAME: "zairyou",
  DB_VERSION: 3,
  CURRICULUM_ID: "default",
  
  /**
   * Open IndexedDB and set up object stores with schemas adapted from our various
   * JSON schemas. See the project's DESIGN.md or JSON files in the "dbs" folder
   * for JSON schemas.
   */
  async init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);
  
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
  
      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        console.log(`database: upgrading database from v${event.oldVersion} to v${event.newVersion}`);
  
        // Kanji.
        if (!db.objectStoreNames.contains("kanji")) {
          db.createObjectStore("kanji", { keyPath: "literal" });
        }

        // Stroke diagrams.
        if (!db.objectStoreNames.contains("stroke_diagrams")) {
          db.createObjectStore("stroke_diagrams", { keyPath: "literal" });
        }
  
        // Radicals.
        if (!db.objectStoreNames.contains("radicals")) {
          db.createObjectStore("radicals", { keyPath: "number" });
        }
  
        // Curriculum.
        if (!db.objectStoreNames.contains("curriculum")) {
          // We store a single curriculum; `id` will be, for example, `default`.
          db.createObjectStore("curriculum", { keyPath: "id" });
        }
  
        // User state.
        if (!db.objectStoreNames.contains("user_kanji")) {
          const user_kanji_store = db.createObjectStore("user_kanji", { keyPath: "literal" });
          user_kanji_store.createIndex("interval_id", "interval_id", { unique: false });
          user_kanji_store.createIndex("available_at", "available_at", { unique: false });
        }
  
        // User settings.
        if (!db.objectStoreNames.contains("settings")) {
          // We will map various settings from the JSON UserState schema to
          // objects that have a key called `key`, the value of which is the
          // name of the setting we are storing.
          db.createObjectStore("settings", { keyPath: "key" });
        }

        // User state metadata.
        // Things like timestamps tracking the last time user state was updated
        // live here.
        if (!db.objectStoreNames.contains("metadata")) {
          // Similiar to the `settings` store, this is a simple k:v store.
          db.createObjectStore("metadata", { keyPath: "key" });
        }
      }
    })
  },
  
  /** A convenience function to transact with IndexedDB. */
  get_transaction(db, store_names, mode = "readonly") {
    return db.transaction(store_names, mode);
  },

  /**
   * Returns a promise that provides all kanji states for the user on success
   * or an error message on error.
   */
  async get_all_user_kanji_states(db) {
    return new Promise((resolve, reject) => {
      const tx = this.get_transaction(db, ["user_kanji"]);
      const store = tx.objectStore("user_kanji");
      const req = store.getAll();

      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  /**
   * Returns a promise that provides the stored curriculum on success or an
   * error message on error.
   */
  async get_curriculum(db) {
    return new Promise((resolve, reject) => {
      const tx = this.get_transaction(db, ["curriculum"]);
      const store = tx.objectStore("curriculum");
      const req = store.get(this.CURRICULUM_ID);

      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },

  async get_num_items_reviewable(db) {
    return new Promise((resolve, reject) => {
      const tx = this.get_transaction(db, ["user_kanji"]);
      const store = tx.objectStore("user_kanji");
      const index = store.index("available_at");
      const now = new Date().toISOString();
      const range = IDBKeyRange.upperBound(now); // available_at <= now.

      let count = 0;
      const req = index.openCursor(range);

      req.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
          const item = cursor.value;
          if (item.interval_id > Constants.Interval.NEW &&
              item.interval_id != Constants.Interval.COMPLETE &&
              item.interval_id != Constants.Interval.SUSPENDED) {
            count++;
          }
          cursor.continue(); // This triggers `onsuccess` again, so we loop.
        } else {
          resolve(count);
        }
      };

      req.onerror = () => reject(req.error);
    });
  },

  /**
   * Get the user state (progress information) for a specific item.
   *
   * @param {Object} db - An instance of an IndexedDB database to transact with,
   *   obtainable via `Database.init`.
   * @param {string} literal - The kanji literal to query for user progress.
   * @return {Promise<Object>} The user state object for the queried literal. If
   *   no state existed, default state will be created (but not saved!). The
   *   shape of the state object is as returned by `types.create_user_state`.
   */
  get_user_state_for_item(db, literal) {
    return new Promise((resolve, reject) => {
      const tx = Database.get_transaction(db, ["user_kanji"]);
      const req = tx.objectStore("user_kanji").get(literal);

      req.onsuccess = () => {
        resolve(req.result !== undefined ? req.result : Types.create_user_state(literal));
      };

      req.onerror = () => {
        console.error(`review: database read error for ${literal}:`, req.error);
        reject(req.error);
      };
    });
  },

  async get_user_state_last_update_time(db) {
    return new Promise((resolve) => {
      const tx = this.get_transaction(db, ["metadata"]);
      const req = tx.objectStore("metadata").get("user_state_last_updated_at");
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
    });
  },

  async update_user_state_last_update_time(db) {
    const timestamp = new Date().toISOString();
    return new Promise((resolve) => {
      const tx = this.get_transaction(db, ["metadata"], "readwrite");
      tx.objectStore("metadata").put({
        key: "user_state_last_updated_at",
        value: timestamp
      });
      tx.oncomplete = () => resolve(timestamp);
    });
  },

  /**
   * @returns {Promise<number>} The user-configured learning batch size or a
   *   default value if the user has never configured the batch size.
   */
  async get_user_configured_batch_size(db) {
    return new Promise((resolve) => {
      const tx = this.get_transaction(db, ["settings"]);
      const req = tx.objectStore("settings").get("default_batch_size");
      req.onsuccess = () => resolve(req.result ? req.result.value : Constants.DEFAULT_BATCH_SIZE);
    });
  },

  /**
   * @returns {Promise<string>} The user-configured interval adjustment behavior
   *   when the user gets a review incorrect, or a default value if the user has
   *   never configured such.
   */
  async get_user_configured_incorrect_behavior(db) {
    return new Promise((resolve) => {
      const tx = this.get_transaction(db, ["settings"]);
      const req = tx.objectStore("settings").get("incorrect_behavior");
      req.onsuccess = () => resolve(req.result ? req.result.value : Constants.DEFAULT_INCORRECT_BEHAVIOR);
    });
  },


  /**
   * @param {string[]} curriculum - A list of kanji literals to filter for when
   *   building the batch. Can provide the result of `this.get_curriculum()`.
   * @param {Object} user_map - A map of {kanji_literal -> user_state}, where
   *   user_state is an element of the array returned by
   *   this.get_all_user_kanji_states.
   * @param {number} batch_size - The maximum length of the batch we will build.
   *   The batch will be smaller than this if there are not enough unlearned
   *   items to fill the batch.
   * @param {string[]} exclude - A list of literals to exclude from the
   *   curriculum when building the batch.
   *
   * @return {string[]} A list of kanji literals in curriculum order that the
   *   user has not yet learned.
   */
  get_recommended_batch(curriculum, user_map, batch_size, exclude = []) {
    if (!curriculum) { return; }
    const batch = [];

    for (const group_key of Object.keys(curriculum).filter(k => k.startsWith("group_"))) {
      const group = curriculum[group_key];

      for (const literal of group) {
        if (exclude.some(o => o.literal === literal)) { continue; }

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

  /**
   * @param {Object} db - A handle on the database, obtainable by calling
   *   `this.init()`.
   * @param {string} literal - The kanji literal to get the stroke diagram for.
   * @return {Promise<string|null>} The SVG stroke diagram as a string; null on
   *   error.
   */
  async get_stroke_diagram_for(db, literal) {
    try {
      const tx = Database.get_transaction(db, ["stroke_diagrams"]);
      const req = tx.objectStore("stroke_diagrams").get(literal);

      return new Promise((resolve) => {
        req.onsuccess = () => {
          const result = req.result;
          if (result && result.svg) {
            resolve(result.svg);
          } else {
            resolve(null);
          }
        };
        req.onerror = () => resolve(null);
      });
    } catch (err) {
      console.error(`review: failed to load stroke diagram for ${literal}: ${err}`);
      return null;
    }
  },

  /**
   * @param {Object} object_store - A handle to an IndexedDB object store to
   *   clear. This store's contents are cleared entirely, and this process is
   *   irreversible.
   * @return {Promise<bool>} A promise containing the success status of clearing
   *   the object store.
   */
  async clear_object_store(object_store) {
    return new Promise((resolve, reject) => {
      const request = object_store.clear();
      request.onsuccess = () => { resolve(true); };
      request.onerror = (event) => { reject(event.target.error); };
    });
  },
};

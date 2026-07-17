/* Loads data from JSON files into our database. */

import { Database } from "./database.js";

export const Loader = {
  STATIC_DATA: {
    curriculum: "/dbs/curriculum.json",
    kanji:      "/dbs/jouyou_kanji.json",
    svgs:       "/dbs/jouyou_kanji_svgs.json",
    radicals:   "/dbs/kangxi_radicals.json"
  },
  
  /**
   * Loads static data from JSON files into the backing database if the database's
   * object stores are empty.
   */
  async load_static_data() {
    const db = await Database.init();

    const has_data = await this.has_curriculum(db);
    if (has_data) { return; }
    console.log("loader: static data not in local database; loading static data");

    try {
      const[curriculum_data, kanji_data, svg_data, radicals_data] = await Promise.all([
        this.fetch_json(this.STATIC_DATA.curriculum),
        this.fetch_json(this.STATIC_DATA.kanji),
        this.fetch_json(this.STATIC_DATA.svgs),
        this.fetch_json(this.STATIC_DATA.radicals)
      ]);

      const tx = Database.get_transaction(db,
        ["curriculum", "kanji", "stroke_diagrams", "radicals"], "readwrite");

      // Save curriculum.
      const curriculum_store = tx.objectStore("curriculum");
      curriculum_store.put({
        id: Database.CURRICULUM_ID,
        ...curriculum_data
      });

      // Save kanji.
      const kanji_store = tx.objectStore("kanji");
      for (const kanji of kanji_data) {
        kanji_store.put(kanji);
      }

      // Save stroke diagrams.
      const stroke_diagrams_store = tx.objectStore("stroke_diagrams");
      for (const [literal, svg] of Object.entries(svg_data)) {
        stroke_diagrams_store.put({
          literal: literal,
          svg: svg
        });
      }

      // Save radicals.
      // We do some extra work here to augment the radical data. Some Kangxi
      // radicals do not appear as the root of any jouyou kanji. We determine
      // which radicals those are right here and then augment the incoming
      // radical data so that we don't have to repeatedly dynamically determine
      // this elsewhere in the application.
      let radical_frequency = Object.fromEntries(radicals_data.map(r => [r.glyph, 0]));
      for (const k of kanji_data) {
        const radical_glyph = radicals_data[k.radical - 1].glyph;
        radical_frequency[radical_glyph] += 1;
      }

      const radicals_store = tx.objectStore("radicals");
      for (const radical of radicals_data) {
        const augmented_radical = {
          ...radical,
          num_root_in_kanji: radical_frequency[radical.glyph]
        };
        radicals_store.put(augmented_radical);
      }

      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });

      console.log("loader: successfully loaded " + kanji_data.length +
                  " kanji, " + radicals_data.length +
                  " radicals, and curriculum");
    } catch (err) {
      console.error("loader: failed to load static data:", err);
    }
  },

  /** @return A JSON object containing contents loaded from `url`. */
  async fetch_json(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    return res.json();
  },

  /** @return `true` if `db` has a curriculum object store. */
  async has_curriculum(db) {
    return new Promise((resolve) => {
      const tx = Database.get_transaction(db, ["curriculum"]);
      const store = tx.objectStore("curriculum");
      const req = store.get(Database.CURRICULUM_ID);
      req.onsuccess = () => resolve(!!req.result);
      req.onerror= () => resolve(false);
    });
  },
};

/* Loads static data from JSON files into our IndexedDB database. */
// @todo(orphen): Use a basic k:v store for curriculum and settings instead of
// combining the id with the rest of the data. Toward this, store a
// default-constructed settings instance in IndexedDB.
import * as Database from "./database.js";
import * as Types from "./types.js";
// Stamped with a SHA-256 hash of `docs/dbs/*.json` during production deploy
// (`tools/deploy.sh`). When this value differs from the version stored in the
// `metadata` object store, static stores are atomically refreshed without
// touching user progress (`userKanji`) or `settings`.
const STATIC_DATA_VERSION = "6ea1b0165a65";
const staticDataFiles = {
    curriculum: "./dbs/curriculum.json",
    kanji: "./dbs/jouyou_kanji.json",
    svgs: "./dbs/jouyou_kanji_svgs.json",
    radicals: "./dbs/kangxi_radicals.json"
};
// Deduplicates concurrent `loadStaticData()` calls within the same page load.
let inFlightLoad = null;
/**
 * Opens the IndexedDB database and ensures static data is loaded and up to date
 * relative to `STATIC_DATA_VERSION`. Prefer this over `Database.init()` on any
 * page that reads static stores (`curriculum`, `kanji`, `radicals`,
 * `strokeDiagrams`).
 *
 * @return {Promise<IDBDatabase>} A promise wrapping an initialized database
 * handle with up-to-date static stores.
 * @throws {Error} Thrown if opening IndexedDB or loading static data fails.
 */
export async function initDatabase() {
    const db = await Database.init();
    const ok = await loadStaticData(db);
    if (!ok) {
        throw new Error("Failed to load static data into the database.");
    }
    return db;
}
/**
 * Loads static data from JSON files into the backing database if the database's
 * static object stores are empty or out of date relative to
 * `STATIC_DATA_VERSION`. Never modifies `userKanji` or `settings`.
 *
 * @param {IDBDatabase} [existingDb] - Optional already-open database handle to
 * reuse instead of opening a new connection.
 * @return {Promise<boolean>} true if loading succeeded or did not need to be
 * performed; false if it failed for any reason.
 */
export async function loadStaticData(existingDb) {
    if (inFlightLoad) {
        return inFlightLoad;
    }
    inFlightLoad = performStaticDataLoad(existingDb).finally(() => {
        inFlightLoad = null;
    });
    return inFlightLoad;
}
/**
 * Internal implementation of `loadStaticData`.
 *
 * @param {IDBDatabase} [existingDb] - Optional already-open database handle.
 * @return {Promise<boolean>} `true` on success or no-op; `false` on error.
 */
async function performStaticDataLoad(existingDb) {
    const db = existingDb ?? await Database.init();
    const [hasData, storedVersion] = await Promise.all([
        hasCurriculum(db),
        Database.getStaticDataVersion(db)
    ]);
    if (hasData && storedVersion === STATIC_DATA_VERSION) {
        return true;
    }
    console.log(`Static data refresh needed (hasData=${hasData}, storedVersion=${storedVersion}, target=${STATIC_DATA_VERSION}).`);
    try {
        const [curriculumData, kanjiData, svgData, radicalsData] = await Promise.all([
            fetchJson(staticDataFiles.curriculum),
            fetchJson(staticDataFiles.kanji),
            fetchJson(staticDataFiles.svgs),
            fetchJson(staticDataFiles.radicals)
        ]);
        // @todo(orphen): We need to validate the shape of all data coming in from
        // JSON files to make sure it conforms to our type definitions (kanji,
        // radicals, etc.).
        // Compute radical root frequencies before opening the write transaction so
        // any validation error aborts cleanly without leaving partial writes.
        // Some Kangxi radicals do not appear as the root of any jouyou kanji. We
        // determine which radicals those are right here and augment the incoming
        // radical data so we don't have to recompute this elsewhere.
        const radicalFrequency = new Map(radicalsData.map(r => [r.glyph, 0]));
        for (const k of kanjiData) {
            const r = radicalsData[k.radical - 1];
            if (!r) {
                console.error(`No such radical ${k.radical - 1} in radical collection.`);
                return false;
            }
            const radicalGlyph = r.glyph;
            const currentCount = radicalFrequency.get(radicalGlyph) ?? 0;
            radicalFrequency.set(radicalGlyph, currentCount + 1);
        }
        const augmentedRadicals = radicalsData.map(radical => ({
            ...radical,
            numRootInKanji: radicalFrequency.get(radical.glyph)
        }));
        const tx = Database.getTransaction(db, ["curriculum", "kanji", "strokeDiagrams", "radicals", "metadata"], "readwrite");
        const curriculumStore = tx.objectStore("curriculum");
        const kanjiStore = tx.objectStore("kanji");
        const strokeDiagramsStore = tx.objectStore("strokeDiagrams");
        const radicalsStore = tx.objectStore("radicals");
        const metadataStore = tx.objectStore("metadata");
        // Clear and repopulate all static stores atomically within this single
        // transaction; user progress (`userKanji`) and `settings` are untouched.
        curriculumStore.clear();
        kanjiStore.clear();
        strokeDiagramsStore.clear();
        radicalsStore.clear();
        curriculumStore.put({
            id: Database.CURRICULUM_ID,
            ...curriculumData
        });
        for (const kanji of kanjiData) {
            kanjiStore.put(kanji);
        }
        for (const [literal, svg] of Object.entries(svgData)) {
            strokeDiagramsStore.put({
                literal: literal,
                svg: svg
            });
        }
        for (const augmentedRadical of augmentedRadicals) {
            radicalsStore.put(augmentedRadical);
        }
        metadataStore.put({
            key: Database.STATIC_DATA_VERSION_KEY,
            value: STATIC_DATA_VERSION
        });
        await new Promise((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error ?? new Error("Static data transaction aborted."));
        });
        console.log("Successfully loaded " + kanjiData.length +
            " kanji, " + radicalsData.length +
            " radicals, and curriculum (version: " + STATIC_DATA_VERSION + ").");
    }
    catch (err) {
        console.error(`Failed to load static data: ${err}`);
        return false;
    }
    return true;
}
/** @return {Object} An object containing the JSON contents loaded from `url`. */
async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok)
        throw new Error(`HTTP ${res.status}: ${url}`);
    return res.json();
}
/**
 * @return {boolean} A promise wrapping a bool; true if the database has a
 * curriculum object store.
 */
async function hasCurriculum(db) {
    return new Promise((resolve) => {
        const tx = Database.getTransaction(db, ["curriculum"]);
        const store = tx.objectStore("curriculum");
        const req = store.get(Database.CURRICULUM_ID);
        req.onsuccess = () => resolve(!!req.result);
        req.onerror = () => resolve(false);
    });
}
//# sourceMappingURL=loader.js.map
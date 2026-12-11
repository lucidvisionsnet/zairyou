/* Loads data from JSON files into our database. */
// @todo(orphen): Use a basic k:v store for curriculum and settings instead of
// combining the id with the rest of the data. Toward this, store a
// default-constructed settings instance in IndexedDB.
import * as Database from "./database.js";
import * as Types from "./types.js";
const staticDataFiles = {
    curriculum: "/dbs/curriculum.json",
    kanji: "/dbs/jouyou_kanji.json",
    svgs: "/dbs/jouyou_kanji_svgs.json",
    radicals: "/dbs/kangxi_radicals.json"
};
/**
 * Loads static data from JSON files into the backing database if the database's
 * object stores are empty.
 *
 * @return {Promise<boolean>} true if loading succeeded or did not need to be performed;
 * false if it failed for any reason.
 */
export async function loadStaticData() {
    const db = await Database.init();
    const hasData = await hasCurriculum(db);
    if (hasData) {
        return true;
    }
    console.log("Static data not in local database; loading static data.");
    try {
        const [curriculumData, kanjiData, svgData, radicalsData] = await Promise.all([
            fetchJson(staticDataFiles.curriculum),
            fetchJson(staticDataFiles.kanji),
            fetchJson(staticDataFiles.svgs),
            fetchJson(staticDataFiles.radicals)
        ]);
        const tx = Database.getTransaction(db, ["curriculum", "kanji", "strokeDiagrams", "radicals"], "readwrite");
        // @todo(orphen): We need to validate the shape of all data coming in from
        // JSON files to make sure it conforms to our type definitions (kanji,
        // radicals, etc.).
        // Save curriculum.
        const curriculumStore = tx.objectStore("curriculum");
        curriculumStore.put({
            id: Database.CURRICULUM_ID,
            ...curriculumData
        });
        // Save kanji.
        const kanjiStore = tx.objectStore("kanji");
        for (const kanji of kanjiData) {
            kanjiStore.put(kanji);
        }
        // Save stroke diagrams.
        const strokeDiagramsStore = tx.objectStore("strokeDiagrams");
        for (const [literal, svg] of Object.entries(svgData)) {
            strokeDiagramsStore.put({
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
        let radicalFrequency = new Map(radicalsData.map(r => [r.glyph, 0]));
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
        const radicalsStore = tx.objectStore("radicals");
        for (const radical of radicalsData) {
            const augmentedRadical = {
                ...radical,
                numRootInKanji: radicalFrequency.get(radical.glyph)
            };
            radicalsStore.put(augmentedRadical);
        }
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
        });
        console.log("Successfully loaded " + kanjiData.length +
            " kanji, " + radicalsData.length +
            " radicals, and curriculum.");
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
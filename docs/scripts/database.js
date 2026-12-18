/* Basic interface with IndexedDB. */
import * as Constants from "./constants.js";
import * as Types from "./types.js";
export const DB_NAME = "zairyou";
export const DB_VERSION = 3;
export const CURRICULUM_ID = "default";
export const STATIC_DATA_VERSION_KEY = "staticDataVersion";
const SETTINGS_ID = "default";
/**
 * Open IndexedDB and set up object stores with schemas adapted from our various
 * JSON schemas. See files in the "dbs" folder for JSON schemas.
 *
 * Callers that read static stores (`curriculum`, `kanji`, `radicals`,
 * `strokeDiagrams`) should call `Loader.initDatabase()` instead so static data
 * is automatically loaded or refreshed if needed.
 *
 * @return {Promise<IDBDatabase>} A promise wrapping a handle to the database on
 * success or an error otherwise.
 */
export async function init() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onblocked = () => reject(new Error("IndexedDB transactions are being blocked."));
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            // Release the connection cleanly if another tab triggers a DB_VERSION
            // upgrade so the upgrading tab does not hit `onblocked`.
            db.onversionchange = () => {
                db.close();
            };
            resolve(db);
        };
        request.onupgradeneeded = (event) => {
            const target = event.target;
            if (!target) {
                reject(new Error("Couldn't open IndexedDB."));
                return;
            }
            try {
                const db = target.result;
                console.log(`database: upgrading database from v${event.oldVersion} to v${event.newVersion}`);
                // Kanji.
                if (!db.objectStoreNames.contains("kanji")) {
                    db.createObjectStore("kanji", { keyPath: "literal" });
                }
                // Stroke diagrams.
                if (!db.objectStoreNames.contains("strokeDiagrams")) {
                    db.createObjectStore("strokeDiagrams", { keyPath: "literal" });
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
                if (!db.objectStoreNames.contains("userKanji")) {
                    const userKanjiStore = db.createObjectStore("userKanji", { keyPath: "literal" });
                    userKanjiStore.createIndex("intervalId", "intervalId", { unique: false });
                    userKanjiStore.createIndex("availableAt", "availableAt", { unique: false });
                }
                // User settings.
                if (!db.objectStoreNames.contains("settings")) {
                    // We store a single `Types.UserSettings` instance. The `id` will be
                    // `SETTINGS_ID`.
                    db.createObjectStore("settings", { keyPath: "id" });
                }
                // User state metadata.
                // Things like timestamps tracking the last time user state was updated
                // live here.
                if (!db.objectStoreNames.contains("metadata")) {
                    // Similiar to the `settings` store, this is a simple k:v store.
                    db.createObjectStore("metadata", { keyPath: "key" });
                }
                // Incremental schema migrations for existing databases go below,
                // guarded by `event.oldVersion > 0 && event.oldVersion < N`.
            }
            catch (upgradeError) {
                reject(upgradeError instanceof Error ? upgradeError : new Error("Schema upgrade failed."));
            }
        };
    });
}
/** A convenience function to transact with IndexedDB. */
export function getTransaction(db, storeNames, mode = "readonly") {
    return db.transaction(storeNames, mode);
}
/**
 * @param {IDBDatabase} db - An instance of an IndexedDB database to transact
 * with, obtainable via `init`.
 * @return {Promise<number>} A promise wrapping the total number of entries in
 * the `userKanji` object store on success or an error otherwise.
 */
export async function getUserKanjiCount(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["userKanji"]);
        const req = tx.objectStore("userKanji").count();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @return {Promise<Types.KanjiState[]>} A promise containing all kanji states
 * for the user on success or an error otherwise.
 */
export async function getAllUserKanjiStates(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["userKanji"]);
        const store = tx.objectStore("userKanji");
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @return {Promise<Types.Kanji[]>} A promise containing an array of all kanji,
 * in no particular order, on success; the promise otherwise contains an error.
 */
export async function getAllKanji(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["kanji"]);
        const req = tx.objectStore("kanji").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @return {Promise<Types.Kanji>} A promise containing info for the queried
 * kanji on success or an error on failure.
 */
export async function getKanji(db, literal) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["kanji"]);
        const req = tx.objectStore("kanji").get(literal);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @return {Promise<Types.Radical[]>} A promise containing an array of all
 * radicals, ordered by radical number, on success; the promise otherwise
 * contains an error.
 */
export async function getAllRadicals(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["radicals"]);
        const store = tx.objectStore("radicals");
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @return {Promise<Types.Radical>} A promise containing a radical on
 * success; the promise otherwise contains an error.
 */
export async function getRadical(db, kangxiNumber) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["radicals"]);
        const store = tx.objectStore("radicals");
        const req = store.get(kangxiNumber);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @return {Promise<Types.Curriculum>} A promise wrapping a curriculum instance
 * on success or an error otherwise.
 */
export async function getCurriculum(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["curriculum"]);
        const store = tx.objectStore("curriculum");
        const req = store.get(CURRICULUM_ID);
        req.onsuccess = () => {
            // @todo(orphen): Convert Types.Curriculum into a class with a
            // partially-assigning constructor, and then replace this hack below.
            delete req.result.id;
            resolve(req.result);
        };
        req.onerror = () => reject(req.error);
    });
}
/**
* @return {Promise<number>} A promise wrapping the number of items available for
* review on success or an error otherwise.
*/
export async function getNumItemsReviewable(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["userKanji"]);
        const store = tx.objectStore("userKanji");
        const index = store.index("availableAt");
        const now = new Date().toISOString();
        const range = IDBKeyRange.upperBound(now); // available_at <= now.
        let count = 0;
        const req = index.openCursor(range);
        req.onsuccess = (event) => {
            const target = event.target;
            if (!target) {
                reject("Failed to open a cursor on the database.");
                return;
            }
            const cursor = target.result;
            if (cursor) {
                const item = cursor.value;
                if (item.intervalId > Constants.interval.NEW &&
                    item.intervalId != Constants.interval.COMPLETE &&
                    item.intervalId != Constants.interval.SUSPENDED) {
                    count++;
                }
                cursor.continue(); // This triggers `onsuccess` again, so we loop.
            }
            else {
                resolve(count);
            }
        };
        req.onerror = () => reject(req.error);
    });
}
/**
 * @param {IDBDatabase} db - An instance of an IndexedDB database to transact with,
 * obtainable via `init`.
 * @param {string} literal - The kanji literal to query the state of.
 * @return {Promise<Types.KanjiState>} The state for the queried literal. If no
 * state existed, default state will be returned.
 */
export function getKanjiState(db, literal) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["userKanji"]);
        const req = tx.objectStore("userKanji").get(literal);
        req.onsuccess = () => {
            resolve(req.result !== undefined ? req.result : new Types.KanjiState(literal));
        };
        req.onerror = () => {
            console.error(`review: database read error for ${literal}:`, req.error);
            reject(req.error);
        };
    });
}
/**
 * @return {Promise<Types.KanjiState>} The kanji state object for the queried
 * literal on success. If no state existed, default state will be returned.
 * Otherwise, this returns an error.
 */
export function getUserStateForItem(db, literal) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["userKanji"]);
        const req = tx.objectStore("userKanji").get(literal);
        req.onsuccess = () => {
            resolve(req.result !== undefined ? req.result : new Types.KanjiState(literal));
        };
        req.onerror = () => {
            console.error(`Database read error for ${literal}:`, req.error);
            reject(req.error);
        };
    });
}
/**
 * @param {IDBDatabase} db - An instance of an IndexedDB database to transact
 * with, obtainable via `init`.
 * @return {Promise<string | null>} A promise wrapping the stored static data
 * version string from `metadata`, or `null` if none has been recorded yet.
 */
export async function getStaticDataVersion(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["metadata"]);
        const req = tx.objectStore("metadata").get(STATIC_DATA_VERSION_KEY);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @return {Promise<string>} A promise wrapping an ISO datetime as a string
 * marking the most recent time the user state was updated in the database on
 * success or null otherwise.
 */
export async function getUserStateLastUpdateTime(db) {
    return new Promise((resolve) => {
        const tx = getTransaction(db, ["metadata"]);
        const req = tx.objectStore("metadata").get("userStateLastUpdatedAt");
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
    });
}
/**
 * @return {Promise<string>} A promise wrapping a timestamp as a string
 * representing the last time the user state was updated in the database (now)
 * or an error otherwise.
 */
export async function updateUserStateLastUpdateTime(db) {
    const timestamp = new Date().toISOString();
    return new Promise((resolve) => {
        const tx = getTransaction(db, ["metadata"], "readwrite");
        tx.objectStore("metadata").put({
            key: "userStateLastUpdatedAt",
            value: timestamp
        });
        tx.oncomplete = () => resolve(timestamp);
    });
}
/**
 * @return {Promise<number>} The user-configured learning batch size or a
 * default value if the user has never configured the batch size.
 */
export async function getUserConfiguredBatchSize(db) {
    return new Promise((resolve) => {
        const tx = getTransaction(db, ["settings"]);
        const req = tx.objectStore("settings").get("defaultBatchSize");
        req.onsuccess = () => resolve(req.result ? req.result.value : Constants.defaultBatchSize);
    });
}
/**
 * @return {Promise<string>} The user-configured interval adjustment behavior
 * when the user gets a review incorrect, or a default value if the user has
 * never configured such.
 */
export async function getUserConfiguredIncorrectBehavior(db) {
    return new Promise((resolve) => {
        const tx = getTransaction(db, ["settings"]);
        const req = tx.objectStore("settings").get("incorrectBehavior");
        req.onsuccess = () => resolve(req.result ? req.result.value : Constants.defaultIncorrectBehavior);
    });
}
/**
 * @return {Promise<Types.ApplicationSettings>} A promise wrapping application
 * settings on success. The application settings will be a default-constructed
 * instance if no application setting were previously stored.
 */
export async function getApplicationSettings(db) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error("Database is not initialized."));
            return;
        }
        const tx = getTransaction(db, ["settings"]);
        const store = tx.objectStore("settings");
        const req = store.get(SETTINGS_ID);
        req.onsuccess = () => {
            if (!req.result) {
                resolve(new Types.ApplicationSettings());
            }
            else {
                resolve(req.result.applicationSettings);
            }
        };
    });
}
export async function saveApplicationSettings(db, applicationSettings) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error("Database is not initialized."));
            return;
        }
        const tx = getTransaction(db, ["settings"], "readwrite");
        tx.objectStore("settings").put({ id: SETTINGS_ID, applicationSettings });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}
/**
 * @param {Types.Curriculum} curriculum - The curriculum to use when filtering
 * for kanji to build the batch.
 * @param {Types.LiteralToKanjiState} userMap - A map of user kanji progress.
 * @param {number} batchSize - The maximum length of the batch we will build.
 * The batch will be smaller than this if there are not enough unlearned
 * items to fill the batch.
 * @param {string[]} exclude - A list of literals to exclude from the
 * curriculum when building the batch.
 *
 * @return {string[]} A list of kanji literals in curriculum order that
 * the user has not yet learned.
 */
export function getRecommendedBatch(curriculum, userMap, batchSize, exclude = []) {
    const batch = [];
    const groups = Object.entries(curriculum).filter(([key]) => key.startsWith("group_"));
    for (const [_, group] of groups) {
        for (const literal of group) {
            if (exclude.some(l => l === literal)) {
                continue;
            }
            let state = userMap.get(literal);
            const isUnlearned = !state || state.intervalId === Constants.interval.NEW;
            if (isUnlearned) {
                batch.push(literal);
                if (batch.length >= batchSize) {
                    return batch;
                }
            }
        }
    }
    return batch;
}
/**
 * @param {IDBDatabase} db - A handle on the database, obtainable by calling
 *   `init()`.
 * @return {Promise<Array<{ literal: string; svg: string }>>} A promise wrapping
 *   all stored kanji stroke diagram records on success or an error otherwise.
 */
export async function getAllStrokeDiagrams(db) {
    return new Promise((resolve, reject) => {
        const tx = getTransaction(db, ["strokeDiagrams"]);
        const req = tx.objectStore("strokeDiagrams").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
/**
 * @param {IDBDatabase} db - A handle on the database, obtainable by calling
 *   `init()`.
 * @param {string} literal - The kanji literal to get the stroke diagram for.
 * @return {Promise<string | null>} The SVG stroke diagram as a string on success or null
 * otherwise.
 */
export async function getStrokeDiagramFor(db, literal) {
    try {
        const tx = getTransaction(db, ["strokeDiagrams"]);
        const req = tx.objectStore("strokeDiagrams").get(literal);
        return new Promise((resolve) => {
            req.onsuccess = () => {
                const result = req.result;
                if (result && result.svg) {
                    resolve(result.svg);
                }
                else {
                    resolve(null);
                }
            };
            req.onerror = () => resolve(null);
        });
    }
    catch (err) {
        console.error(`review: failed to load stroke diagram for ${literal}: ${err}`);
        return null;
    }
}
/**
 * @param {IDBObjectStore} objectStore - A handle to an IndexedDB object store to
 *   clear. This store's contents are cleared entirely, and this process is
 *   irreversible.
 * @return {Promise<boolean>} A promise containing the success status of clearing
 *   the object store.
 */
export async function clearObjectStore(objectStore) {
    return new Promise((resolve, reject) => {
        const request = objectStore.clear();
        request.onsuccess = () => { resolve(true); };
        request.onerror = () => { reject(false); };
    });
}
//# sourceMappingURL=database.js.map
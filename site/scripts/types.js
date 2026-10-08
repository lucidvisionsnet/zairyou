/** Canonical type definitions for objects passed around interfaces. */
import * as Constants from "./constants.js";
export class KanjiState {
    /** The kanji character. */
    literal;
    intervalId = Constants.interval.NEW;
    previousIntervalId = null;
    /** ISO Date string. */
    lastReviewed = null;
    /** ISO Date string. */
    availableAt = null;
    userMeanings = "";
    userHint = "";
    constructor(literal, props = {}) {
        this.literal = literal;
        Object.assign(this, props);
    }
}
export class ApplicationSettings {
    repoUsername = "";
    repoName = "";
    defaultBatchSize = Constants.defaultBatchSize;
    incorrectBehavior = Constants.defaultIncorrectBehavior;
    constructor(props) {
        if (props) {
            Object.assign(this, props);
        }
    }
}
;
export class StrokeReviewConfig {
    subset = "all";
    order = "curriculum";
    randomize = false;
    constructor(props) {
        if (props) {
            Object.assign(this, props);
        }
    }
}
;
//# sourceMappingURL=types.js.map
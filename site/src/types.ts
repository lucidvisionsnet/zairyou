/** Canonical type definitions for objects passed around interfaces. */

import * as Constants from "./constants.js";

export type RadicalVariant = {
  glyph: string;
  reading: string;
};

export type Radical = {
  glyph: string;
  variants: RadicalVariant[];
  meanings: string[];
  reading: string;
  number: number;
  /** The number of jouyou kanji this radical appears as root in. */
  numRootInKanji: number;
};

export type Kanji = {
  literal: string;
  radical: number;
  elements: string[];
  primary_onyomi: string[];
  other_onyomi: string[];
  primary_kunyomi: string[];
  other_kunyomi: string[];
  meanings: string[];
  frequency: number | null;
  grade: number;
};

export type LiteralToKanjiState = Map<string, KanjiState>;

export class KanjiState {
  /** The kanji character. */
  literal: string;
  intervalId: Constants.IntervalValue = Constants.interval.NEW;
  previousIntervalId: Constants.IntervalValue | null = null;
  /** ISO Date string. */
  lastReviewed: string | null = null;
  /** ISO Date string. */
  availableAt: string | null = null;
  userMeanings: string = "";
  userHint: string = "";

  constructor(literal: string, props: Partial<Omit<KanjiState, "literal">> = {}) {
    this.literal = literal;
    Object.assign(this, props);
  }
}

// @todo(orphen): Make this a class? Then we can have a constructor and do
// partial property assignment, helping with formatting data coming out of
// the database.
export type Curriculum = {
  group_1: string[];
  group_2: string[];
  group_3: string[];
  group_4: string[];
  group_5: string[];
  group_6: string[];
  group_8_1: string[];
  group_8_2: string[];
  group_8_3: string[];
  group_8_4: string[];
  group_8_5: string[];
  group_8_6: string[];
};

export class ApplicationSettings {
  repoUsername: string = "";
  repoName: string = ""
  defaultBatchSize: number = Constants.defaultBatchSize;
  incorrectBehavior: Constants.IncorrectBehavior = Constants.defaultIncorrectBehavior;

  constructor(props?: Partial<ApplicationSettings>) {
    if (props) {
      Object.assign(this, props);
    }
  }
};

export type UserState = {
  /** ISO Date string. The time of the latest modification to the user state. */
  lastUpdated: string;
  settings: ApplicationSettings;
  /** A map of kanji literal to kanji state. */
  kanji: Record<string, KanjiState>;
};

export type StrokeReviewSubset = "underway" | "completed" | "underway_and_completed" | "all";

export class StrokeReviewConfig {
  subset: StrokeReviewSubset = "all";
  randomize: boolean = false;

  constructor(props?: Partial<StrokeReviewConfig>) {
    if (props) {
      Object.assign(this, props);
    }
  }

  toURLSearchParams(): URLSearchParams {
    const filteredEntries = Object.entries(this).filter(([_, v]) => v != null);
    return new URLSearchParams(filteredEntries);
  }
};

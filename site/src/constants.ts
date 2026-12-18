/**
 * This file contains constants for things like interval IDs and strings
 * we would otherwise be passing around literally. We bundle all constants in
 * an object for namespaceing's sake, so we need to do nested freezing at
 * import time.
 */

/** The default number of items to fill a learning batch with. */
export const defaultBatchSize = 5;

export type IncorrectBehavior =
  | "previous"
  | "reset";

/**
 * The default action to take if the user answers an item incorrectly in
 * a review.
 */
export const defaultIncorrectBehavior: IncorrectBehavior = "previous";

/**
 * The minimum window width required for the view area to be considered
 * wide. Narrow layouts will be rendered if the view area is smaller than
 * this.
 */
export const minWideWindowSizePx = 720;

/** A map of human-friendlier string names of interval IDs to numeric IDs. */
export const interval = {
  NEW: 0,
  HOURS_6: 1,
  HOURS_12: 2,
  DAYS_1: 3,
  DAYS_2: 4,
  DAYS_4: 5,
  DAYS_8: 6,
  DAYS_16: 7,
  MONTHS_1: 8,
  MONTHS_2: 9,
  COMPLETE: 20,
  SUSPENDED: 30,
} as const;

export type IntervalValue = (typeof interval)[keyof typeof interval];

/** Interval ID display names for the UI. */
export const intervalDisplay: Record<IntervalValue, string> = {
  [interval.NEW]:       "New",
  [interval.HOURS_6]:   "6 h",
  [interval.HOURS_12]:  "12 h",
  [interval.DAYS_1]:    "1 d",
  [interval.DAYS_2]:    "2 d",
  [interval.DAYS_4]:    "4 d",
  [interval.DAYS_8]:    "8 d",
  [interval.DAYS_16]:   "16 d",
  [interval.MONTHS_1]:  "1 mo",
  [interval.MONTHS_2]:  "2 mo",
  [interval.COMPLETE]:  "Complete",
  [interval.SUSPENDED]: "Suspended",
};

/**
 * A map of numeric interval IDs to temporal durations for intervals that
 * participate in review scheduling. Recall that Zairyou treats any month as
 * having 30 days for the purpose of review scheduling. We specify all times
 * in hours so that we can leverage Temporal's duration math without
 * worrying about the nuances of days, such as those with leap seconds.
 */
export const intervalDurations: Partial<Record<IntervalValue, Temporal.Duration>> = {
  [interval.HOURS_6]:  Temporal.Duration.from({ hours: 6 }),
  [interval.HOURS_12]: Temporal.Duration.from({ hours: 12 }),
  [interval.DAYS_1]:   Temporal.Duration.from({ hours: 24 }),
  [interval.DAYS_2]:   Temporal.Duration.from({ hours: 48 }),
  [interval.DAYS_4]:   Temporal.Duration.from({ hours: 96 }),
  [interval.DAYS_8]:   Temporal.Duration.from({ hours: 192 }),
  [interval.DAYS_16]:  Temporal.Duration.from({ hours: 384 }),
  [interval.MONTHS_1]: Temporal.Duration.from({ hours: 720 }),
  [interval.MONTHS_2]: Temporal.Duration.from({ hours: 1440 }),
};

export const reviewModeUrlParam = {
  LEARN: "learn",
  LEARN_CUSTOM: "learn_custom",
  NORMAL: "normal",
  CHALLENGE: "challenge",
};

/** Source modes passed to results.html via the `source` query parameter. */
export const resultsSourceUrlParam = {
  REVIEW: "review",
  CHALLENGE: "challenge",
  HANDWRITING: "handwriting",
} as const;

/** Mode values passed to handwriting_test.html via the `mode` query parameter. */
export const handwritingModeUrlParam = {
  TEST: "test",
  PRACTICE: "practice",
} as const;

/** Group names. */
export const group = {
  G1:   "group_1",
  G2:   "group_2",
  G3:   "group_3",
  G4:   "group_4",
  G5:   "group_5",
  G6:   "group_6",
  G8_1: "group_8_1",
  G8_2: "group_8_2",
  G8_3: "group_8_3",
  G8_4: "group_8_4",
  G8_5: "group_8_5",
  G8_6: "group_8_6",
};

/**
 * Human-friendlier group display names. Keys come from the curriculum.
 */
export const groupDisplay: Record<string, string> = {
  group_1: "e1",
  group_2: "e2",
  group_3: "e3",
  group_4: "e4",
  group_5: "e5",
  group_6: "e6",
  group_8_1: "m1",
  group_8_2: "m2",
  group_8_3: "m3",
  group_8_4: "m4",
  group_8_5: "m5",
  group_8_6: "m6",
};

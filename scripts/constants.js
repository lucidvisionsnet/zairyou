/**
 * This file containts constants for things like interval IDs and strings
 * we would otherwise be passing around literally. We bundle all constants in
 * an object for namespaceing's sake, so we need to do nested freezing at
 * import time.
 */

function nested_freeze(obj) {
  if (obj === null || typeof obj != "object" || Object.isFrozen(obj)) {
    return obj;
  }

  Object.keys(obj).forEach(key => {
    nested_freeze(obj[key]);
  });

  return Object.freeze(obj);
}

/**
 * Factory function, required because we want to define possible options for
 * some other property and then set the value of said property by referring to
 * the possible options stored in the same object. `this` is unbound while the
 * object is being created, and we want to freeze the object we create. So,
 * create the partially-initialized object, finish one-off initialization,
 * freeze the final object, and then return it.
 */
function create_constants() {
  const c = {
    /** The default number of items to fill a learning batch with. */
    DEFAULT_BATCH_SIZE: 5,

    IncorrectBehavior: {
      PREVIOUS: "previous",
      RESET: "reset",
    },

    /**
     * The minimum window width required for the view area to be considered
     * wide. Narrow layouts will be rendered if the view area is smaller than
     * this.
     */
    MIN_WIDE_WINDOW_SIZE_PX: 720,

    /**
     * The default action to take if the user answers an item incorrectly in
     * a review.
     */
    DEFAULT_INCORRECT_BEHAVIOR: null,

    /** A map of human-friendlier string names of interval IDs to numeric IDs. */
    Interval: {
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
    },

    /**
     * A map of numeric interval IDs to temporal durations for intervals that
     * participate in review scheduling. Recall that Zairyou treats any month as
     * having 30 days for the purpose of review scheduling. We specify all times
     * in hours so that we can leverage Temporal's duration math without
     * worrying about the nuances of days, such as those with leap seconds.
     */
    IntervalDurations: {
     1: Temporal.Duration.from({ hours: 6 }),
     2: Temporal.Duration.from({ hours: 12 }),
     3: Temporal.Duration.from({ hours: 24 }),
     4: Temporal.Duration.from({ hours: 48 }),
     5: Temporal.Duration.from({ hours: 96 }),
     6: Temporal.Duration.from({ hours: 192 }),
     7: Temporal.Duration.from({ hours: 384 }),
     8: Temporal.Duration.from({ hours: 720 }),
     9: Temporal.Duration.from({ hours: 1440 }),
    },

    ReviewModeUrlParam: {
      LEARN: "learn",
      LEARN_CUSTOM: "learn_custom",
      NORMAL: "normal",
      CHALLENGE: "challenge",
    },

    /** Group names. */
    Group: {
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
    },

    /**
     * Human-friendlier group display names. Keys come from the curriculum.
     */
    GroupDisplay: {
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
    },

    /** Interval ID display names for the UI. */
    IntervalDisplay: {
      0: "New",
      1: "6 h",
      2: "12 h",
      3: "1 d",
      4: "2 d",
      5: "4 d",
      6: "8 d",
      7: "16 d",
      8: "1 mo",
      9: "2 mo",
      20: "Complete",
      30: "Suspended",
    },
  };

  c.DEFAULT_INCORRECT_BEHAVIOR = c.IncorrectBehavior.PREVIOUS;
  return c;
}

export const Constants = nested_freeze(create_constants());

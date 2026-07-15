/** Canonical type definitions for objects passed around interfaces. */

import { Constants } from "./constants.js";

export const Types = {
  /**
   * Creates a user state object.
   *
   * @param {string} literal - The kanji literal the state is for.
   * @param {Object} [props] - Properties to initialize the user state with.
   *   This function prints a warning if unsupported properties exist in the
   *   provided object. If the caller does not provide a property needed to
   *   initialize the object, a default value is used.
   *
   *   Properties:
   *   - interval_id: {number}
   *   - previous_interval_id: {number|null}
   *   - last_reviewed: {Date string|null}
   *   - available_at: {Date string|null}
   *   - user_meanings: {string}
   *   - user_hint: {string}
   *
   * @return {Object} The user state object in canonical form.
   */
  create_user_state(
    literal,
    {
      interval_id,
      previous_interval_id,
      last_reviewed,
      available_at,
      user_meanings,
      user_hint,
      ...unsupported_keys} = {}
  ) {
    if (unsupported_keys.length) {
      console.error(`types: unsupported keys provided to create_user_state: ${unsupported_keys}`);
    }

    return {
      literal: literal,
      interval_id: interval_id || Constants.Interval.NEW,
      previous_interval_id: previous_interval_id || null,
      last_reviewed: last_reviewed || null,
      available_at: available_at || null,
      user_meanings: user_meanings || "",
      user_hint: user_hint || "",
    };
  },
};

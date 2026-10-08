/**
 * Utilities to build batches of kanji.
 */

import * as Constants from "./constants.js";
import * as Database  from "./database.js";
import * as Types     from "./types.js";

function curriculumAsSingleArray(curriculum: Types.Curriculum): string[] {
  return [
    ...curriculum.group_1,
    ...curriculum.group_2,
    ...curriculum.group_3,
    ...curriculum.group_4,
    ...curriculum.group_5,
    ...curriculum.group_6,
    ...curriculum.group_8_1,
    ...curriculum.group_8_2,
    ...curriculum.group_8_3,
    ...curriculum.group_8_4,
    ...curriculum.group_8_5,
    ...curriculum.group_8_6,
  ];
}

/**
 * @return {Promise<string[]>} All underway kanji literals in curriculum order.
 */
export async function buildBatchUnderway(db: IDBDatabase): Promise<string[]> {
  const batch: string[] = [];
  const curriculum_obj = await Database.getCurriculum(db);
  const curriculum = curriculumAsSingleArray(curriculum_obj);

  for (const item of curriculum) {
    const kanjiState = await Database.getKanjiState(db, item);
    if (kanjiState.intervalId > Constants.interval.NEW &&
        kanjiState.intervalId < Constants.interval.COMPLETE) {
      batch.push(item);
    }
  }

  return batch;
}

/**
 * @return {Promise<string[]>} All completed kanji literals in curriculum order.
 */
export async function buildBatchCompleted(db: IDBDatabase): Promise<string[]> {
  const batch: string[] = [];
  const curriculum_obj = await Database.getCurriculum(db);
  const curriculum = curriculumAsSingleArray(curriculum_obj);

  for (const item of curriculum) {
    const kanjiState = await Database.getKanjiState(db, item);
    if (kanjiState.intervalId === Constants.interval.COMPLETE ||
        kanjiState.intervalId === Constants.interval.SUSPENDED) {
      batch.push(item);
    }
  }

  return batch;
}

/**
 * @return {Promise<string[]>} All completed kanji literals in curriculum order.
 */
export async function buildBatchUnderwayAndCompleted(db: IDBDatabase): Promise<string[]> {
  const batch: string[] = [];
  const curriculum_obj = await Database.getCurriculum(db);
  const curriculum = curriculumAsSingleArray(curriculum_obj);

  for (const item of curriculum) {
    const kanjiState = await Database.getKanjiState(db, item);
    if ((kanjiState.intervalId > Constants.interval.NEW &&
         kanjiState.intervalId < Constants.interval.COMPLETE) ||
         kanjiState.intervalId === Constants.interval.COMPLETE ||
         kanjiState.intervalId === Constants.interval.SUSPENDED) {
      batch.push(item);
    }
  }

  return batch;
}

/**
 * @return {Promise<string[]>} All kanji literals in curriculum order.
 */
export async function buildBatchAll(db: IDBDatabase): Promise<string[]> {
  const curriculum = await Database.getCurriculum(db);
  const batch = curriculumAsSingleArray(curriculum);
  return batch;
}

/**
 * @return {string[]} A randomly-shuffled version of `batch`. `batch` is not modified.
 */
export function shuffle(batch: string[]): string[] {
  const shuffled = [...batch]; 
  
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    // ! is safe as j is always in bounds.
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  
  return shuffled;
}

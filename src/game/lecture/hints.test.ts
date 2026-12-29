import { describe, expect, it } from 'vitest';
import { REAL_RANDOM_EXERCISES } from '../real-random';
import { lectureExercises } from './exercises';
import { HINTS } from './hints';

const ids = [...lectureExercises().map(({ id }) => id), ...REAL_RANDOM_EXERCISES.map(({ id }) => id)];

describe('the hints', () => {
  it('cover every exercise on the page and nothing else', () => {
    expect(Object.keys(HINTS).sort()).toEqual([...ids].sort());
    for (const exercise of lectureExercises()) expect(exercise.hints).toBe(HINTS[exercise.id]);
  });

  it.each(ids)('%s: three different hints, with no program in them', (id) => {
    const { look, idea, outline } = HINTS[id]!;
    expect(new Set([look, idea, outline]).size).toBe(3);
    for (const text of [look, idea, outline]) {
      expect(text.length).toBeGreaterThan(40);
      expect(text).not.toMatch(/\n|\bdef |\bawait\b|==|oracle\.\w+\(/);
    }
    // Only the last hint may say what to return.
    expect(`${look} ${idea}`).not.toMatch(/\breturn [01]\b/i);
  });
});

import { describe, expect, it } from 'vitest';
import { explainGuessing } from './nudge';

const base = { lastQueries: 1, hints: false } as const;

describe('what a batch that does no better than guessing tells the student', () => {
  it('stays silent when the program does better than guessing', () => {
    expect(explainGuessing({ ...base, wins: 200, completed: 200, worlds: [[100, 0], [0, 100]] })).toBe('');
    // A clear but partial advantage, such as the one-query exposed-bit attack.
    expect(explainGuessing({ ...base, wins: 150, completed: 200, worlds: [[50, 50], [0, 100]] })).toBe('');
  });

  it('says so when the program asked nothing', () => {
    expect(explainGuessing({ ...base, wins: 101, completed: 200, worlds: [[101, 0], [99, 0]], lastQueries: 0 })).toContain('did not ask the oracle anything in the last game');
  });

  it('names the one answer that a program always gives', () => {
    expect(explainGuessing({ ...base, wins: 101, completed: 200, worlds: [[101, 0], [99, 0]] })).toContain('returned 0 in every game');
    expect(explainGuessing({ ...base, wins: 99, completed: 200, worlds: [[0, 101], [0, 99]] })).toContain('returned 1 in every game');
  });

  it('is not fooled by a lucky or unlucky batch of one fixed answer', () => {
    expect(explainGuessing({ ...base, wins: 9, completed: 10, worlds: [[9, 0], [1, 0]] })).toContain('returned 0 in every game');
    expect(explainGuessing({ ...base, wins: 1, completed: 10, worlds: [[1, 0], [9, 0]] })).toContain('returned 0 in every game');
  });

  it('does not call a perfect program constant when only one world came up', () => {
    expect(explainGuessing({ ...base, wins: 10, completed: 10, worlds: [[0, 0], [0, 10]] })).toBe('');
  });

  it('points at swapped answers when the program is reliably wrong', () => {
    const text = explainGuessing({ ...base, wins: 0, completed: 50, worlds: [[0, 25], [25, 0]] });
    expect(text).toContain('may be swapped');
    expect(text).not.toContain('no better than guessing');
  });

  it('suggests more games only when there were few', () => {
    const few = explainGuessing({ ...base, wins: 6, completed: 10, worlds: [[3, 2], [2, 3]] });
    expect(few).toContain('only 10 games, so try more');
    expect(explainGuessing({ ...base, wins: 104, completed: 200, worlds: [[52, 48], [48, 52]] })).not.toContain('try more');
  });

  it('mentions hints only where the exercise has them', () => {
    const context = { ...base, wins: 104, completed: 200, worlds: [[52, 48], [48, 52]] } as const;
    expect(explainGuessing(context)).not.toContain('hints');
    expect(explainGuessing({ ...context, hints: true })).toContain('hints just above the solution');
  });
});

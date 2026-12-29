import { describe, expect, it } from 'vitest';
import { explainFailure, PYTHON_UNAVAILABLE } from './failure';

const SOURCE = 'def adversary(oracle) -> int:\n    y = oracle.f(byt(16))\n    return 1\n';
const inGame = { source: SOURCE, game: 4, games: 10, pythonUnavailable: false };

describe('what a failed run tells the student', () => {
  it('names the game, the error, the line and its text, the count and the next step', () => {
    expect(explainFailure("Line 2: NameError: name 'byt' is not defined", inGame)).toBe(
      "Game 4 of 10 stopped the run. Line 2: NameError: name 'byt' is not defined. Line 2 reads “y = oracle.f(byt(16))”."
      + ' This game counts as an error, not as a loss. Fix the program, then run it again.',
    );
  });

  it('leaves the game number out of a single game and quotes no line when none is named', () => {
    const text = explainFailure('Your program exceeded its 4000 ms time limit for one game.', { ...inGame, game: 1, games: 1 });
    expect(text).toBe('Your program exceeded its 4000 ms time limit for one game. This game counts as an error, not as a loss. Fix the program, then run it again.');
  });

  it('does not invent a line that the program does not have, or quote an empty one', () => {
    expect(explainFailure('Line 40: SyntaxError: unexpected EOF', inGame)).not.toContain('reads');
    expect(explainFailure('Line 1: SyntaxError: x', { ...inGame, source: '\nreturn 1' })).not.toContain('reads');
  });

  it('shortens a very long line', () => {
    const text = explainFailure('Line 1: SyntaxError: x', { ...inGame, source: 'y'.repeat(500) });
    expect(text).toContain(`${'y'.repeat(119)}…”`);
    expect(text).not.toContain('y'.repeat(120));
  });

  it('does not blame the program when Python never started', () => {
    const message = 'Python could not be loaded: pyodide.asm.wasm did not download (are you offline?).';
    expect(PYTHON_UNAVAILABLE.test(message)).toBe(true);
    const text = explainFailure(message, { ...inGame, game: 0, pythonUnavailable: true });
    expect(text).toContain('No game was played. Your program is not the cause');
    expect(text).not.toContain('Fix the program');
    const inBrowser = explainFailure('Python could not run synchronous oracle calls in this browser. Update your browser or use the take-home Python kit.', { ...inGame, game: 1, pythonUnavailable: true });
    expect(inBrowser).toContain('This game counts as an error, not as a loss. Your program is not the cause');
    expect(inBrowser).not.toContain('Fix the program');
  });

  it('says that nothing was played when the program was refused before its first game', () => {
    expect(explainFailure('Enter a Python attack program of 1–16,000 characters.', { ...inGame, game: 0 }))
      .toBe('Enter a Python attack program of 1–16,000 characters. No game was played. Change the program, then run it again.');
  });
});

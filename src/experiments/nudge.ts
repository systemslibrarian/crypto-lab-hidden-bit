import { estimateAdvantage } from '../game/advantage';

/** What a finished batch of a distinguishing game showed. */
export interface NudgeContext {
  readonly wins: number;
  readonly completed: number;
  /** Completed games by hidden bit, then by guess. */
  readonly worlds: readonly [readonly [number, number], readonly [number, number]];
  /** Oracle calls in the last game. */
  readonly lastQueries: number;
  readonly hints: boolean;
}

/** Below this many games, a small real advantage often stays inside the interval. */
const FEW_GAMES = 200;

/**
 * One next step for a program that does no better than guessing, or an empty
 * string when it does better. Pure text, so it is tested without a browser.
 * It never says what the construction's weakness is; that is what hints are for.
 */
export function explainGuessing({ wins, completed, worlds, lastQueries, hints }: NudgeContext): string {
  const more = hints ? ' If you are stuck, there are hints just above the solution.' : '';
  const nothingAsked = `This is no better than guessing. Your program did not ask the oracle anything in the last game, so it had nothing to test. Send the oracle an input and look at the answer.${more}`;
  // One fixed answer carries no information, however lucky the batch was, so
  // this comes before the interval is read.
  const bothWorlds = worlds.every(([zero, one]) => zero + one > 0);
  const constant = ([0, 1] as const).find((guess) => worlds.every((row) => row[1 - guess] === 0));
  if (bothWorlds && constant !== undefined) {
    return lastQueries === 0 ? nothingAsked
      : `This is no better than guessing. Your program returned ${constant} in every game, whatever the oracle answered. Check that your test can come out both ways.${more}`;
  }
  const { low, high } = estimateAdvantage(wins, completed);
  if (low > 0) return '';
  if (lastQueries === 0) return nothingAsked;
  if (high < 0) {
    return 'Your program is wrong more often than it is right, so it does see a difference. Check what 1 and 0 mean in this game: the two answers may be swapped.';
  }
  const few = completed < FEW_GAMES ? ` A small advantage can also stay hidden in only ${completed} games, so try more.` : '';
  return `These games do not show that your program does better than guessing. Look at the oracle transcript below: what is always true in one world, but rarely true in the other?${few}${more}`;
}

import { describe, expect, it } from 'vitest';
import {
  judgeGap,
  MAX_GAP_HALF_WIDTH,
  reductionStatistics,
  runDdhReduction,
  suggestTrials,
} from './ddh';

/**
 * Wilson 95% bounds for a proportion, written out here rather than imported
 * from src/game/advantage.ts, so the expected intervals below do not come from
 * the code under test.
 */
function wilson(successes: number, trials: number): { low: number; high: number } {
  const z = 1.959963984540054;
  const p = successes / trials;
  const denominator = 1 + (z * z) / trials;
  const center = (p + (z * z) / (2 * trials)) / denominator;
  const radius = (z / denominator) * Math.sqrt((p * (1 - p)) / trials + (z * z) / (4 * trials * trials));
  return { low: Math.max(0, center - radius), high: Math.min(1, center + radius) };
}

describe('ElGamal IND-CPA to DDH wrapper', () => {
  it.each(['random', 'reencrypt'] as const)('runs B around the %s adversary', async (adversary) => {
    const result = await runDdhReduction(40, adversary);
    expect(result.aWins).toBeGreaterThanOrEqual(0);
    expect(result.aWins).toBeLessThanOrEqual(40);
    expect(result.expectedB).toBe(result.aAdvantage / 2);
    // Signed estimates: B's edge can be negative in a finite run.
    expect(result.bAdvantage).toBeGreaterThanOrEqual(-1);
    expect(result.bAdvantage).toBeLessThanOrEqual(1);
    expect(result.trace).toHaveLength(4);
  });

  it('refuses an odd trial count so DDH and random samples stay balanced', async () => {
    await expect(runDdhReduction(21, 'random')).rejects.toThrow();
  });

  it('labels the random guesser, and only the random guesser, as the null control', async () => {
    expect((await runDdhReduction(20, 'random')).nullControl).toBe(true);
    expect((await runDdhReduction(20, 'reencrypt')).nullControl).toBe(false);
  });

  it('gives a verdict at 2,000 trials: the gap interval is always narrow enough there', async () => {
    // Wilson intervals are widest at a rate of one half, where they still reach
    // only about 0.084 at 2,000 trials, so no run can be too small to tell.
    const result = await runDdhReduction(2_000, 'random');
    expect(result.gapHalfWidth).toBeLessThanOrEqual(MAX_GAP_HALF_WIDTH);
    expect(result.verdict).not.toBe('too-small');
  }, 120_000);
});

describe('signed reduction statistics', () => {
  it('keeps the sign of every estimate instead of taking absolute values', () => {
    // A wins 81 of 200 (edge −0.19); B says DDH on 45 of 100 DH tuples and 50 of 100 random ones.
    const stats = reductionStatistics(200, 81, 45, 50);
    expect(stats.aAdvantage).toBeCloseTo(-0.19, 12);
    expect(stats.bAdvantage).toBeCloseTo(-0.05, 12);
    expect(stats.expectedB).toBeCloseTo(-0.095, 12);
    expect(stats.gap).toBeCloseTo(0.045, 12);
  });

  it('builds every interval from independent Wilson bounds, joined end to end', () => {
    const stats = reductionStatistics(200, 119, 55, 50);
    const a = wilson(119, 200);
    const dh = wilson(55, 100);
    const random = wilson(50, 100);
    expect(stats.aInterval.low).toBeCloseTo(2 * a.low - 1, 12);
    expect(stats.aInterval.high).toBeCloseTo(2 * a.high - 1, 12);
    expect(stats.bInterval.low).toBeCloseTo(dh.low - random.high, 12);
    expect(stats.bInterval.high).toBeCloseTo(dh.high - random.low, 12);
    expect(stats.expectedBInterval.low).toBeCloseTo(stats.aInterval.low / 2, 12);
    expect(stats.expectedBInterval.high).toBeCloseTo(stats.aInterval.high / 2, 12);
    expect(stats.gapInterval.low).toBeCloseTo(stats.bInterval.low - stats.expectedBInterval.high, 12);
    expect(stats.gapInterval.high).toBeCloseTo(stats.bInterval.high - stats.expectedBInterval.low, 12);
    expect(stats.gapHalfWidth).toBeCloseTo((stats.gapInterval.high - stats.gapInterval.low) / 2, 12);
  });

  it('says the reviewer’s 200-trial random-guess run is too small to tell, not a pass', () => {
    // The reported run: A at 0.190, B at 0.050, A / 2 at 0.095, width about ±0.26.
    const stats = reductionStatistics(200, 119, 55, 50);
    expect(stats.aAdvantage).toBeCloseTo(0.19, 12);
    expect(stats.bAdvantage).toBeCloseTo(0.05, 12);
    expect(stats.gapHalfWidth).toBeGreaterThan(0.25);
    expect(stats.gapInterval.low).toBeLessThan(0);
    expect(stats.gapInterval.high).toBeGreaterThan(0);
    expect(stats.verdict).toBe('too-small');
    expect(stats.suggestedTrials).toBeGreaterThan(200);
    expect(stats.suggestedTrials % 20).toBe(0);
  });

  it('agrees only when the samples support it', () => {
    const stats = reductionStatistics(2_000, 1_000, 500, 500);
    expect(stats.gap).toBe(0);
    expect(stats.gapHalfWidth).toBeLessThanOrEqual(MAX_GAP_HALF_WIDTH);
    expect(stats.verdict).toBe('agrees');
    expect(stats.suggestedTrials).toBe(2_000);
  });

  it('raises an alarm when the gap interval leaves out 0', () => {
    // B says DDH far more often on DH tuples than A's edge allows.
    expect(reductionStatistics(2_000, 1_000, 700, 500).verdict).toBe('outside');
    expect(reductionStatistics(2_000, 1_000, 300, 500).verdict).toBe('outside');
  });
});

describe('the gap judgement', () => {
  it('is too small to tell when the interval contains 0 but is wider than the limit', () => {
    expect(judgeGap({ low: -0.3, high: 0.21 })).toBe('too-small');
    expect(judgeGap({ low: -0.1000001, high: 0.1000001 })).toBe('too-small');
  });

  it('agrees when the interval contains 0 and stays within the limit', () => {
    expect(judgeGap({ low: -0.1, high: 0.1 })).toBe('agrees');
    expect(judgeGap({ low: -0.02, high: 0.15 })).toBe('agrees');
    expect(judgeGap({ low: 0, high: 0 })).toBe('agrees');
  });

  it('is outside whenever the interval leaves out 0, whatever its width', () => {
    expect(judgeGap({ low: 0.01, high: 0.05 })).toBe('outside');
    expect(judgeGap({ low: -0.9, high: -0.001 })).toBe('outside');
    expect(judgeGap({ low: 0.001, high: 0.9 })).toBe('outside');
  });

  it('suggests the fewest trials, in steps of 20, that would give a verdict at the same rates', () => {
    // At rates of one half the gap interval first reaches ±0.1 at 1,420 trials.
    expect(suggestTrials(200, 100, 50, 50)).toBe(1_420);
    expect(reductionStatistics(1_400, 700, 350, 350).verdict).toBe('too-small');
    expect(reductionStatistics(1_420, 710, 355, 355).verdict).toBe('agrees');
    expect(suggestTrials(2_000, 1_000, 500, 500)).toBe(2_000);
    // A trial count off the input's step is rounded up to the next step.
    expect(suggestTrials(210, 105, 52, 53) % 20).toBe(0);
    // A limit no run can reach asks for more than the page allows.
    expect(suggestTrials(200, 100, 50, 50, 0.01)).toBeGreaterThan(5_000);
  });
});

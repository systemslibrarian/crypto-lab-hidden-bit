import { ristretto255 } from '@noble/curves/ed25519.js';
import { randomGuess } from '../adversaries/random';
import { reencryptAndCompare } from '../adversaries/reencrypt';
import { estimateAdvantage } from '../game/advantage';
import type { CpaAdversary, EncryptionOracle } from '../game/types';
import {
  createElGamalContext,
  messageToPoint,
  randomRistrettoScalar,
  serializeElGamal,
} from '../schemes/elgamal';
import { randomBit, textEncoder } from '../schemes/utils';

export type ReductionAdversary = 'random' | 'reencrypt';

/**
 * How a run compares with the identity Adv(B) = Adv(A) / 2.
 *
 *   too-small — the gap interval contains 0 but is too wide to say anything.
 *   agrees    — the gap interval contains 0 and is narrow enough to mean it.
 *   outside   — the gap interval does not contain 0.
 */
export type ReductionVerdict = 'too-small' | 'agrees' | 'outside';

export interface Interval {
  readonly low: number;
  readonly high: number;
}

/**
 * A verdict needs the gap interval to reach no further than this on either
 * side of its centre. Wider than that, a match and a mismatch of about twice
 * this size look the same, so the page says the run is too small to tell.
 */
export const MAX_GAP_HALF_WIDTH = 0.1;

/** The trial input's limits, shared by the page and runDdhReduction. */
export const MIN_REDUCTION_TRIALS = 20;
export const MAX_REDUCTION_TRIALS = 5_000;
const TRIAL_STEP = 20;

/**
 * Every number the exhibit shows, all SIGNED.
 *
 * The identity holds for the true probabilities, with or without absolute
 * values. A finite run only estimates them, and taking the absolute value of an
 * estimate turns ordinary noise around 0 into an apparent positive edge. So the
 * comparison is made on signed estimates and their intervals.
 */
export interface ReductionStatistics {
  readonly trials: number;
  /** A's wins in its own IND-CPA game of `trials` games. */
  readonly aWins: number;
  /** Signed: 2 · aWins / trials − 1. */
  readonly aAdvantage: number;
  /** Wilson 95% interval for aAdvantage. */
  readonly aInterval: Interval;
  /** DDH tuples and random tuples each: trials / 2. */
  readonly perWorld: number;
  /** How often B said "DDH" on real DDH tuples, and on random tuples. */
  readonly dhSaysDh: number;
  readonly randomSaysDh: number;
  /** Signed: Pr[B = 1 | DH] − Pr[B = 1 | random], estimated. */
  readonly bAdvantage: number;
  /** The two per-world Wilson intervals combined end to end. */
  readonly bInterval: Interval;
  /** The identity's prediction for B: aAdvantage / 2, with A's interval halved. */
  readonly expectedB: number;
  readonly expectedBInterval: Interval;
  /** Signed gap B − A / 2, and its interval: B's interval and A / 2's combined end to end. */
  readonly gap: number;
  readonly gapInterval: Interval;
  readonly gapHalfWidth: number;
  readonly verdict: ReductionVerdict;
  /** The fewest trials, in steps of 20, that would bring this run's gap interval within MAX_GAP_HALF_WIDTH. */
  readonly suggestedTrials: number;
}

export interface ReductionResult extends ReductionStatistics {
  readonly adversary: ReductionAdversary;
  /** The random guesser: its true advantage is 0, so any edge it shows is noise. */
  readonly nullControl: boolean;
  readonly trace: readonly string[];
}

const MESSAGE_BYTES = [textEncoder.encode('LEFT!'), textEncoder.encode('RIGHT')] as const;
const MESSAGES = [messageToPoint(MESSAGE_BYTES[0]), messageToPoint(MESSAGE_BYTES[1])] as const;

/** Wilson 95% interval for a proportion, from the advantage-scale estimate. */
function rateInterval(successes: number, trials: number): Interval {
  const estimate = estimateAdvantage(successes, trials);
  return { low: (estimate.low + 1) / 2, high: (estimate.high + 1) / 2 };
}

/**
 * Judge a gap interval. A gap that excludes 0 disagrees with the identity
 * whatever its width. One that contains 0 only agrees with it when it is also
 * narrow; otherwise the run is too small to tell.
 */
export function judgeGap(interval: Interval, maxHalfWidth: number = MAX_GAP_HALF_WIDTH): ReductionVerdict {
  if (interval.low > 0 || interval.high < 0) return 'outside';
  const halfWidth = (interval.high - interval.low) / 2;
  if (halfWidth > maxHalfWidth) return 'too-small';
  return 'agrees';
}

type Measured = Omit<ReductionStatistics, 'verdict' | 'suggestedTrials'>;

/** Every displayed number from the four counts a run produces, before any judgement. */
function measure(trials: number, aWins: number, dhSaysDh: number, randomSaysDh: number): Measured {
  const perWorld = trials / 2;
  const aEstimate = estimateAdvantage(aWins, trials);
  const aAdvantage = aEstimate.estimate;
  const aInterval = { low: aEstimate.low, high: aEstimate.high };
  const dhRate = rateInterval(dhSaysDh, perWorld);
  const randomRate = rateInterval(randomSaysDh, perWorld);
  const bAdvantage = dhSaysDh / perWorld - randomSaysDh / perWorld;
  const bInterval = { low: dhRate.low - randomRate.high, high: dhRate.high - randomRate.low };
  const expectedB = aAdvantage / 2;
  const expectedBInterval = { low: aInterval.low / 2, high: aInterval.high / 2 };
  const gapInterval = { low: bInterval.low - expectedBInterval.high, high: bInterval.high - expectedBInterval.low };
  return {
    trials,
    aWins,
    aAdvantage,
    aInterval,
    perWorld,
    dhSaysDh,
    randomSaysDh,
    bAdvantage,
    bInterval,
    expectedB,
    expectedBInterval,
    gap: bAdvantage - expectedB,
    gapInterval,
    gapHalfWidth: (gapInterval.high - gapInterval.low) / 2,
  };
}

/**
 * The smallest trial count, in the input's steps of 20, at which a run with the
 * same observed rates would bring the gap interval within the limit. A value
 * above MAX_REDUCTION_TRIALS means the page cannot run enough trials. It is an
 * estimate for the next run, not a promise: the rates will move.
 */
export function suggestTrials(
  trials: number,
  aWins: number,
  dhSaysDh: number,
  randomSaysDh: number,
  maxHalfWidth: number = MAX_GAP_HALF_WIDTH,
): number {
  if (measure(trials, aWins, dhSaysDh, randomSaysDh).gapHalfWidth <= maxHalfWidth) return trials;
  const aRate = aWins / trials;
  const dhRate = dhSaysDh / (trials / 2);
  const randomRate = randomSaysDh / (trials / 2);
  for (let next = Math.ceil((trials + 1) / TRIAL_STEP) * TRIAL_STEP; next <= MAX_REDUCTION_TRIALS; next += TRIAL_STEP) {
    const half = next / 2;
    const width = measure(next, Math.round(aRate * next), Math.round(dhRate * half), Math.round(randomRate * half)).gapHalfWidth;
    if (width <= maxHalfWidth) return next;
  }
  return MAX_REDUCTION_TRIALS + TRIAL_STEP;
}

/**
 * Every displayed number, with its verdict and a trial suggestion, from the
 * four counts a run produces. Pure, so the statistics and the verdict can be
 * tested without running any ElGamal.
 */
export function reductionStatistics(
  trials: number,
  aWins: number,
  dhSaysDh: number,
  randomSaysDh: number,
): ReductionStatistics {
  const measured = measure(trials, aWins, dhSaysDh, randomSaysDh);
  return {
    ...measured,
    verdict: judgeGap(measured.gapInterval),
    suggestedTrials: suggestTrials(trials, aWins, dhSaysDh, randomSaysDh),
  };
}

async function guess(
  strategy: ReductionAdversary,
  challenge: Uint8Array,
  oracle: EncryptionOracle,
): Promise<0 | 1> {
  const adversary: CpaAdversary = strategy === 'random' ? randomGuess : reencryptAndCompare;
  return adversary.guess(
    { ciphertext: { bytes: challenge }, messages: MESSAGE_BYTES, schemeId: 'elgamal' },
    oracle,
  );
}

export async function runDdhReduction(trials: number, adversary: ReductionAdversary): Promise<ReductionResult> {
  if (!Number.isInteger(trials) || trials < MIN_REDUCTION_TRIALS || trials > MAX_REDUCTION_TRIALS || trials % 2 !== 0) {
    throw new Error('Reduction trials must be an even integer from 20 through 5,000.');
  }
  const context = createElGamalContext();
  let aWins = 0;
  for (let index = 0; index < trials; index += 1) {
    const bit = randomBit();
    const challenge = context.encrypt(MESSAGES[bit]);
    const aGuess = await guess(adversary, challenge.bytes, {
      encrypt: async (message) => context.encrypt(messageToPoint(message)),
    });
    aWins += Number(aGuess === bit);
  }
  const half = trials / 2;
  let outputsDhOnDh = 0;
  let outputsDhOnRandom = 0;
  for (let tupleKind = 0; tupleKind < 2; tupleKind += 1) {
    for (let index = 0; index < half; index += 1) {
      const exponentA = randomRistrettoScalar();
      const exponentB = randomRistrettoScalar();
      const publicPoint = ristretto255.Point.BASE.multiply(exponentB);
      const tuplePoint = tupleKind === 1
        ? ristretto255.Point.BASE.multiply((exponentA * exponentB) % ristretto255.Point.Fn.ORDER)
        : ristretto255.Point.BASE.multiply(randomRistrettoScalar());
      const challengeBit = randomBit();
      const c1 = ristretto255.Point.BASE.multiply(exponentA);
      const c2 = MESSAGES[challengeBit].add(tuplePoint);
      const challenge = serializeElGamal(c1, c2);
      const oracle: EncryptionOracle = { encrypt: async (message) => {
        const ephemeral = randomRistrettoScalar();
        const first = ristretto255.Point.BASE.multiply(ephemeral);
        const second = messageToPoint(message).add(publicPoint.multiply(ephemeral));
        return { bytes: serializeElGamal(first, second) };
      } };
      const aGuess = await guess(adversary, challenge, oracle);
      const bOutputsDh = aGuess === challengeBit;
      if (tupleKind === 1) outputsDhOnDh += Number(bOutputsDh);
      else outputsDhOnRandom += Number(bOutputsDh);
    }
  }
  return {
    ...reductionStatistics(trials, aWins, outputsDhOnDh, outputsDhOnRandom),
    adversary,
    nullControl: adversary === 'random',
    trace: [
      'B receives (G, aG, bG, T) and chooses the challenge message bit.',
      'B gives A the ElGamal-shaped ciphertext (aG, Mb + T).',
      'If A guesses the message, B answers DDH; otherwise B answers random.',
      'Under this convention, Adv(B) = Adv(A) / 2 in the underlying probabilities.',
    ],
  };
}

// [extension] point: add a second reduction, such as PRF security implying MAC security.
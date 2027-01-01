/**
 * Blum–Micali generator over the RFC 3526 2048-bit MODP prime (Exhibit 10).
 *
 * Definitions follow Blum and Micali, "How to Generate Cryptographically Strong
 * Sequences of Pseudorandom Bits", SIAM J. Comput. 13(4), 1984:
 *
 *   - B_{p,g}(x) = 1 iff x is the g-principal square root of x^2, i.e. iff the index s
 *     of x (x = g^s with s in [1, p-1]) has s <= (p-1)/2 (Section 3.3, Remark 1).
 *   - f(x) = g^x mod p permutes [1, p-1], and B(f(x)) = [x <= (p-1)/2]. The page calls
 *     that bit `halfPredicate(x)` (proof of Theorem 4).
 *   - The generator computes x_0, x_1 = f(x_0), ... and emits B(f(x_i)) = halfPredicate(x_i)
 *     last-first (Theorem 2), so every bit already emitted is computable from a later state.
 *
 * Everything here is plain BigInt arithmetic; src/proofs/blumMicali.test.ts cross-checks
 * the modular exponentiation and the Legendre symbol against @noble/curves.
 */
export type Bit = 0 | 1;

/** RFC 3526, section 3: the 2048-bit MODP group prime (a safe prime, p = 2q + 1). */
export const RFC3526_2048_HEX = [
  'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD1',
  '29024E088A67CC74020BBEA63B139B22514A08798E3404DD',
  'EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245',
  'E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED',
  'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3D',
  'C2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F',
  '83655D23DCA3AD961C62F356208552BB9ED529077096966D',
  '670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B',
  'E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9',
  'DE2BCBF6955817183995497CEA956AE515D2261898FA0510',
  '15728E5A8AACAA68FFFFFFFFFFFFFFFF',
].join('');

export const BM_P = BigInt(`0x${RFC3526_2048_HEX}`);
/** q = (p - 1) / 2, also the largest index with B = 1. */
export const BM_HALF = (BM_P - 1n) / 2n;
/** RFC 3526 publishes g = 2, which is a square mod this p and so generates only the squares. */
export const RFC3526_GENERATOR = 2n;
/** The smallest primitive root of BM_P; the page recomputes that claim with Euler's criterion. */
export const BM_G = 11n;

export function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  if (modulus <= 1n) throw new Error('Modulus must exceed 1.');
  if (exponent < 0n) throw new Error('Exponent must be non-negative.');
  let result = 1n;
  let factor = ((base % modulus) + modulus) % modulus;
  let power = exponent;
  while (power > 0n) {
    if (power & 1n) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
    power >>= 1n;
  }
  return result;
}

/** Euler's criterion: a^((p-1)/2) mod p, reported as 1 (square), -1 (non-square) or 0. */
export function eulerCriterion(a: bigint, p: bigint): -1 | 0 | 1 {
  const value = modPow(a, (p - 1n) / 2n, p);
  if (value === 0n) return 0;
  if (value === 1n) return 1;
  if (value === p - 1n) return -1;
  throw new Error('Euler criterion needs an odd prime modulus.');
}

/** The Jacobi symbol (a/n) by quadratic reciprocity; equals the Legendre symbol for prime n. */
export function jacobi(a: bigint, n: bigint): -1 | 0 | 1 {
  if (n <= 0n || (n & 1n) === 0n) throw new Error('Jacobi symbol needs a positive odd modulus.');
  let top = ((a % n) + n) % n;
  let bottom = n;
  let sign: -1 | 1 = 1;
  while (top !== 0n) {
    while ((top & 1n) === 0n) {
      top >>= 1n;
      const residue = bottom % 8n;
      if (residue === 3n || residue === 5n) sign = sign === 1 ? -1 : 1;
    }
    [top, bottom] = [bottom, top];
    if (top % 4n === 3n && bottom % 4n === 3n) sign = sign === 1 ? -1 : 1;
    top %= bottom;
  }
  return bottom === 1n ? sign : 0;
}

/** g generates Z_p* for a safe prime p exactly when g^2 != 1 and g^((p-1)/2) != 1. */
export function isPrimitiveRootOfSafePrime(g: bigint, p: bigint): boolean {
  return modPow(g, 2n, p) !== 1n && modPow(g, (p - 1n) / 2n, p) !== 1n;
}

function assertIndex(x: bigint, p: bigint): void {
  if (x < 1n || x > p - 1n) throw new Error('A Blum–Micali state must lie in [1, p - 1].');
}

/** B(f(x)) = 1 iff x <= (p-1)/2: the Blum–Micali hard-core bit of g^x. */
export function halfPredicate(x: bigint, p: bigint = BM_P): Bit {
  assertIndex(x, p);
  return x <= (p - 1n) / 2n ? 1 : 0;
}

/** The parity of x. Balanced on [1, p - 1], and NOT hard-core for g^x: see lsbFromImage. */
export function lsbPredicate(x: bigint): Bit {
  return (x & 1n) === 1n ? 1 : 0;
}

/**
 * Predicts lsb(x) from y = g^x alone. For a primitive root g, y is a square exactly
 * when x is even (with x read in [1, p - 1], x = p - 1 is even and y = 1 is a square).
 */
export function lsbFromImage(y: bigint, p: bigint = BM_P): Bit {
  const symbol = eulerCriterion(y, p);
  if (symbol === 0) throw new Error('y must be a unit.');
  return symbol === 1 ? 0 : 1;
}

export type PrgConstruction = 'bm' | 'counter';

/** One step of each construction. `counter` is Blum–Micali's own Section 2.1 warning: f(x) = x + 1. */
export function nextState(construction: PrgConstruction, x: bigint, p: bigint = BM_P, g: bigint = BM_G): bigint {
  assertIndex(x, p);
  return construction === 'bm' ? modPow(g, x, p) : (x % (p - 1n)) + 1n;
}

/** States x_0 .. x_{length-1}. */
export function chain(construction: PrgConstruction, seed: bigint, length: number, p: bigint = BM_P, g: bigint = BM_G): bigint[] {
  if (!Number.isSafeInteger(length) || length < 1) throw new Error('Chain length must be a positive integer.');
  assertIndex(seed, p);
  const states = [seed];
  while (states.length < length) states.push(nextState(construction, states[states.length - 1]!, p, g));
  return states;
}

export interface GeneratorRun {
  readonly states: readonly bigint[];
  /** halfPredicate(x_i) in chain order, i = 0 .. m-1. */
  readonly chainBits: readonly Bit[];
  /** The generator's output: the chain bits last-first. */
  readonly emitted: readonly Bit[];
}

export function generate(construction: PrgConstruction, seed: bigint, bits: number, p: bigint = BM_P, g: bigint = BM_G): GeneratorRun {
  const states = chain(construction, seed, bits, p, g);
  const chainBits = states.map((state) => halfPredicate(state, p));
  return { states, chainBits, emitted: chainBits.slice().reverse() };
}

export const bitString = (bits: readonly Bit[]): string => bits.join('');

/** Randomness the game code is allowed to use; the page injects crypto.getRandomValues. */
export interface Randomness {
  bit(): Bit;
  /** A uniform integer in [0, bound). */
  below(bound: bigint): bigint;
}

export function uniformState(random: Randomness, p: bigint = BM_P): bigint {
  return random.below(p - 1n) + 1n;
}

export const PRG_OUTPUT_BITS = 4;
export type PrgAdversaryId = 'random' | 'monobit' | 'all-equal';

/** Each adversary sees the output bits only and answers 1 for "generator" or 0 for "uniform". */
export function runAdversary(id: PrgAdversaryId, bits: readonly Bit[], random: Randomness): Bit {
  if (id === 'random') return random.bit();
  const ones = bits.reduce<number>((sum, bit) => sum + bit, 0);
  if (id === 'monobit') return ones * 2 === bits.length ? 1 : 0;
  return ones === 0 || ones === bits.length ? 1 : 0;
}

/**
 * The first `length` emitted bits, sampled from their true distribution. Because f is a
 * permutation and the seed is uniform, the state x_{m-length} is itself uniform, so the
 * prefix needs only length - 1 applications of f.
 */
export function emittedPrefix(construction: PrgConstruction, length: number, random: Randomness): Bit[] {
  if (length === 0) return [];
  return generate(construction, uniformState(random), length).emitted.slice();
}

function uniformBits(length: number, random: Randomness): Bit[] {
  return Array.from({ length }, () => random.bit());
}

export interface PrgGameResult {
  readonly trials: number;
  readonly wins: number;
  readonly losses: number;
  /** Counts of "generator" answers in each world: [uniform world, generator world]. */
  readonly saidGenerator: readonly [number, number];
  readonly worlds: readonly [number, number];
}

/** The real-or-random PRG game: b = 1 gives generator output, b = 0 gives uniform bits. */
export async function runPrgGame(
  construction: PrgConstruction,
  adversary: PrgAdversaryId,
  trials: number,
  random: Randomness,
  pause: () => Promise<void> = async () => {},
): Promise<PrgGameResult> {
  let wins = 0;
  const saidGenerator: [number, number] = [0, 0];
  const worlds: [number, number] = [0, 0];
  for (let trial = 0; trial < trials; trial += 1) {
    const b = random.bit();
    const bits = b === 1 ? emittedPrefix(construction, PRG_OUTPUT_BITS, random) : uniformBits(PRG_OUTPUT_BITS, random);
    const guess = runAdversary(adversary, bits, random);
    worlds[b] += 1;
    saidGenerator[b] += guess;
    if (guess === b) wins += 1;
    if (trial % 4 === 3) await pause();
  }
  return { trials, wins, losses: trials - wins, saidGenerator, worlds };
}

export interface HybridLedgerResult {
  readonly trials: number;
  /** ones[j] = how often D answered "generator" on H_j (first j bits real, the rest uniform). */
  readonly ones: readonly number[];
  /** The hop j -> j + 1 with the largest gap, ties to the earliest. */
  readonly bestHop: number;
  /** Yao's next-bit predictor built from D at bestHop, measured on fresh generator output. */
  readonly predictorCorrect: number;
}

/**
 * Yao's hybrid argument, run. H_0 is uniform and H_m is the generator. One generator
 * sample per trial is shared by every hybrid, each with its own fresh uniform suffix;
 * each hybrid's samples still have exactly its own distribution. The predictor guesses
 * bit j + 1 from the first j bits: pick c, run D on (prefix, c, uniform), keep c if D
 * says "generator", otherwise flip it.
 */
export async function runHybridLedger(
  construction: PrgConstruction,
  adversary: PrgAdversaryId,
  trials: number,
  random: Randomness,
  pause: () => Promise<void> = async () => {},
): Promise<HybridLedgerResult> {
  const m = PRG_OUTPUT_BITS;
  const ones = Array.from({ length: m + 1 }, () => 0);
  for (let trial = 0; trial < trials; trial += 1) {
    const real = emittedPrefix(construction, m, random);
    for (let j = 0; j <= m; j += 1) {
      const sample = [...real.slice(0, j), ...uniformBits(m - j, random)];
      ones[j]! += runAdversary(adversary, sample, random);
    }
    if (trial % 4 === 3) await pause();
  }
  let bestHop = 0;
  for (let j = 1; j < m; j += 1) {
    if (Math.abs(ones[j + 1]! - ones[j]!) > Math.abs(ones[bestHop + 1]! - ones[bestHop]!)) bestHop = j;
  }
  let predictorCorrect = 0;
  for (let trial = 0; trial < trials; trial += 1) {
    const real = emittedPrefix(construction, bestHop + 1, random);
    const c = random.bit();
    const sample = [...real.slice(0, bestHop), c, ...uniformBits(m - bestHop - 1, random)];
    const prediction = runAdversary(adversary, sample, random) === 1 ? c : ((1 - c) as Bit);
    if (prediction === real[bestHop]) predictorCorrect += 1;
    if (trial % 4 === 3) await pause();
  }
  return { trials, ones, bestHop, predictorCorrect };
}

export interface ParitySample {
  readonly x: bigint;
  readonly y: bigint;
  readonly lsb: Bit;
  readonly euler: -1 | 1;
  readonly jacobi: -1 | 1;
  readonly predictedLsb: Bit;
  readonly half: Bit;
}

/** One draw for the negative-claim fixture: x uniform, y = g^x, parity read off y alone. */
export function paritySample(random: Randomness, p: bigint = BM_P, g: bigint = BM_G): ParitySample {
  const x = uniformState(random, p);
  const y = modPow(g, x, p);
  const euler = eulerCriterion(y, p);
  const symbol = jacobi(y, p);
  if (euler === 0 || symbol === 0) throw new Error('g^x is never divisible by p.');
  return { x, y, lsb: lsbPredicate(x), euler, jacobi: symbol, predictedLsb: lsbFromImage(y, p), half: halfPredicate(x, p) };
}

export function bytesRandomness(fill: (bytes: Uint8Array<ArrayBuffer>) => void): Randomness {
  return {
    bit: () => {
      const byte = new Uint8Array(1);
      fill(byte);
      return (byte[0]! & 1) as Bit;
    },
    below: (bound: bigint) => {
      if (bound <= 0n) throw new Error('Bound must be positive.');
      // 64 extra bits make the reduction's bias below 2^-64.
      const length = Math.ceil(bound.toString(2).length / 8) + 8;
      const bytes = new Uint8Array(length);
      fill(bytes);
      let value = 0n;
      for (const byte of bytes) value = (value << 8n) | BigInt(byte);
      return value % bound;
    },
  };
}

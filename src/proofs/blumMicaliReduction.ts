/**
 * Blum–Micali's reduction, run at toy scale (Exhibit 10, Act B): an oracle for the
 * principal-square-root predicate B turns into a discrete-log inverter.
 *
 * The steps are those of Blum and Micali, SIAM J. Comput. 13(4), 1984, Section 3:
 *   - Lemma 1: a perfect oracle recovers the index bit by bit, right to left, with a
 *     quadratic-residue test, a division by g, and a choice between two square roots.
 *   - Lemma 2: an oracle right on a fraction 1/2 + eps of Z_p* still picks the principal
 *     root of an element of the initial segment IS(p, g, t), by majority over the
 *     randomized elements e * g^(2 r_i).
 *   - Lemma 3 and Theorem 3: guess which t-th of the range index(y) lies in, shift y into
 *     the initial segment, run Lemma 1 with Lemma 2 in place of the oracle, and keep a
 *     candidate only if g^candidate = y.
 *
 * Toy parameters: p = 1,048,343 is the largest safe prime below 2^20 and g = 5 is its
 * smallest primitive root (tools/derive-blum-micali-vectors.py derives both). Products of
 * two residues stay below 2^41, so ordinary JavaScript numbers are exact here.
 *
 * The decoder functions below receive y, p, g and an oracle function. They never see the
 * index table the oracle and the brute-force checker use.
 */
export type Bit = 0 | 1;
export type PrincipalRootOracle = (element: number) => Bit;

export const TOY_P = 1_048_343;
export const TOY_G = 5;
export const TOY_HALF = (TOY_P - 1) / 2;

export function mulMod(a: number, b: number, p: number): number {
  return (a * b) % p;
}

export function powMod(base: number, exponent: number, p: number): number {
  let result = 1;
  let factor = base % p;
  let power = exponent;
  while (power > 0) {
    if (power % 2 === 1) result = mulMod(result, factor, p);
    factor = mulMod(factor, factor, p);
    power = Math.floor(power / 2);
  }
  return result;
}

export function isQuadraticResidue(a: number, p: number): boolean {
  return powMod(a, (p - 1) / 2, p) === 1;
}

/** Both square roots of a quadratic residue; p = 3 mod 4 for every safe prime p > 7. */
export function squareRoots(a: number, p: number): readonly [number, number] {
  const root = powMod(a, (p + 1) / 4, p);
  if (mulMod(root, root, p) !== a) throw new Error('Not a quadratic residue.');
  return [root, p - root];
}

/** The index table, indexOf[g^s] = s for s in [1, p - 1]. Oracle and checker only. */
export function indexTable(p: number = TOY_P, g: number = TOY_G): Uint32Array {
  const table = new Uint32Array(p);
  let value = 1;
  for (let s = 1; s < p; s += 1) {
    value = mulMod(value, g, p);
    if (table[value] !== 0) throw new Error('g is not a primitive root.');
    table[value] = s;
  }
  return table;
}

/** An independent check: walk the powers of g until y appears. Returns the index in [1, p - 1]. */
export function bruteForceIndex(y: number, p: number = TOY_P, g: number = TOY_G): number {
  let value = 1;
  for (let s = 1; s < p; s += 1) {
    value = mulMod(value, g, p);
    if (value === y) return s;
  }
  throw new Error('y is not a power of g.');
}

/** B(element) = 1 iff element's index in [1, p - 1] is at most (p - 1)/2. */
export function truePredicate(table: Uint32Array, p: number = TOY_P): PrincipalRootOracle {
  const half = (p - 1) / 2;
  return (element) => (table[element]! <= half ? 1 : 0);
}

export interface NoisyOracle {
  readonly oracle: PrincipalRootOracle;
  /** Elements of Z_p* on which the oracle agrees with B, counted over all of them. */
  readonly correct: number;
  readonly total: number;
  readonly calls: () => number;
}

/**
 * An oracle that is wrong on exactly `errors` elements, drawn uniformly without
 * replacement with the supplied randomness. Its success rate is audited by counting.
 */
export function noisyOracle(
  table: Uint32Array,
  errors: number,
  randomBelow: (bound: number) => number,
  p: number = TOY_P,
): NoisyOracle {
  const total = p - 1;
  if (!Number.isSafeInteger(errors) || errors < 0 || errors >= total / 2) throw new Error('Error count must leave an advantage.');
  const truth = truePredicate(table, p);
  const elements = Uint32Array.from({ length: total }, (_, index) => index + 1);
  const flipped = new Uint8Array(p);
  for (let index = 0; index < errors; index += 1) {
    const pick = index + randomBelow(total - index);
    [elements[index], elements[pick]] = [elements[pick]!, elements[index]!];
    flipped[elements[index]!] = 1;
  }
  let calls = 0;
  const oracle: PrincipalRootOracle = (element) => {
    calls += 1;
    return (truth(element) ^ flipped[element]!) as Bit;
  };
  let correct = 0;
  for (let element = 1; element < p; element += 1) if (flipped[element] === 0) correct += 1;
  return { oracle, correct, total, calls: () => calls };
}

export interface Lemma1Step {
  readonly element: number;
  readonly residue: boolean;
  readonly bit: Bit;
  /** The quadratic residue whose roots are compared (after dividing by g when the bit was 1). */
  readonly square: number;
  readonly roots: readonly [number, number] | null;
  readonly answers: readonly [Bit, Bit] | null;
  readonly chosen: number | null;
}

export interface Lemma1Result {
  readonly status: 'recovered' | 'step-limit';
  /** The recovered index in [0, p - 2]; index 0 stands for y = 1 = g^(p-1). */
  readonly index: number;
  readonly bits: string;
  readonly steps: readonly Lemma1Step[];
}

type RootChooser = (square: number, roots: readonly [number, number]) => { chosen: number; answers: readonly [Bit, Bit] | null };

function lemma1Core(y: number, choose: RootChooser, p: number, g: number): Lemma1Result {
  const limit = Math.ceil(Math.log2(p)) + 1;
  const inverseG = powMod(g, p - 2, p);
  const steps: Lemma1Step[] = [];
  let element = y;
  let bits = '';
  while (element !== 1) {
    if (steps.length >= limit) return { status: 'step-limit', index: -1, bits, steps };
    const residue = isQuadraticResidue(element, p);
    const bit: Bit = residue ? 0 : 1;
    bits = `${bit}${bits}`;
    const square = residue ? element : mulMod(element, inverseG, p);
    if (square === 1) {
      steps.push({ element, residue, bit, square, roots: null, answers: null, chosen: null });
      element = 1;
      break;
    }
    const roots = squareRoots(square, p);
    const { chosen, answers } = choose(square, roots);
    steps.push({ element, residue, bit, square, roots, answers, chosen });
    element = chosen;
  }
  return { status: 'recovered', index: bits === '' ? 0 : Number.parseInt(bits, 2), bits, steps };
}

/** Lemma 1: a perfect oracle, asked about both roots at every step. */
export function lemma1(y: number, oracle: PrincipalRootOracle, p: number = TOY_P, g: number = TOY_G): Lemma1Result {
  return lemma1Core(y, (_square, roots) => {
    const answers: readonly [Bit, Bit] = [oracle(roots[0]), oracle(roots[1])];
    return { chosen: answers[0] === 1 ? roots[0] : roots[1], answers };
  }, p, g);
}

/** The paper's trials(eps, delta) = 1/(4 eps^2 delta), rounded up. */
export function trialsBound(epsilon: number, delta: number): number {
  return Math.ceil(1 / (4 * epsilon * epsilon * delta));
}

/**
 * Lemma 2: choose the principal root of `square` (assumed to lie in IS(p, g, t)) by
 * majority. Each vote randomizes to e_i = square * g^(2 r_i), lets the oracle pick a
 * root of e_i, and asks whether roots[0] * g^(r_i) is that pick.
 */
export function lemma2Select(
  square: number,
  roots: readonly [number, number],
  oracle: PrincipalRootOracle,
  votes: number,
  randomBelow: (bound: number) => number,
  p: number = TOY_P,
  g: number = TOY_G,
): { readonly chosen: number; readonly forFirst: number } {
  const half = (p - 1) / 2;
  let forFirst = 0;
  for (let vote = 0; vote < votes; vote += 1) {
    const r = 1 + randomBelow(half);
    const shift = powMod(g, r, p);
    const randomized = mulMod(square, mulMod(shift, shift, p), p);
    const [x, y] = squareRoots(randomized, p);
    const mx = oracle(x);
    const my = oracle(y);
    const pick = mx === my ? (randomBelow(2) === 0 ? x : y) : mx === 1 ? x : y;
    if (mulMod(roots[0], shift, p) === pick) forFirst += 1;
  }
  return { chosen: forFirst > votes - forFirst ? roots[0] : roots[1], forFirst };
}

export interface Theorem3Result {
  readonly status: 'recovered' | 'missed';
  readonly index: number;
  readonly segments: number;
  readonly votes: number;
  /** Segment guesses tried, including the one that verified. */
  readonly guesses: number;
  readonly verifiedGuess: number | null;
  readonly candidatesChecked: number;
  readonly bits: string;
}

/**
 * Theorem 3: guess the t-th of [0, p - 1) that holds index(y), shift y into IS(p, g, t),
 * run Lemma 1 with Lemma 2 choosing each root, and keep the candidate only if
 * g^candidate = y. One pass over the t guesses; an honest miss is reported, not hidden.
 */
export function theorem3(
  y: number,
  oracle: PrincipalRootOracle,
  epsilon: number,
  randomBelow: (bound: number) => number,
  p: number = TOY_P,
  g: number = TOY_G,
): Theorem3Result {
  const segments = Math.ceil(2 / epsilon);
  const delta = 1 / (2 * Math.ceil(Math.log2(p)));
  const votes = trialsBound(epsilon / 2, delta);
  const inverseG = powMod(g, p - 2, p);
  let candidatesChecked = 0;
  for (let guess = 0; guess < segments; guess += 1) {
    const offset = Math.floor((guess * (p - 1)) / segments);
    const w = mulMod(y, powMod(inverseG, offset, p), p);
    const inner = lemma1Core(w, (square, roots) => ({
      chosen: lemma2Select(square, roots, oracle, votes, randomBelow, p, g).chosen,
      answers: null,
    }), p, g);
    if (inner.status !== 'recovered') continue;
    const candidate = (inner.index + offset) % (p - 1);
    candidatesChecked += 1;
    if (powMod(g, candidate, p) === y) {
      return { status: 'recovered', index: candidate, segments, votes, guesses: guess + 1, verifiedGuess: guess, candidatesChecked, bits: inner.bits };
    }
  }
  return { status: 'missed', index: -1, segments, votes, guesses: segments, verifiedGuess: null, candidatesChecked, bits: '' };
}

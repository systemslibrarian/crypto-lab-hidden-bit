/**
 * Reference attacks for the lecture-note exercises (H1–H15).
 *
 * Since December 2026 the worked solutions ship in the page on purpose
 * (src/game/lecture/solutions.ts; Prof. Hoang: "revealing solutions is
 * fine"), so this file reads them from there rather than keeping a private
 * copy. What stays here, and only here, is each exercise's STATED value,
 * copied from its card, never computed from the attack: `stated` is the
 * normalized advantage for distinguishing games and the success probability
 * for collision games.
 */
import { LECTURE_SOLUTIONS } from '../../src/game/lecture/solutions';

export interface RefCase {
  readonly id: string;
  readonly ref: string;
  readonly kind: 'distinguishing' | 'collision';
  /** The stated theoretical value, as a number and as written on the card. */
  readonly bound: 'exact' | 'lower';
  readonly stated: number;
  readonly statedText: string;
  readonly attack: string;
  readonly pythonAttack: string;
  /** A guessing program that should measure near zero. */
  readonly nullAttack: string;
  readonly pythonNullAttack: string;
}

const coin = `async function attack(oracle) {
  return crypto.getRandomValues(new Uint8Array(1))[0] & 1; // guess
}`;
const pythonCoin = `import secrets

def adversary(oracle) -> int:
    return secrets.randbelow(2)  # guess
`;
const randomPair = (length: number): string => `async function attack(oracle) {
  const x1 = crypto.getRandomValues(new Uint8Array(${length}));
  const x2 = crypto.getRandomValues(new Uint8Array(${length}));
  x2[0] = x1[0] ^ 1; // always different
  return { x1, x2 };
}`;
const pythonRandomPair = (length: number): string => `import secrets

def attack(oracle) -> dict:
    x1 = secrets.token_bytes(${length})
    x2 = bytes([x1[0] ^ 1]) + secrets.token_bytes(${length - 1})  # always different
    return {"x1": x1, "x2": x2}
`;

const rows: readonly [string, string, RefCase['kind'], number, string, number?][] = [
  ['prf-xor-key', 'H1', 'distinguishing', 1 - 2 ** -128, '1 − 2^-128'],
  ['prf-public-perm', 'H2', 'distinguishing', 1 - 2 ** -128, '1 − 2^-128'],
  ['prf-complement-pair', 'H3', 'distinguishing', 1 - 2 ** -256, '1 − 2^-2n'],
  ['prf-feistel-2', 'H4', 'distinguishing', 1 - 2 ** -64, '1 − 2^-64'],
  ['prf-mac-not-prf', 'H5', 'distinguishing', 1 - 2 ** -8, '1 − 2^-8'],
  // The exact birthday probability 1 − ∏_{i<2000}(1 − i/10^6) ≈ 0.86471; the card prints ≈ 0.865.
  ['prf-ff1-small-domain', 'H6', 'distinguishing', 0.864710, '≈ 0.865'],
  ['lr-ecb', 'H7', 'distinguishing', 1, '1'],
  ['ror-xor-chain', 'H8', 'distinguishing', 1 - 2 ** -128, '1 − 2^-128'],
  ['ror-cbc-chained-iv', 'H9', 'distinguishing', 1 - 2 ** -128, '1 − 2^-128'],
  ['cr-md-public-perm', 'H10', 'collision', 1, '1', 32],
  ['cr-md-fixed-point', 'H11', 'collision', 1, '1', 16],
  ['cr-cipher-as-hash', 'H12', 'collision', 1, '1', 32],
  ['cr-dm-des', 'H13', 'collision', 1, '1', 16],
  ['ror-dcm-v1', 'H14', 'distinguishing', 1 - 2 ** -128, '1 − 2^-128'],
  // The note's sufficient condition gives 1/8; alignment is exactly 1/4; attack advantage is a lower bound (see the card).
  ['ror-dcm-v2', 'H15', 'distinguishing', 0.25, 'at least 1/4 − 2^-128'],
];

export const REF_CASES: readonly RefCase[] = rows.map(([id, ref, kind, stated, statedText, pairLength]) => ({
  id, ref, kind, stated, statedText, bound: ref === 'H15' ? 'lower' : 'exact',
  attack: LECTURE_SOLUTIONS[id]!.js,
  pythonAttack: LECTURE_SOLUTIONS[id]!.python,
  nullAttack: kind === 'collision' ? randomPair(pairLength!) : coin,
  pythonNullAttack: kind === 'collision' ? pythonRandomPair(pairLength!) : pythonCoin,
}));

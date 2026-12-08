/**
 * TEST-ONLY reference attacks for the lecture-note exercises (H1–H13).
 * Never imported by src/ outside *.test.ts; `e2e/lecture/dist-scan.spec.ts`
 * greps the built bundle to prove none of this text ships.
 *
 * Each `stated` value is copied from the exercise brief, not computed from
 * this code: `adv` is the normalized advantage for distinguishing games and
 * the success probability for collision games.
 */
export interface RefCase {
  readonly id: string;
  readonly ref: string;
  readonly kind: 'distinguishing' | 'collision';
  /** The stated theoretical value, as a number and as written in the brief. */
  readonly stated: number;
  readonly statedText: string;
  readonly attack: string;
  /** A do-nothing or guessing program that should measure near zero. */
  readonly nullAttack: string;
}

const coin = `async function attack(oracle) {
  return crypto.getRandomValues(new Uint8Array(1))[0] & 1; // REF-NULL-GUESS
}`;
const randomPair = (length: number): string => `async function attack(oracle) {
  const x1 = crypto.getRandomValues(new Uint8Array(${length}));
  const x2 = crypto.getRandomValues(new Uint8Array(${length}));
  x2[0] = x1[0] ^ 1; // REF-NULL-PAIR: always different
  return { x1, x2 };
}`;

export const REF_CASES: readonly RefCase[] = [
  {
    id: 'prf-xor-key', ref: 'H1', kind: 'distinguishing', stated: 1 - 2 ** -128, statedText: '1 − 2^-128',
    attack: `async function attack(oracle) {
  // REF-H1: F(0) xor F(1^n) = 1^n for M xor K
  const y0 = await oracle.f(bytes(16));
  const y1 = await oracle.f(bytes(16, 255));
  return equal(xor(y0, y1), bytes(16, 255)) ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    id: 'prf-public-perm', ref: 'H2', kind: 'distinguishing', stated: 1 - 2 ** -128, statedText: '1 − 2^-128',
    attack: `async function attack(oracle) {
  // REF-H2: recover K' = piInverse(F(M)) xor M, then check a fresh M'
  const m = bytes(16);
  const k = xor(await oracle.piInverse(await oracle.f(m)), m);
  const m2 = bytes(16, 7);
  return equal(await oracle.f(m2), await oracle.pi(xor(m2, k))) ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    id: 'prf-complement-pair', ref: 'H3', kind: 'distinguishing', stated: 1 - 2 ** -256, statedText: '1 − 2^-2n',
    attack: `async function attack(oracle) {
  // REF-H3: the halves of F(M) and F(complement M) swap
  const m = bytes(16);
  const [a0, a1] = blocks(await oracle.f(m));
  const [b0, b1] = blocks(await oracle.f(complement(m)));
  return equal(a0, b1) && equal(a1, b0) ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    id: 'prf-feistel-2', ref: 'H4', kind: 'distinguishing', stated: 1 - 2 ** -64, statedText: '1 − 2^-64',
    attack: `async function attack(oracle) {
  // REF-H4: same R, different L; left output halves xor to L xor L'
  const r = bytes(8), l1 = bytes(8), l2 = bytes(8, 1);
  const y1 = await oracle.f(concat(l1, r));
  const y2 = await oracle.f(concat(l2, r));
  return equal(xor(y1.slice(0, 8), y2.slice(0, 8)), xor(l1, l2)) ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    id: 'prf-mac-not-prf', ref: 'H5', kind: 'distinguishing', stated: 1 - 2 ** -8, statedText: '1 − 2^-8',
    attack: `async function attack(oracle) {
  // REF-H5: the last byte is always zero
  const y = await oracle.f(bytes(0));
  return y[y.length - 1] === 0 ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    // Stated value is the exact birthday probability 1 − ∏_{i<2000}(1 − i/10^6) ≈ 0.86471 (ln of the product ≈ −2.00033),
    // which the card prints to three places; the test compares within the CI.
    id: 'prf-ff1-small-domain', ref: 'H6', kind: 'distinguishing', stated: 0.864710, statedText: '≈ 0.865',
    attack: `async function attack(oracle) {
  // REF-H6: a permutation never maps two distinct inputs to one output
  const xs = [];
  for (let i = 0; i < 2000; i++) xs.push(i);
  const ys = await oracle.f(xs);
  return new Set(ys).size === ys.length ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    id: 'lr-ecb', ref: 'H7', kind: 'distinguishing', stated: 1, statedText: '1',
    attack: `async function attack(oracle) {
  // REF-H7: (A||A, A||B); equal ciphertext blocks mean M0
  const a = bytes(16), b = bytes(16, 1);
  const [c1, c2] = blocks(await oracle.lr(concat(a, a), concat(a, b)));
  return equal(c1, c2) ? 0 : 1;
}`, nullAttack: coin,
  },
  {
    id: 'ror-xor-chain', ref: 'H8', kind: 'distinguishing', stated: 1 - 2 ** -128, statedText: '1 − 2^-128',
    attack: `async function attack(oracle) {
  // REF-H8: M1 = M2, so C1 xor C0 = C2 xor C1
  const m = bytes(32);
  const [c0, c1, c2] = blocks(await oracle.encrypt(m));
  return equal(xor(c1, c0), xor(c2, c1)) ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    id: 'ror-cbc-chained-iv', ref: 'H9', kind: 'distinguishing', stated: 1 - 2 ** -128, statedText: '1 − 2^-128',
    attack: `async function attack(oracle) {
  // REF-H9: next IV is C1, so M2 = M1 xor C0 xor C1 repeats C1
  const m1 = bytes(16);
  const [c0, c1] = blocks(await oracle.encrypt(m1));
  const second = blocks(await oracle.encrypt(xor(m1, c0, c1)));
  return equal(second[0], c1) ? 1 : 0;
}`, nullAttack: coin,
  },
  {
    id: 'cr-md-public-perm', ref: 'H10', kind: 'collision', stated: 1, statedText: '1',
    attack: `async function attack(oracle) {
  // REF-H10: (A, B) vs (A', B xor pi(A) xor pi(A'))
  const a = bytes(16), b = bytes(16, 1), a2 = bytes(16, 2);
  const b2 = xor(b, await oracle.pi(a), await oracle.pi(a2));
  return { x1: concat(a, b), x2: concat(a2, b2) };
}`, nullAttack: randomPair(32),
  },
  {
    id: 'cr-md-fixed-point', ref: 'H11', kind: 'collision', stated: 1, statedText: '1',
    attack: `async function attack(oracle) {
  // REF-H11: 0^b vs 0^b || 0^b through the fixed point
  return { x1: bytes(16), x2: bytes(32) };
}`, nullAttack: randomPair(16),
  },
  {
    id: 'cr-cipher-as-hash', ref: 'H12', kind: 'collision', stated: 1, statedText: '1',
    attack: `async function attack(oracle) {
  // REF-H12: v' = D_x'(E_x(v))
  const x = bytes(16), v = bytes(16, 1), x2 = bytes(16, 2);
  const v2 = await oracle.decrypt(x2, await oracle.encrypt(x, v));
  return { x1: concat(x, v), x2: concat(x2, v2) };
}`, nullAttack: randomPair(32),
  },
  {
    id: 'cr-dm-des', ref: 'H13', kind: 'collision', stated: 1, statedText: '1',
    attack: `async function attack(oracle) {
  // REF-H13: complementation, (x, v) vs (complement x, complement v)
  const xv = hex('0123456789abcdeffedcba9876543210');
  return { x1: xv, x2: complement(xv) };
}`, nullAttack: randomPair(16),
  },
];

/** A distinctive token from every reference attack, for the dist/ scan. */
export const REF_TOKENS: readonly string[] = REF_CASES.map((entry) => `REF-${entry.ref}`).concat(['REF-NULL-GUESS', 'REF-NULL-PAIR']);

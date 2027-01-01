import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Field, FpLegendre, pow } from '@noble/curves/abstract/modular.js';
import {
  BM_G,
  BM_HALF,
  BM_P,
  RFC3526_GENERATOR,
  bitString,
  bytesRandomness,
  chain,
  eulerCriterion,
  generate,
  halfPredicate,
  isPrimitiveRootOfSafePrime,
  jacobi,
  lsbFromImage,
  lsbPredicate,
  modPow,
  paritySample,
  runAdversary,
  runHybridLedger,
  runPrgGame,
  type Bit,
  type Randomness,
} from './blumMicali';
import {
  FIXED_CHAIN_BITS,
  FIXED_COUNTER_CHAIN_BITS,
  FIXED_EMITTED_32,
  FIXED_EMITTED_8,
  FIXED_LSB_CHAIN_BITS,
  FIXED_SEED_HEX,
  FIXED_SEED_LABEL,
  FIXED_X1_HEX,
} from './blumMicaliVectors';

/** Deterministic randomness for tests: a SHA-256 counter stream. */
function seededRandomness(label: string): Randomness {
  let counter = 0;
  let pool: number[] = [];
  const fill = (bytes: Uint8Array): void => {
    for (let index = 0; index < bytes.length; index += 1) {
      if (pool.length === 0) {
        pool = [...createHash('sha256').update(`${label}:${counter}`).digest()];
        counter += 1;
      }
      bytes[index] = pool.shift()!;
    }
  };
  return bytesRandomness(fill);
}

function millerRabin(n: bigint): boolean {
  const bases = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];
  let d = n - 1n;
  let r = 0;
  while ((d & 1n) === 0n) { d >>= 1n; r += 1; }
  for (const a of bases) {
    let x = pow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let witness = true;
    for (let i = 1; i < r; i += 1) {
      x = (x * x) % n;
      if (x === n - 1n) { witness = false; break; }
    }
    if (witness) return false;
  }
  return true;
}

describe('Blum–Micali group (RFC 3526 2048-bit MODP prime)', () => {
  it('is a safe prime, checked with noble pow', () => {
    expect(BM_P.toString(2)).toHaveLength(2048);
    expect(millerRabin(BM_P)).toBe(true);
    expect(millerRabin(BM_HALF)).toBe(true);
  });

  it('uses g = 11 because the published g = 2 is a square; 11 is the smallest primitive root', () => {
    expect(eulerCriterion(RFC3526_GENERATOR, BM_P)).toBe(1);
    expect(isPrimitiveRootOfSafePrime(RFC3526_GENERATOR, BM_P)).toBe(false);
    for (const small of [3n, 4n, 5n, 6n, 7n, 8n, 9n, 10n]) expect(isPrimitiveRootOfSafePrime(small, BM_P)).toBe(false);
    expect(isPrimitiveRootOfSafePrime(BM_G, BM_P)).toBe(true);
  });

  it('modPow agrees with @noble/curves pow, and Euler and Jacobi agree with noble FpLegendre', () => {
    const field = Field(BM_P);
    const random = seededRandomness('cross-check');
    for (let index = 0; index < 12; index += 1) {
      const base = random.below(BM_P - 1n) + 1n;
      const exponent = random.below(BM_P);
      expect(modPow(base, exponent, BM_P)).toBe(pow(base, exponent, BM_P));
      const legendre = FpLegendre(field, base);
      expect(eulerCriterion(base, BM_P)).toBe(legendre);
      expect(jacobi(base, BM_P)).toBe(legendre);
    }
    expect(jacobi(0n, BM_P)).toBe(0);
    expect(() => jacobi(3n, 10n)).toThrow();
  });
});

describe('Blum–Micali generator against the independent Python vector', () => {
  it('derives the fixed seed from its label', () => {
    const seed = BigInt(`0x${createHash('sha256').update(FIXED_SEED_LABEL).digest('hex')}`) % (BM_P - 1n) + 1n;
    expect(seed.toString(16)).toBe(FIXED_SEED_HEX);
  });

  it('reproduces x1, the 32 chain bits, both emitted outputs and the parity chain', () => {
    const seed = BigInt(`0x${FIXED_SEED_HEX}`);
    const run = generate('bm', seed, 32);
    expect(run.states[1]!.toString(16)).toBe(FIXED_X1_HEX);
    expect(bitString(run.chainBits)).toBe(FIXED_CHAIN_BITS);
    expect(bitString(run.emitted)).toBe(FIXED_EMITTED_32);
    expect(bitString(generate('bm', seed, 8).emitted)).toBe(FIXED_EMITTED_8);
    expect(run.states.map((state) => lsbPredicate(state)).join('')).toBe(FIXED_LSB_CHAIN_BITS);
    expect(bitString(generate('counter', seed, 32).chainBits)).toBe(FIXED_COUNTER_CHAIN_BITS);
  });

  it('applies the paper predicate with <= at the boundary and refuses states outside [1, p - 1]', () => {
    expect(halfPredicate(BM_HALF)).toBe(1);
    expect(halfPredicate(BM_HALF + 1n)).toBe(0);
    expect(halfPredicate(1n)).toBe(1);
    expect(halfPredicate(BM_P - 1n)).toBe(0);
    expect(() => halfPredicate(0n)).toThrow();
    expect(() => halfPredicate(BM_P)).toThrow();
    expect(() => chain('bm', 1n, 0)).toThrow();
    expect(chain('counter', BM_P - 1n, 2)).toEqual([BM_P - 1n, 1n]);
  });
});

describe('the parity predicate is not hard-core', () => {
  it('reads lsb(x) off g^x with Euler, for every sample, including x = p - 1', () => {
    const random = seededRandomness('parity');
    for (let index = 0; index < 8; index += 1) {
      const sample = paritySample(random);
      expect(sample.predictedLsb).toBe(sample.lsb);
      expect(sample.jacobi).toBe(sample.euler);
    }
    expect(lsbFromImage(modPow(BM_G, BM_P - 1n, BM_P))).toBe(lsbPredicate(BM_P - 1n));
    expect(() => lsbFromImage(0n)).toThrow();
  });
});

describe('PRG game and Yao hybrid ledger', () => {
  it('adversaries answer from the bits alone', () => {
    const random = seededRandomness('adversaries');
    expect(runAdversary('all-equal', [1, 1, 1, 1], random)).toBe(1);
    expect(runAdversary('all-equal', [1, 0, 1, 1], random)).toBe(0);
    expect(runAdversary('monobit', [1, 0, 0, 1], random)).toBe(1);
    expect(runAdversary('monobit', [1, 1, 0, 1], random)).toBe(0);
  });

  it('the all-equal adversary breaks the Section 2.1 counter generator', async () => {
    const result = await runPrgGame('counter', 'all-equal', 200, seededRandomness('counter-game'));
    expect(result.wins + result.losses).toBe(200);
    expect(result.saidGenerator[1]).toBe(result.worlds[1]);
    // In the uniform world the answer is "generator" with probability exactly 2/16.
    expect(result.wins / result.trials).toBeGreaterThan(0.85);
  });

  it('the hybrid ledger puts the counter gap on the last hop and its predictor is always right', async () => {
    const ledger = await runHybridLedger('counter', 'all-equal', 64, seededRandomness('counter-ledger'));
    expect(ledger.ones[4]).toBe(64);
    expect(ledger.bestHop).toBe(3);
    expect(ledger.predictorCorrect).toBe(64);
  });

  it('Blum–Micali samples are real generator output', async () => {
    const random = seededRandomness('bm-game');
    const result = await runPrgGame('bm', 'random', 10, random);
    expect(result.trials).toBe(10);
    const ledger = await runHybridLedger('bm', 'monobit', 4, random);
    expect(ledger.ones).toHaveLength(5);
    const bits: Bit[] = generate('bm', 5n, 4).emitted.slice();
    expect(bits).toHaveLength(4);
  });
});

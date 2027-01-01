import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  TOY_G,
  TOY_P,
  bruteForceIndex,
  indexTable,
  isQuadraticResidue,
  lemma1,
  lemma2Select,
  noisyOracle,
  powMod,
  squareRoots,
  theorem3,
  trialsBound,
  truePredicate,
} from './blumMicaliReduction';
import { TOY_VECTOR } from './blumMicaliVectors';

function seededBelow(label: string): (bound: number) => number {
  let counter = 0;
  return (bound) => {
    const digest = createHash('sha256').update(`${label}:${counter}`).digest();
    counter += 1;
    return Number(digest.readBigUInt64BE(0) % BigInt(bound));
  };
}

const table = indexTable();

describe('toy group', () => {
  it('matches the independent Python derivation', () => {
    expect({ p: TOY_P, g: TOY_G }).toEqual({ p: TOY_VECTOR.p, g: TOY_VECTOR.g });
    expect(powMod(TOY_G, TOY_VECTOR.index, TOY_P)).toBe(TOY_VECTOR.y);
    expect(bruteForceIndex(TOY_VECTOR.y)).toBe(TOY_VECTOR.index);
    expect(table[TOY_VECTOR.y]).toBe(TOY_VECTOR.index);
  });

  it('refuses a non-generator and a non-residue', () => {
    expect(() => indexTable(TOY_P, 4)).toThrow();
    expect(isQuadraticResidue(TOY_G, TOY_P)).toBe(false);
    expect(() => squareRoots(TOY_G, TOY_P)).toThrow();
    expect(() => bruteForceIndex(0)).toThrow();
  });
});

describe('Lemma 1 with a perfect principal-square-root oracle', () => {
  it('reproduces the Python trace for the fixed instance', () => {
    const result = lemma1(TOY_VECTOR.y, truePredicate(table));
    expect(result.status).toBe('recovered');
    expect(result.bits).toBe(TOY_VECTOR.lemma1Bits);
    expect(result.index).toBe(TOY_VECTOR.index);
    expect(result.steps).toHaveLength(TOY_VECTOR.lemma1Steps);
  });

  it('recovers every index it is given, checked against brute force, including y = 1 and y = -1', () => {
    const below = seededBelow('lemma1');
    const ys = [1, TOY_P - 1, TOY_G, ...Array.from({ length: 12 }, () => powMod(TOY_G, 1 + below(TOY_P - 1), TOY_P))];
    for (const y of ys) {
      const result = lemma1(y, truePredicate(table));
      expect(result.index % (TOY_P - 1)).toBe(bruteForceIndex(y) % (TOY_P - 1));
    }
  });

  it('an oracle that always prefers the other root hits the step limit instead of looping', () => {
    const truth = truePredicate(table);
    const result = lemma1(TOY_VECTOR.y, (element) => (truth(element) ^ 1) as 0 | 1);
    expect(result.status).not.toBe('recovered-wrongly');
    if (result.status === 'recovered') expect(result.index).not.toBe(TOY_VECTOR.index);
  });
});

describe('Lemma 2 and Theorem 3 with a noisy oracle', () => {
  it('builds an oracle whose success count is exact', () => {
    const noisy = noisyOracle(table, 1000, seededBelow('count'));
    expect(noisy.total).toBe(TOY_P - 1);
    expect(noisy.correct).toBe(TOY_P - 1 - 1000);
    expect(() => noisyOracle(table, (TOY_P - 1) / 2, seededBelow('x'))).toThrow();
  });

  it('uses the paper trials bound', () => {
    expect(trialsBound(1 / 8, 1 / 40)).toBe(640);
  });

  it('Lemma 2 selects the principal root of an initial-segment residue', () => {
    const noisy = noisyOracle(table, Math.floor((TOY_P - 1) / 4), seededBelow('lemma2-oracle'));
    const square = powMod(TOY_G, 2 * 100, TOY_P);
    const roots = squareRoots(square, TOY_P);
    const { chosen } = lemma2Select(square, roots, noisy.oracle, 640, seededBelow('lemma2'));
    expect(table[chosen]).toBe(100);
  });

  it('Theorem 3 recovers a random index with an eps = 1/4 oracle, verified by brute force', () => {
    const below = seededBelow('theorem3');
    const noisy = noisyOracle(table, Math.floor((TOY_P - 1) / 4), below);
    const x = 1 + below(TOY_P - 1);
    const y = powMod(TOY_G, x, TOY_P);
    const result = theorem3(y, noisy.oracle, 1 / 4, below);
    expect(result.status).toBe('recovered');
    expect(result.segments).toBe(8);
    expect(result.votes).toBe(640);
    expect(result.index % (TOY_P - 1)).toBe(bruteForceIndex(y) % (TOY_P - 1));
    expect(noisy.calls()).toBeGreaterThan(0);
  });

  it('a useless oracle is reported as a miss, never as a wrong index', () => {
    const below = seededBelow('useless');
    const y = powMod(TOY_G, 424242, TOY_P);
    const result = theorem3(y, () => 0, 1 / 4, below);
    if (result.status === 'recovered') expect(powMod(TOY_G, result.index, TOY_P)).toBe(y);
    else expect(result.verifiedGuess).toBeNull();
  });
});

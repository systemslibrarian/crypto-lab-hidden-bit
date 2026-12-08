import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REF_CASES } from '../../../e2e/lecture/ref-attacks';
import type { StudentGame } from '../../experiments/types';
import { createStudentHelpers, STUDENT_HELPER_NAMES } from '../../student/helpers';
import { LECTURE_CREDIT } from './credit';
import { decryptBlock, encryptBlock } from './des/des';
import { ALL_VECTORS } from './des/vectors';
import { feistel, LECTURE_DEFINITIONS, lectureExercises, plantedCompress, type LectureVariant } from './exercises';
import { aesEncrypt, complementBytes, concatBytes, hexOf, randomBytes, xorBytes } from './primitives';

const fromHex = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

/**
 * Node-side mirror of the worker: the same helper set in scope, the same
 * one-argument / many-argument oracle convention, the same missing-return rule.
 * The browser suite (e2e/lecture/) runs the same sources through the real
 * iframe/worker harness.
 */
async function play(source: string, game: StudentGame<unknown>): Promise<{ won: boolean; bit?: 0 | 1; guess?: 0 | 1 }> {
  const helpers = createStudentHelpers();
  const attack = new Function('__helpers', `"use strict"; const {${STUDENT_HELPER_NAMES.join(', ')}} = __helpers; {\n${source}\n; return attack; }`)(helpers) as (oracle: unknown) => Promise<unknown>;
  const oracle = Object.fromEntries(Object.entries(game.oracles).map(([name, run]) => [name, (...args: unknown[]) => run(args.length > 1 ? args : args[0])]));
  try {
    const raw = await attack(oracle);
    if (raw === undefined) throw new Error('attack(oracle) finished without returning anything.');
    const outcome = await game.finish(game.parseResult(raw));
    return { won: outcome.won, ...outcome.distinguishing };
  } finally { game.dispose?.(); }
}

function definition(id: string) {
  const found = LECTURE_DEFINITIONS.find((entry) => entry.id === id);
  if (!found) throw new Error(id);
  return found;
}

async function measure(id: string, source: string, variant: LectureVariant, trials: number) {
  let wins = 0;
  for (let trial = 0; trial < trials; trial += 1) {
    const result = await play(source, definition(id).create(variant) as StudentGame<unknown>);
    wins += Number(result.won);
  }
  const p = wins / trials;
  return { p, advantage: 2 * p - 1 };
}

describe('vendored DES (Feistel Forge, CAVP known answers)', () => {
  it(`encrypts and decrypts all ${ALL_VECTORS.filter((v) => v.mode === 'ecb').length} ECB vectors`, () => {
    const ecb = ALL_VECTORS.filter((vector) => vector.mode === 'ecb');
    expect(ecb.length).toBeGreaterThanOrEqual(200);
    for (const vector of ecb) {
      expect(hexOf(encryptBlock(fromHex(vector.key), fromHex(vector.plaintext)))).toBe(vector.ciphertext.toLowerCase());
      expect(hexOf(decryptBlock(fromHex(vector.key), fromHex(vector.ciphertext)))).toBe(vector.plaintext.toLowerCase());
    }
  });

  it('has the complementation property DES_x̄(v̄) = complement(DES_x(v)) on 500 random pairs', () => {
    for (let trial = 0; trial < 500; trial += 1) {
      const x = randomBytes(8);
      const v = randomBytes(8);
      expect(encryptBlock(complementBytes(x), complementBytes(v))).toEqual(complementBytes(encryptBlock(x, v)));
    }
  });
});

describe('lecture constructions match their stated definitions', () => {
  it('Feistel follows (L, R) → (R, L ⊕ Fi(R)) with Fi = first 8 bytes of AES_Ki(x ‖ 0^64)', () => {
    const k1 = randomBytes(16), k2 = randomBytes(16), block = randomBytes(16);
    const f = (k: Uint8Array, x: Uint8Array) => aesEncrypt(k, concatBytes(x, new Uint8Array(8))).slice(0, 8);
    const l = block.slice(0, 8), r = block.slice(8);
    const left = xorBytes(l, f(k1, r));
    expect(feistel([k1, k2], block)).toEqual(concatBytes(left, xorBytes(r, f(k2, left))));
  });

  it('the teaching compression function has the planted fixed point h(0^b ‖ 0^n) = 0^n and nowhere obvious else', () => {
    expect(plantedCompress(new Uint8Array(16), new Uint8Array(16))).toEqual(new Uint8Array(16));
    expect(plantedCompress(new Uint8Array(16).fill(1), new Uint8Array(16))).not.toEqual(new Uint8Array(16));
  });

  it('every card states construction, game, budget and target, with a diagram and the credit line', () => {
    for (const exercise of lectureExercises()) {
      expect(exercise.card?.construction, exercise.id).toBeTruthy();
      expect(exercise.card?.game, exercise.id).toBeTruthy();
      expect(exercise.card?.budget, exercise.id).toBeTruthy();
      expect(exercise.card?.predict, exercise.id).toMatch(/Target/);
      expect(exercise.card?.diagram, exercise.id).toMatch(/^<svg [^>]*role="img" aria-label="[^"]{20,}"/);
      expect(exercise.card?.credit).toBe(LECTURE_CREDIT);
      expect(exercise.worked, exercise.id).toBeUndefined();
    }
  });

  it('starters contain no attack logic: they make no oracle call and return a constant or placeholders', () => {
    for (const exercise of lectureExercises()) {
      const code = exercise.starter.replace(/\/\/[^\n]*/g, '');
      expect(code, exercise.id).not.toMatch(/oracle\./);
      expect(code, exercise.id).toMatch(/return (0|\{ x1, x2 \});/);
    }
  });
});

describe.each(REF_CASES)('$ref $id: reference, null and sound-construction mutation', (entry) => {
  const trials = 400;
  it(`the reference attack reaches the stated ${entry.kind === 'collision' ? 'success' : 'advantage'} ${entry.statedText}`, async () => {
    const { p, advantage } = await measure(entry.id, entry.attack, 'weak', trials);
    const measured = entry.kind === 'collision' ? p : advantage;
    // Stated values are ≥ 1 − 2^-8; at 400 trials anything below 0.95 is a real miss.
    expect(measured).toBeGreaterThan(0.95);
    expect(measured).toBeLessThanOrEqual(1);
  }, 60_000);

  it('a guessing / do-nothing program measures near zero', async () => {
    const { p, advantage } = await measure(entry.id, entry.nullAttack, 'weak', trials);
    if (entry.kind === 'collision') expect(p).toBe(0);
    else expect(Math.abs(advantage)).toBeLessThan(0.25);
  }, 60_000);

  it('the same reference attack measures about zero against the sound construction', async () => {
    const { p, advantage } = await measure(entry.id, entry.attack, 'sound', trials);
    if (entry.kind === 'collision') expect(p).toBe(0);
    else expect(Math.abs(advantage)).toBeLessThan(0.25);
  }, 60_000);
});

describe('fail-closed rules', () => {
  const game = (id: string) => definition(id).create('weak') as StudentGame<unknown>;

  it('an over-budget query ends the game as an error, never a win', async () => {
    await expect(play(`async function attack(oracle) {
      for (let i = 0; i < 3; i++) await oracle.f(bytes(16));
      return 1;
    }`, game('prf-xor-key'))).rejects.toThrow(/Over budget: this game allows 2 oracle calls/);
  });

  it('a failed call cannot be caught and the game continued', async () => {
    const g = game('prf-mac-not-prf');
    await expect(play(`async function attack(oracle) {
      await oracle.f(bytes(0));
      try { await oracle.f(bytes(0)); } catch (e) {}
      return 1;
    }`, g)).rejects.toThrow(/game has ended/);
  });

  it('an unequal-length left-or-right pair is rejected', async () => {
    await expect(play('async function attack(oracle) { await oracle.lr(bytes(16), bytes(32)); return 1; }', game('lr-ecb'))).rejects.toThrow(/Rejected: M0 has 16 bytes and M1 has 32/);
  });

  it('X1 = X2 is rejected as a collision', async () => {
    const result = await play('async function attack(oracle) { return { x1: bytes(16), x2: bytes(16) }; }', game('cr-md-fixed-point'));
    expect(result.won).toBe(false);
  });

  it('student code that throws, returns garbage or returns nothing is not a win', async () => {
    await expect(play('async function attack(oracle) { throw new Error("boom"); }', game('prf-xor-key'))).rejects.toThrow('boom');
    await expect(play('async function attack(oracle) { return "real"; }', game('prf-xor-key'))).rejects.toThrow(/must return the number 0 or 1/);
    await expect(play('async function attack(oracle) { return true; }', game('prf-xor-key'))).rejects.toThrow(/returned true or false/);
    await expect(play('async function attack(oracle) { return { x1: bytes(16) }; }', game('cr-md-fixed-point'))).rejects.toThrow(/Missing: x2/);
    await expect(play('async function attack(oracle) { }', game('prf-xor-key'))).rejects.toThrow(/without returning anything/);
  });

  it('a wrong input length is a plain error naming both lengths', async () => {
    await expect(play('async function attack(oracle) { await oracle.f(bytes(15)); return 1; }', game('prf-xor-key'))).rejects.toThrow(/Wrong length: oracle.f\(M\) must be exactly 16 bytes \(1 block\), but you sent 15/);
  });
});

describe('reference attacks stay out of the application source', () => {
  it('no file under src/ outside tests contains a reference-attack token', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (!/\.test\.ts$/.test(name)) files.push(path);
      }
    };
    walk('src');
    for (const path of files) expect(readFileSync(path, 'utf8'), path).not.toMatch(/REF-(H\d+|M\d+|A\d+|NULL)/);
  });
});

import { describe, expect, it } from 'vitest';
import fixtures from '../../../python/fixtures/independent-adapters.json';
import { LECTURE_DEFINITIONS } from './exercises';
import type { StudentGame } from '../../experiments/types';

const bytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
const hex = (value: unknown): string => {
  expect(value).toBeInstanceOf(Uint8Array);
  return Array.from(value as Uint8Array, (byte) => byte.toString(16).padStart(2, '0')).join('');
};

/** Test-only entropy tape. No expected output is computed by product code. */
async function withEntropy(values: readonly Uint8Array[], action: () => Promise<void>): Promise<void> {
  const original = Object.getOwnPropertyDescriptor(crypto, 'getRandomValues');
  let consumed = 0;
  Object.defineProperty(crypto, 'getRandomValues', { configurable: true,
    value<T extends ArrayBufferView<ArrayBuffer>>(target: T): T {
      expect(target).toBeInstanceOf(Uint8Array);
      const next = values[consumed++];
      if (!next) throw new Error('Unexpected entropy draw in fixed adapter fixture.');
      expect(target.byteLength).toBe(next.byteLength);
      new Uint8Array(target.buffer, target.byteOffset, target.byteLength).set(next);
      return target;
    },
  });
  try {
    await action();
    expect(consumed).toBe(values.length);
  } finally {
    if (original) Object.defineProperty(crypto, 'getRandomValues', original);
    else delete (crypto as unknown as Record<string, unknown>).getRandomValues;
  }
}

function game(reference: string): StudentGame<0 | 1> {
  const definition = LECTURE_DEFINITIONS.find((entry) => entry.ref === reference);
  if (!definition) throw new Error(`Missing adapter ${reference}`);
  expect(definition.metric.kind).toBe('distinguishing');
  return definition.create('weak') as StudentGame<0 | 1>;
}

describe('actual game oracles against independent published and derived fixtures', () => {
  it.each([0, 1] as const)('H7 selects the correct four-block ECB input for hidden bit %i', async (bit) => {
    const f = fixtures.H7;
    // H7 draws its key before the hidden bit; both sides are real ciphertexts.
    await withEntropy([bytes(fixtures.published_aes128.key), Uint8Array.of(bit)], async () => {
      const g = game('H7');
      try {
        const answer = await g.oracles.lr!([bytes(f.left_input), bytes(f.right_input)]);
        expect(hex(answer)).toBe(bit === 0 ? f.left_output : f.right_output);
        const outcome = await g.finish(g.parseResult(bit));
        expect(outcome.won).toBe(true);
        expect(outcome.distinguishing).toEqual({ bit, guess: bit });
        expect(outcome.queries).toHaveLength(1);
      } finally { g.dispose?.(); }
    });
  });

  it('H4 game oracle reproduces the Feistel value derived from two published AES zero-input anchors', async () => {
    const f = fixtures.H4_derived_feistel;
    // PRF adapters draw the world bit before their private round keys.
    await withEntropy([Uint8Array.of(1), ...f.keys.map(bytes)], async () => {
      const g = game('H4');
      try {
        expect(hex(await g.oracles.f!(bytes(f.input)))).toBe(f.output);
        const outcome = await g.finish(g.parseResult(1));
        expect(outcome.won).toBe(true);
        expect(outcome.queries).toHaveLength(1);
      } finally { g.dispose?.(); }
    });
  });

  it('H8 game oracle prefixes the IV and XOR-chains every one of four published ECB blocks', async () => {
    const f = fixtures.H8;
    await withEntropy([Uint8Array.of(1), bytes(fixtures.published_aes128.key), bytes(f.iv)], async () => {
      const g = game('H8');
      try {
        expect(hex(await g.oracles.encrypt!(bytes(f.message)))).toBe(f.output);
        const outcome = await g.finish(g.parseResult(1));
        expect(outcome.won).toBe(true);
        expect(outcome.queries).toHaveLength(1);
      } finally { g.dispose?.(); }
    });
  });

  it('H9 game oracle continues the published CBC chain across two calls and omits the second IV prefix', async () => {
    const f = fixtures.H9;
    await withEntropy([Uint8Array.of(1), bytes(fixtures.published_aes128.key), bytes(fixtures.published_aes128.iv)], async () => {
      const g = game('H9');
      try {
        expect(hex(await g.oracles.encrypt!(bytes(f.first_input)))).toBe(f.first_output);
        expect(hex(await g.oracles.encrypt!(bytes(f.second_input)))).toBe(f.second_output);
        const outcome = await g.finish(g.parseResult(1));
        expect(outcome.won).toBe(true);
        expect(outcome.queries).toHaveLength(2);
      } finally { g.dispose?.(); }
    });
  });
});

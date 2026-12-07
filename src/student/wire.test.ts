import { describe, expect, it } from 'vitest';
import { cloneWireValue, isOracleMethodName, type WireValue } from './wire';

describe('bounded student wire values', () => {
  it('preserves supported structured data while detaching all mutable values', () => {
    const source = { message: new Uint8Array([1, 2]), tag: [3, 4], metadata: { valid: true, note: 'example', count: 2.5, absent: null } };
    const copy = cloneWireValue(source) as typeof source;
    expect(copy).toEqual(source);
    source.message[0] = 9;
    source.tag[0] = 8;
    source.metadata.note = 'changed';
    expect(copy.message).toEqual(Uint8Array.of(1, 2));
    expect(copy.tag).toEqual([3, 4]);
    expect(copy.metadata.note).toBe('example');
    const shared = { value: 5 };
    const aliases = cloneWireValue([shared, shared]) as WireValue[];
    expect(aliases[0]).toEqual(aliases[1]);
    expect(aliases[0]).not.toBe(aliases[1]);
  });

  it('accepts a record with no inherited properties', () => {
    const record = Object.create(null) as Record<string, unknown>;
    record.message = [0];
    expect(cloneWireValue(record)).toEqual({ message: [0] });
  });

  it('rejects sparse, accessor, inherited and extra-property containers without running getters', () => {
    let reads = 0;
    const getter = Object.defineProperty({}, 'tag', { enumerable: true, get() { reads++; return [0]; } });
    const arrayGetter = Object.defineProperty([0], '0', { enumerable: true, get() { reads++; return 0; } });
    const extraArray = Object.assign([0], { unexpected: true });
    const extraBytes = Object.assign(Uint8Array.of(0), { unexpected: true });
    for (const value of [Array(2), { nested: Array(2) }, getter, arrayGetter, Object.create({ inherited: 1 }), extraArray, extraBytes]) {
      expect(() => cloneWireValue(value)).toThrow();
    }
    expect(reads).toBe(0);
  });

  it('rejects unsafe keys, cycles, unsupported objects and nonfinite numbers', () => {
    const cycle: Record<string, unknown> = {}; cycle.self = cycle;
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      expect(() => cloneWireValue({ nested: { [key]: 1 } })).toThrow('unsafe');
    }
    for (const value of [cycle, new Date(), new Map(), new Uint16Array([1]), () => 1, undefined, NaN, Infinity, { value: undefined }, { [Symbol('key')]: 1 }]) {
      expect(() => cloneWireValue(value)).toThrow();
    }
  });

  it('bounds depth, container sizes and cumulative data', () => {
    let deep: unknown = 0;
    for (let index = 0; index < 10; index++) deep = { child: deep };
    for (const value of [deep, new Uint8Array(16_385), new Array(4_097).fill(0), 'x'.repeat(16_385), ['x'.repeat(16_000), 'x'.repeat(16_000), 'x'.repeat(16_000)], Object.fromEntries(Array.from({ length: 129 }, (_, index) => [`k${index}`, 0]))]) {
      expect(() => cloneWireValue(value)).toThrow('limit');
    }
  });

  it('allows deliberate named methods and excludes inherited/prototype spellings', () => {
    for (const name of ['encrypt', 'tag', 'query', 'sign_message', '$test']) expect(isOracleMethodName(name)).toBe(true);
    for (const name of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', '', 'a.b', 'two words', 'x'.repeat(65)]) {
      expect(isOracleMethodName(name)).toBe(false);
    }
  });
});

import { describe, expect, it } from 'vitest';
import { createStudentHelpers, lintStudentSource, STUDENT_HELPER_NAMES } from './helpers';

type Helpers = {
  hex(value: unknown): string | Uint8Array;
  bytes(lengthOrValues: unknown, fill?: unknown): Uint8Array;
  xor(...parts: unknown[]): Uint8Array;
  blocks(value: unknown, size?: unknown): Uint8Array[];
  concat(...parts: unknown[]): Uint8Array;
  equal(a: unknown, b: unknown): boolean;
  complement(value: unknown): Uint8Array;
};

// The worker receives the function's SOURCE, so test that copy, not the module binding.
const fromSource = new Function(`return (${createStudentHelpers.toString()})();`)() as Helpers;
const h = createStudentHelpers() as unknown as Helpers;

describe('student helper set', () => {
  it('exposes exactly the documented names, in both the module and the worker copy', () => {
    expect(Object.keys(h)).toEqual([...STUDENT_HELPER_NAMES]);
    expect(Object.keys(fromSource)).toEqual([...STUDENT_HELPER_NAMES]);
  });

  it('round-trips hex in both directions and accepts spaces', () => {
    for (const helpers of [h, fromSource]) {
      expect(helpers.hex(new Uint8Array([0, 15, 255]))).toBe('000fff');
      expect(helpers.hex('00 0f FF')).toEqual(new Uint8Array([0, 15, 255]));
      expect(() => helpers.hex('abc')).toThrow(/odd number of hex digits/);
      expect(() => helpers.hex('zz')).toThrow(/not 0–9 or a–f/);
    }
  });

  it('builds, xors, splits, joins, compares and complements bytes', () => {
    for (const helpers of [h, fromSource]) {
      expect(helpers.bytes(3)).toEqual(new Uint8Array(3));
      expect(helpers.bytes(2, 255)).toEqual(new Uint8Array([255, 255]));
      expect(helpers.bytes([1, 2])).toEqual(new Uint8Array([1, 2]));
      expect(helpers.xor([1, 2], [3, 4], [7, 0])).toEqual(new Uint8Array([5, 6]));
      expect(helpers.blocks(helpers.bytes(32)).length).toBe(2);
      expect(helpers.blocks([1, 2, 3, 4], 2)).toEqual([new Uint8Array([1, 2]), new Uint8Array([3, 4])]);
      expect(helpers.concat([1], new Uint8Array([2, 3]))).toEqual(new Uint8Array([1, 2, 3]));
      expect(helpers.equal([1, 2], new Uint8Array([1, 2]))).toBe(true);
      expect(helpers.equal([1, 2], [1, 3])).toBe(false);
      expect(helpers.equal([1], [1, 0])).toBe(false);
      expect(helpers.complement([0, 0xf0])).toEqual(new Uint8Array([0xff, 0x0f]));
    }
  });

  it('explains the common mistakes in plain words', () => {
    expect(() => h.xor(h.bytes(16), h.bytes(15))).toThrow(/same length.*16 bytes.*15/);
    expect(() => h.blocks(h.bytes(31))).toThrow(/31 bytes do not split into whole 16-byte blocks/);
    expect(() => h.equal(undefined, [1])).toThrow(/forget to await/);
    expect(() => h.xor(Promise.resolve(), [1])).toThrow(/put await in front/);
    expect(() => h.bytes([256])).toThrow(/whole number from 0 to 255/);
  });

  it('returns ordinary Uint8Array values that the wire accepts', () => {
    const out = fromSource.xor([1], [2]);
    expect(Object.getPrototypeOf(out)).toBe(Uint8Array.prototype);
  });
});

describe('pre-run warnings', () => {
  it('flags byte arrays compared with ===', () => {
    const warnings = lintStudentSource('async function attack(oracle) { const a = await oracle.f(x); const b = await oracle.f(y); return a === b ? 1 : 0; }');
    expect(warnings.join(' ')).toMatch(/a === b.*equal\(a, b\)/);
  });

  it('does not flag scalar comparisons, indexes, lengths or typeof', () => {
    const source = `async function attack(oracle) {
      const c = await oracle.f(bytes(32));
      if (c.length !== 32) return 0;
      if (typeof c === "string") return 0;
      return c[0] === c[16] && equal(c, c) === true && guess === 1 ? 1 : 0;
    }`;
    expect(lintStudentSource(source)).toEqual([]);
  });

  it('flags a program with no return and an oracle call without await', () => {
    const warnings = lintStudentSource('async function attack(oracle) { oracle.f([1]); }');
    expect(warnings.some((warning) => /no return statement/.test(warning))).toBe(true);
    expect(warnings.some((warning) => /without await/.test(warning))).toBe(true);
  });

  it('ignores comments and strings', () => {
    expect(lintStudentSource('async function attack(oracle) { // a === b\n const s = "x === y"; return await oracle.f(s) && 1; }')).toEqual([]);
  });
});

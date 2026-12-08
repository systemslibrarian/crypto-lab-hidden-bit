/**
 * The byte helpers every student program can call without importing anything:
 * hex, bytes, xor, blocks, concat, equal and complement. The same names and
 * behaviour are in scope in every lab that mounts the shared workspace.
 *
 * This function is deliberately self-contained, like cloneWireValue: its
 * compiled source is installed in the isolated worker, so the page and the
 * worker share one implementation. Do not reference module variables here.
 *
 * Every error message is written for a reader who is new to JavaScript. Each
 * says what was expected, what was received, and what to do instead.
 */
export function createStudentHelpers(): Readonly<Record<'hex' | 'bytes' | 'xor' | 'blocks' | 'concat' | 'equal' | 'complement', (...args: never[]) => unknown>> {
  const describeValue = (value: unknown): string => {
    if (value === undefined) return 'undefined (did you forget to await an oracle call or to return a value?)';
    if (value === null) return 'null';
    if (value instanceof Uint8Array) return `a Uint8Array of ${value.length} bytes`;
    if (Array.isArray(value)) return `an array of ${value.length} values`;
    if (typeof value === 'string') return `the text "${value.length > 40 ? `${value.slice(0, 40)}…` : value}"`;
    if (value instanceof Promise) return 'a Promise (put await in front of the oracle call)';
    return `a ${typeof value}`;
  };
  const toBytes = (value: unknown, name: string, helper: string): Uint8Array => {
    if (value instanceof Uint8Array) return value;
    if (Array.isArray(value)) {
      const out = new Uint8Array(value.length);
      for (let index = 0; index < value.length; index += 1) {
        const item: unknown = value[index];
        if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 255) {
          throw new Error(`${helper}: ${name}[${index}] is ${describeValue(item)}; every byte must be a whole number from 0 to 255.`);
        }
        out[index] = item;
      }
      return out;
    }
    throw new Error(`${helper}: ${name} must be a byte array (Uint8Array or array of numbers 0–255), but it is ${describeValue(value)}.`);
  };
  const hex = (value: unknown): string | Uint8Array => {
    if (typeof value === 'string') {
      const clean = value.replace(/\s+/g, '').replace(/^0x/i, '').toLowerCase();
      if (!/^[0-9a-f]*$/.test(clean)) throw new Error(`hex: "${value.slice(0, 40)}" contains a character that is not 0–9 or a–f.`);
      if (clean.length % 2 !== 0) throw new Error(`hex: "${value.slice(0, 40)}" has an odd number of hex digits; each byte needs exactly two.`);
      const out = new Uint8Array(clean.length / 2);
      for (let index = 0; index < out.length; index += 1) out[index] = Number.parseInt(clean.slice(2 * index, 2 * index + 2), 16);
      return out;
    }
    const data = toBytes(value, 'its argument', 'hex');
    let text = '';
    for (const byte of data) text += byte.toString(16).padStart(2, '0');
    return text;
  };
  const bytes = (lengthOrValues: unknown, fill: unknown = 0): Uint8Array => {
    if (typeof lengthOrValues === 'number') {
      if (!Number.isInteger(lengthOrValues) || lengthOrValues < 0 || lengthOrValues > 4096) {
        throw new Error(`bytes: the length must be a whole number from 0 to 4096, but it is ${lengthOrValues}.`);
      }
      if (typeof fill !== 'number' || !Number.isInteger(fill) || fill < 0 || fill > 255) {
        throw new Error(`bytes: the fill value must be a whole number from 0 to 255, but it is ${describeValue(fill)}.`);
      }
      return new Uint8Array(lengthOrValues).fill(fill);
    }
    if (typeof lengthOrValues === 'string') return hex(lengthOrValues) as Uint8Array;
    return toBytes(lengthOrValues, 'its argument', 'bytes').slice();
  };
  const xor = (...parts: unknown[]): Uint8Array => {
    if (parts.length < 2) throw new Error('xor: give at least two byte arrays, for example xor(a, b).');
    const arrays = parts.map((part, index) => toBytes(part, `argument ${index + 1}`, 'xor'));
    const length = arrays[0]!.length;
    arrays.forEach((array, index) => {
      if (array.length !== length) {
        throw new Error(`xor: all inputs must have the same length, but argument 1 has ${length} bytes and argument ${index + 1} has ${array.length}. Use blocks(...) or .slice(start, end) to pick matching pieces.`);
      }
    });
    const out = new Uint8Array(length);
    for (const array of arrays) for (let index = 0; index < length; index += 1) out[index] = out[index]! ^ array[index]!;
    return out;
  };
  const blocks = (value: unknown, size: unknown = 16): Uint8Array[] => {
    const data = toBytes(value, 'its first argument', 'blocks');
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 1) throw new Error('blocks: the block size must be a positive whole number, such as 16.');
    if (data.length % size !== 0) {
      throw new Error(`blocks: ${data.length} bytes do not split into whole ${size}-byte blocks (${data.length % size} bytes are left over).`);
    }
    const out: Uint8Array[] = [];
    for (let start = 0; start < data.length; start += size) out.push(data.slice(start, start + size));
    return out;
  };
  const concat = (...parts: unknown[]): Uint8Array => {
    const arrays = parts.map((part, index) => toBytes(part, `argument ${index + 1}`, 'concat'));
    const out = new Uint8Array(arrays.reduce((sum, array) => sum + array.length, 0));
    let offset = 0;
    for (const array of arrays) { out.set(array, offset); offset += array.length; }
    return out;
  };
  const equal = (a: unknown, b: unknown): boolean => {
    const left = toBytes(a, 'the first argument', 'equal');
    const right = toBytes(b, 'the second argument', 'equal');
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index += 1) if (left[index] !== right[index]) return false;
    return true;
  };
  const complement = (value: unknown): Uint8Array => Uint8Array.from(toBytes(value, 'its argument', 'complement'), (byte) => byte ^ 0xff);
  return Object.freeze({ hex, bytes, xor, blocks, concat, equal, complement }) as never;
}

/** The names a student program sees, in the order the primer teaches them. */
export const STUDENT_HELPER_NAMES = ['hex', 'bytes', 'xor', 'blocks', 'concat', 'equal', 'complement'] as const;

/**
 * Pre-run check for the mistakes the primer warns about. It only warns: a
 * program that triggers a warning still runs. The array-=== check is a
 * heuristic, so its message is conditional.
 */
export function lintStudentSource(source: string): string[] {
  const warnings: string[] = [];
  const code = source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ' ').replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
  const operand = String.raw`[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\([^()]*\))*`;
  const comparison = new RegExp(`(${operand})\\s*([!=]==?)\\s*(${operand})(?![\\w$.\\[(])`, 'g');
  const scalar = /(?:^|\.)(?:length|byteLength)$|^(?:null|undefined|true|false|NaN|Infinity)$/;
  const suspicious = new Set<string>();
  for (const match of code.matchAll(comparison)) {
    const [, left, , right] = match;
    const end = (match.index ?? 0) + match[0].length;
    const before = code.slice(Math.max(0, (match.index ?? 0) - 1), match.index ?? 0);
    if (before === ']' || before === '.' || code[end] === '[') continue;
    if (scalar.test(left!) || scalar.test(right!) || /^typeof\b/.test(left!)) continue;
    if (/^(?:equal|hex)\(/.test(left!) || /^(?:equal|hex)\(/.test(right!)) continue;
    suspicious.add(`${left} ${match[2]} ${right}`);
  }
  if (suspicious.size > 0) {
    warnings.push(`Check ${[...suspicious].slice(0, 3).join(', ')}: if both sides are byte arrays, === compares whether they are the same object, never their contents, so it is false even when every byte matches. Use equal(a, b) to compare bytes.`);
  }
  if (!/\breturn\b/.test(code)) {
    warnings.push('Your program has no return statement. attack(oracle) must return its answer, for example return 1; or return { message, tag };');
  }
  if (/\boracle\.[A-Za-z_$][\w$]*\s*\(/.test(code) && !/\bawait\b/.test(code)) {
    warnings.push('You call the oracle without await. Oracle calls return a Promise; write const answer = await oracle.method(input); to get the bytes.');
  }
  return warnings;
}

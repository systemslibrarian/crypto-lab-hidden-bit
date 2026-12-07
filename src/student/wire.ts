export type WireValue =
  | null
  | boolean
  | number
  | string
  | Uint8Array
  | readonly WireValue[]
  | { readonly [key: string]: WireValue };

/**
 * Validate and detach a small data tree without invoking getters or coercing
 * values. This function is deliberately self-contained: its compiled function
 * source is also installed in the isolated worker, so both sides use one
 * validation implementation. Do not introduce references to module variables.
 */
export function cloneWireValue(value: unknown): WireValue {
  const limits = { depth: 8, nodes: 8_192, bytes: 65_536, array: 4_096, record: 128, text: 16_384, binary: 16_384 };
  const ancestors = new Set<object>();
  let nodes = 0;
  let bytes = 0;
  const charge = (amount: number): void => {
    bytes += amount;
    if (bytes > limits.bytes) throw new Error('Wire value exceeds the total size limit.');
  };
  const copy = (input: unknown, depth: number): WireValue => {
    if (depth > limits.depth) throw new Error('Wire value exceeds the nesting limit.');
    nodes += 1;
    if (nodes > limits.nodes) throw new Error('Wire value exceeds the value-count limit.');
    if (input === null || typeof input === 'boolean') { charge(1); return input; }
    if (typeof input === 'number') {
      if (!Number.isFinite(input)) throw new Error('Wire numbers must be finite.');
      charge(8); return input;
    }
    if (typeof input === 'string') {
      if (input.length > limits.text) throw new Error('Wire string exceeds the length limit.');
      charge(input.length * 2); return input;
    }
    if (typeof input !== 'object') throw new Error('Wire values must be plain data; unsupported value type.');
    if (ancestors.has(input)) throw new Error('Wire values must not contain cycles.');
    if (input instanceof Uint8Array) {
      if (Object.getPrototypeOf(input) !== Uint8Array.prototype || Object.hasOwn(input, 'length')) {
        throw new Error('Wire binary values must be ordinary Uint8Array values.');
      }
      if (input.length > limits.binary) throw new Error('Wire byte array exceeds the length limit.');
      if (Reflect.ownKeys(input).length !== input.length) throw new Error('Wire byte arrays must not have extra properties.');
      charge(input.length);
      return Uint8Array.prototype.slice.call(input) as Uint8Array;
    }
    ancestors.add(input);
    try {
      if (Array.isArray(input)) {
        if (input.length > limits.array) throw new Error('Wire array exceeds the length limit.');
        const output: WireValue[] = [];
        charge(8);
        for (let index = 0; index < input.length; index++) {
          const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
          if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
            throw new Error('Wire arrays must be dense data arrays without accessors.');
          }
          output.push(copy(descriptor.value, depth + 1));
        }
        if (Reflect.ownKeys(input).length !== input.length + 1) throw new Error('Wire arrays must not have extra properties.');
        return output;
      }
      const prototype = Object.getPrototypeOf(input);
      if (prototype !== Object.prototype && prototype !== null) throw new Error('Wire records must be plain own-property records.');
      const keys = Reflect.ownKeys(input);
      if (keys.length > limits.record) throw new Error('Wire record exceeds the property-count limit.');
      const output: { [key: string]: WireValue } = {};
      charge(8);
      for (const key of keys) {
        if (typeof key !== 'string' || key === '__proto__' || key === 'prototype' || key === 'constructor') {
          throw new Error('Wire record contains an unsafe property key.');
        }
        if (key.length > limits.text) throw new Error('Wire property name exceeds the length limit.');
        const descriptor = Object.getOwnPropertyDescriptor(input, key)!;
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
          throw new Error('Wire records must contain enumerable data properties without accessors.');
        }
        charge(key.length * 2);
        output[key] = copy(descriptor.value, depth + 1);
      }
      return output;
    } finally { ancestors.delete(input); }
  };
  return copy(value, 0);
}

export function isOracleMethodName(name: string): boolean {
  return /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(name)
    && name !== 'prototype'
    && !Object.hasOwn(Object.prototype, name);
}

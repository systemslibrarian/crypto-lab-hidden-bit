import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * H6 timing: a program can time oracle.f. If only the real world ran FF1, one
 * batch of 2,000 equal inputs (whose outputs carry no information at all) would
 * tell the worlds apart by its duration, without the birthday idea. Both worlds
 * must therefore run FF1 and draw the random-table value for every input.
 * FF1 is wrapped here only to count its calls; its output is unchanged.
 */
const counts = vi.hoisted(() => ({ encrypt: 0 }));
vi.mock('@noble/ciphers/ff1.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('@noble/ciphers/ff1.js')>();
  return {
    ...original,
    FF1: (...args: Parameters<typeof original.FF1>) => {
      const cipher = original.FF1(...args);
      return { ...cipher, encrypt: (digits: number[]) => { counts.encrypt += 1; return cipher.encrypt(digits); } };
    },
  };
});

const { ff1BirthdayGame, FF1_CALLS, LECTURE_DEFINITIONS } = await import('./exercises');

/** Count the random-table draws (two 32-bit words each) made while `run` is awaited. */
async function countTableDraws(run: () => Promise<unknown>): Promise<number> {
  const native = crypto.getRandomValues.bind(crypto);
  const original = Object.getOwnPropertyDescriptor(crypto, 'getRandomValues');
  let draws = 0;
  Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value<T extends ArrayBufferView<ArrayBuffer>>(view: T): T {
    if (view instanceof Uint32Array && view.length === 2) draws += 1;
    return native(view);
  } });
  try {
    await run();
  } finally {
    if (original) Object.defineProperty(crypto, 'getRandomValues', original);
    else delete (crypto as unknown as Record<string, unknown>).getRandomValues;
  }
  return draws;
}

describe('H6: both worlds do the same work, so timing does not reveal the bit', () => {
  afterEach(() => { counts.encrypt = 0; });

  it.each([0, 1] as const)('world %i runs FF1 once per input and fills the table for every new input', async (bit) => {
    const game = ff1BirthdayGame('weak', bit);
    counts.encrypt = 0;
    const inputs = [0, 1, 2, 3, 3, 999999];
    const draws = await countTableDraws(() => game.oracles.f!(inputs));
    expect(counts.encrypt).toBe(inputs.length);
    expect(draws).toBe(new Set(inputs).size);
    game.dispose?.();
  });

  it('a batch of 2,000 equal inputs costs the same FF1 work in both worlds', async () => {
    const work: number[] = [];
    for (const bit of [0, 1] as const) {
      const game = ff1BirthdayGame('weak', bit);
      counts.encrypt = 0;
      await game.oracles.f!(Array(2000).fill(0));
      work.push(counts.encrypt);
      game.dispose?.();
    }
    expect(work).toEqual([2000, 2000]);
  }, 60_000);

  it('the answer still comes from the world of the hidden bit', async () => {
    // Every table draw is forced to 123456, so the random world answers 123456
    // for every input, while FF1, a permutation, gives distinct outputs.
    const native = crypto.getRandomValues.bind(crypto);
    const original = Object.getOwnPropertyDescriptor(crypto, 'getRandomValues');
    const real = ff1BirthdayGame('weak', 1);
    const random = ff1BirthdayGame('weak', 0);
    Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value<T extends ArrayBufferView<ArrayBuffer>>(view: T): T {
      if (view instanceof Uint32Array && view.length === 2) { view[0] = 0; view[1] = 123456; return view; }
      return native(view);
    } });
    try {
      const xs = [0, 1, 2, 3];
      const fromCipher = await real.oracles.f!(xs) as number[];
      expect(new Set(fromCipher).size).toBe(4);
      expect(await random.oracles.f!(xs)).toEqual([123456, 123456, 123456, 123456]);
    } finally {
      if (original) Object.defineProperty(crypto, 'getRandomValues', original);
      else delete (crypto as unknown as Record<string, unknown>).getRandomValues;
      real.dispose?.();
      random.dispose?.();
    }
  });
});

describe('H6: its own call limit, below the Python runner\'s 1,024', () => {
  it('allows 1,000 calls and refuses the next one with a plain message that ends the game', async () => {
    expect(FF1_CALLS).toBe(1000);
    const game = ff1BirthdayGame('weak', 1);
    for (let x = 0; x < 1000; x += 1) await game.oracles.f!([x]);
    let refusal: unknown;
    try { await game.oracles.f!([1000]); } catch (error) { refusal = error; }
    expect(refusal).toBeInstanceOf(Error);
    expect((refusal as Error).message).toBe('Too many calls: this game allows at most 1000 calls to oracle.f. Put many inputs in one call, for example oracle.f([x1, x2, x3]).');
    await expect(game.oracles.f!([1])).rejects.toThrow(/game has ended/);
    await expect(Promise.resolve().then(() => game.finish(1))).rejects.toThrow(/game has ended/);
  }, 60_000);

  it('the card, hints and starters state the same limit', () => {
    const h6 = LECTURE_DEFINITIONS.find((entry) => entry.ref === 'H6')!;
    for (const text of [h6.inputHint, h6.apiHint, h6.card.budget]) expect(text).toContain('in at most 1,000 calls');
    for (const text of [h6.starter, h6.pythonStarter]) expect(text).toContain('in at most 1000 calls');
    expect(h6.pythonStarter).not.toContain('await');
    // A synchronous def adversary cannot use await: no Python starter suggests it.
    for (const entry of LECTURE_DEFINITIONS) expect(entry.pythonStarter, entry.ref).not.toMatch(/\bawait\b/);
  });
});

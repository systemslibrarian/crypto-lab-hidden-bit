import { describe, expect, it } from 'vitest';
import { createCipheriv } from 'node:crypto';
import {
  createRealRandomGame,
  MAX_STUDENT_QUERIES,
  REAL_RANDOM_EXERCISES,
  STUDENT_STARTER,
  workedAttack,
  type RealRandomExercise,
} from './real-random';

function fixedWorld(bit: 0 | 1, keyByte = 0, fakeByte = 0) {
  let call = 0;
  return (length: number): Uint8Array => {
    call += 1;
    return new Uint8Array(length).fill(call === 1 ? bit : call === 2 ? keyByte : fakeByte);
  };
}

async function runSource(exercise: RealRandomExercise, source: string, randomBytes = fixedWorld(1)) {
  const game = createRealRandomGame(exercise, { randomBytes });
  // Only our repository's fixed examples are evaluated here. Browser student
  // code is executed by the separate opaque-origin iframe/worker runtime.
  const attack = new Function(`${source}; return attack;`)() as
    (oracle: { encrypt: typeof game.encrypt }) => Promise<number>;
  const guess = await attack({ encrypt: game.encrypt });
  return game.finish(guess);
}

describe('real ciphertext versus uniform random strings', () => {
  it('encrypts two complete AES blocks against an independent standard implementation', async () => {
    const key = Uint8Array.from({ length: 16 }, (_, i) => i);
    let call = 0;
    const game = createRealRandomGame('aes-ecb', {
      randomBytes: (length) => ++call === 1 ? Uint8Array.of(1)
        : call === 2 ? key : new Uint8Array(length),
    });
    const block = Uint8Array.from(Buffer.from('00112233445566778899aabbccddeeff', 'hex'));
    const message = Uint8Array.from([...block, ...block]);
    const result = await game.encrypt(message);
    expect(Buffer.from(result).toString('hex')).toBe('69c4e0d86a7b0430d8cdb78070b4c55a69c4e0d86a7b0430d8cdb78070b4c55a');
    const independent = createCipheriv('aes-128-ecb', key, null);
    independent.setAutoPadding(false);
    expect(result).toEqual(new Uint8Array(Buffer.concat([independent.update(message), independent.final()])));
    expect(game.finish(1)).toMatchObject({ bit: 1, guess: 1, won: true, exercise: 'aes-ecb' });
  });

  it('keeps key and world fixed across queries but samples new key material for every new game', async () => {
    const generatedKeys: number[] = [];
    let nextKey = 0;
    const randomBytes = (length: number) => {
      if (length === 16) {
        generatedKeys.push(nextKey);
        return new Uint8Array(length).fill(nextKey++);
      }
      return new Uint8Array(length).fill(1);
    };
    const first = createRealRandomGame('aes-ecb', { randomBytes });
    const message = new Uint8Array(32);
    const firstAnswer = await first.encrypt(message);
    expect(await first.encrypt(message)).toEqual(firstAnswer);
    const second = createRealRandomGame('aes-ecb', { randomBytes });
    expect(await second.encrypt(message)).not.toEqual(firstAnswer);
    expect(generatedKeys).toEqual([0, 1]);
    expect(first.finish(1).bit).toBe(1);
    expect(second.finish(1).bit).toBe(1);
  });

  it('returns new same-length random strings even for repeated messages', async () => {
    let answer = 40;
    const game = createRealRandomGame('aes-ecb', {
      randomBytes: (length) => length === 1 ? Uint8Array.of(0)
        : length === 16 ? new Uint8Array(16) : new Uint8Array(length).fill(answer++),
    });
    expect(await game.encrypt(new Uint8Array(32))).toEqual(new Uint8Array(32).fill(40));
    expect(await game.encrypt(new Uint8Array(32))).toEqual(new Uint8Array(32).fill(41));
    expect(game.finish(0).won).toBe(true);
  });

  it('uses the same amount of entropy and the same output type in both worlds', async () => {
    const logs: number[][] = [];
    for (const bit of [0, 1] as const) {
      const sizes: number[] = [];
      const base = fixedWorld(bit);
      const game = createRealRandomGame('aes-ecb', { randomBytes: (length) => {
        sizes.push(length);
        return base(length);
      } });
      const answer = await game.encrypt(new Uint8Array(32));
      expect(answer).toBeInstanceOf(Uint8Array);
      expect(answer.length).toBe(32);
      logs.push(sizes);
    }
    expect(logs[0]).toEqual(logs[1]);
  });

  it('represents a 4-bit permutation as nibble values and preserves equal blocks', async () => {
    const game = createRealRandomGame('toy-ecb', { randomBytes: fixedWorld(1) });
    const outputs = await game.encrypt(Array.from({ length: 16 }, (_, i) => i));
    expect(new Set(outputs).size).toBe(16);
    expect([...outputs].sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i));
    const repeated = await game.encrypt([7, 7]);
    expect(repeated[0]).toBe(repeated[1]);
    expect(repeated[0]).toBe(outputs[7]);
  });

  it('samples random toy answers over 4-bit blocks, including accidental equal blocks', async () => {
    let call = 0;
    const game = createRealRandomGame('toy-ecb', {
      randomBytes: (length) => {
        call += 1;
        return length === 2 ? Uint8Array.of(0x23, 0xf3) : new Uint8Array(length);
      },
    });
    expect(await game.encrypt([0, 0])).toEqual(Uint8Array.of(3, 3));
    expect(game.finish(1).won).toBe(false);
    expect(call).toBe(18); // bit, key, 15 shuffle draws, one response
  });

  it('uses rejection sampling for the toy permutation and refuses a broken entropy source', async () => {
    let calls = 0;
    const game = createRealRandomGame('toy-ecb', {
      randomBytes: (length) => {
        calls += 1;
        return new Uint8Array(length).fill(calls === 4 ? 255 : calls === 1 ? 1 : 0);
      },
    });
    expect(new Set(await game.encrypt(Array.from({ length: 16 }, (_, i) => i))).size).toBe(16);
    expect(calls).toBe(19);
    expect(() => createRealRandomGame('toy-ecb', { randomBytes: (n) => new Uint8Array(n).fill(255) }))
      .toThrow('could not sample');
    expect(() => createRealRandomGame('aes-ecb', { randomBytes: () => new Uint8Array(0) }))
      .toThrow('invalid byte string');
  });

  it('implements the exposed-bit toy for both parity values', async () => {
    const game = createRealRandomGame('leaked-bit', { randomBytes: fixedWorld(1, 171) });
    expect(await game.encrypt([0])).toEqual(Uint8Array.of(170));
    expect(await game.encrypt([1])).toEqual(Uint8Array.of(171));
    expect(await game.encrypt([255])).toEqual(Uint8Array.of(85));
    const random = createRealRandomGame('leaked-bit', { randomBytes: fixedWorld(0, 171, 55) });
    expect(await random.encrypt([0])).toEqual(Uint8Array.of(55));
  });

  it('copies input and output bytes and exposes the transcript only when a guess is committed', async () => {
    const game = createRealRandomGame('toy-ecb', { randomBytes: fixedWorld(1) });
    expect(Object.keys(game).sort()).toEqual(['encrypt', 'finish']);
    const input = [4, 4];
    const answer = await game.encrypt(input);
    const originalOutput = [...answer];
    input[0] = 9;
    answer[0] = 9;
    const trace = game.finish(1);
    expect(trace.queries).toEqual([{ input: [4, 4], output: originalOutput }]);
    await expect(game.encrypt([4, 4])).rejects.toThrow('ended');
    expect(() => game.finish(1)).toThrow('already been scored');
  });

  it('makes query-limit and input failures terminal even when the adversary catches them', async () => {
    const game = createRealRandomGame('toy-ecb', { randomBytes: fixedWorld(1) });
    for (let query = 0; query < MAX_STUDENT_QUERIES; query += 1) await game.encrypt([0, 0]);
    await expect(game.encrypt([0, 0])).rejects.toThrow('Query limit exceeded');
    await expect(game.encrypt([0])).rejects.toThrow('Query limit exceeded');
    expect(() => game.finish(1)).toThrow('Query limit exceeded');
  });

  it.each([
    ['aes-ecb', new Uint8Array(17)], ['aes-ecb', new Uint8Array(144)],
    ['toy-ecb', [16]], ['toy-ecb', [-1]], ['toy-ecb', [1.5]], ['toy-ecb', [NaN]],
    ['toy-ecb', ['1']], ['toy-ecb', new Array(2)], ['toy-ecb', []],
    ['leaked-bit', [0, 1]], ['leaked-bit', [256]], ['aes-ecb', '0000000000000000'],
    ['aes-ecb', null],
  ] as const)('refuses malformed %s inputs without coercion', async (exercise, message) => {
    const game = createRealRandomGame(exercise, { randomBytes: fixedWorld(0) });
    await expect(game.encrypt(message)).rejects.toThrow();
    expect(() => game.finish(0)).toThrow();
  });

  it('validates a literal bit return and refuses unknown exercises', () => {
    for (const guess of [true, '1', -1, 2, null, undefined, NaN]) {
      expect(() => createRealRandomGame('leaked-bit', { randomBytes: fixedWorld(1) }).finish(guess))
        .toThrow('number 0 or 1');
    }
    expect(() => createRealRandomGame('unknown' as RealRandomExercise)).toThrow('listed');
    expect(() => workedAttack('unknown' as RealRandomExercise)).toThrow('listed');
  });

  it('uses real WebCrypto by default and permits a zero-query guess', () => {
    const trace = createRealRandomGame('leaked-bit').finish(0);
    expect([0, 1]).toContain(trace.bit);
    expect(trace.queries).toEqual([]);
    expect(trace.won).toBe(trace.bit === 0);
  });

  it('executes the worked attacks against the actual oracle and the starter independently', async () => {
    for (const exercise of REAL_RANDOM_EXERCISES) {
      const trace = await runSource(exercise.id, workedAttack(exercise.id));
      expect(trace.guess).toBe(1);
      expect(trace.won).toBe(true);
      expect(trace.queries).toHaveLength(1);
    }
    const baseline = await runSource('toy-ecb', STUDENT_STARTER);
    expect([0, 1]).toContain(baseline.guess);
    expect(baseline.queries).toHaveLength(0);
  });

  it('counts the toy worked attack probability exactly over all 256 random answers', async () => {
    let correctRandomGuesses = 0;
    for (let left = 0; left < 16; left += 1) {
      for (let right = 0; right < 16; right += 1) {
        const trace = await runSource('toy-ecb', workedAttack('toy-ecb'),
          (length) => length === 2 ? Uint8Array.of(left, right) : new Uint8Array(length));
        correctRandomGuesses += Number(trace.won);
      }
    }
    expect(correctRandomGuesses).toBe(240);
    const success = (1 + correctRandomGuesses / 256) / 2;
    expect(success).toBe(31 / 32);
    expect(2 * success - 1).toBe(15 / 16);
  });

  it('counts the exposed-bit worked attack probability exactly over all random bytes', async () => {
    let correctRandomGuesses = 0;
    for (let answer = 0; answer < 256; answer += 1) {
      const trace = await runSource('leaked-bit', workedAttack('leaked-bit'), fixedWorld(0, 0, answer));
      correctRandomGuesses += Number(trace.won);
    }
    expect(correctRandomGuesses).toBe(128);
    const success = (1 + correctRandomGuesses / 256) / 2;
    expect(success).toBe(3 / 4);
    expect(2 * success - 1).toBe(1 / 2);
  });
});

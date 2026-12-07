import { createCipheriv, createHash } from 'node:crypto';
import * as aes from '@noble/ciphers/aes.js';
import { describe, expect, it, vi } from 'vitest';
import { estimateAdvantage } from './advantage';
import { createNullControlGame, createRealRandomGame, type RealRandomExercise, type RealRandomTrace } from './real-random';
import type { Bit } from './types';

// Track the real AES implementation without replacing its cryptographic work.
vi.mock('@noble/ciphers/aes.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('@noble/ciphers/aes.js')>();
  return { ...original, ecb: vi.fn((...parameters: Parameters<typeof original.ecb>) => {
    const cipher = original.ecb(...parameters);
    return { ...cipher, encrypt: vi.fn((...inputs: Parameters<typeof cipher.encrypt>) => cipher.encrypt(...inputs)) };
  }) };
});

type Oracle = { encrypt(message: unknown): Promise<Uint8Array> };
type Attack = (oracle: Oracle) => Promise<Bit>;

/**
 * Scheduled entropy belongs to tests, never to the installed UI. The first
 * draw supplies the known world, the second the key, then any toy shuffle
 * draws precede independent response bytes. Values are copied on every draw.
 * Fixtures do not use the production attack examples or production scoring.
 */
function fixture(
  exercise: RealRandomExercise,
  bit: Bit,
  options: { key?: number; shuffle?: readonly number[]; responses?: readonly (readonly number[])[] } = {},
): (length: number) => Uint8Array {
  let draw = 0;
  let response = 0;
  return (length) => {
    const index = draw++;
    if (index === 0) return new Uint8Array(length).fill(bit);
    if (index === 1) return new Uint8Array(length).fill(options.key ?? 42);
    if (exercise === 'toy-ecb' && index < 17) {
      return new Uint8Array(length).fill(options.shuffle?.[index - 2] ?? 0);
    }
    const selected = options.responses?.[response++] ?? [0];
    return Uint8Array.from({ length }, (_, position) => selected[position % selected.length] ?? 0);
  };
}

async function execute(
  exercise: RealRandomExercise,
  bit: Bit,
  attack: Attack,
  options: Parameters<typeof fixture>[2] = {},
): Promise<RealRandomTrace> {
  const game = createRealRandomGame(exercise, { randomBytes: fixture(exercise, bit, options) });
  return game.finish(await attack({ encrypt: game.encrypt }));
}

const repeatedToyBlocks: Attack = async (oracle) => {
  const bytes = await oracle.encrypt([0, 0]);
  return bytes[0] === bytes[1] ? 1 : 0;
};

const exposedLowBit: Attack = async (oracle) => {
  const bytes = await oracle.encrypt([0]);
  return (bytes[0]! & 1) === 0 ? 1 : 0;
};

const xorTwoReplies: Attack = async (oracle) => {
  const first = await oracle.encrypt([0]);
  const second = await oracle.encrypt([255]);
  return (first[0]! ^ second[0]!) === 255 ? 1 : 0;
};

const eightLowBits: Attack = async (oracle) => {
  let allZero = true;
  for (let query = 0; query < 8; query++) {
    const bytes = await oracle.encrypt([0]);
    allZero = allZero && (bytes[0]! & 1) === 0;
  }
  return allZero ? 1 : 0;
};

function countWins(traces: readonly RealRandomTrace[]): number {
  return traces.reduce((sum, trace) => sum + Number(trace.won), 0);
}

describe('independent student challenger evidence', () => {
  it('scores each committed guess against that game hidden bit', () => {
    const rows: { bit: Bit; guess: Bit; expected: boolean }[] = [
      { bit: 0, guess: 0, expected: true },
      { bit: 0, guess: 1, expected: false },
      { bit: 1, guess: 0, expected: false },
      { bit: 1, guess: 1, expected: true },
    ];
    for (const row of rows) {
      const game = createRealRandomGame('leaked-bit', { randomBytes: fixture('leaked-bit', row.bit) });
      const scored = game.finish(row.guess);
      expect(scored.bit, 'the recorded bit is the scheduled challenge').toBe(row.bit);
      expect(scored.guess, 'the submitted guess is retained').toBe(row.guess);
      expect(scored.won, 'the checker truth table uses the current committed bit').toBe(row.expected);
    }
  });

  it('fresh trials consume the scheduled challenge bits independently', () => {
    const schedule: Bit[] = [1, 0, 0, 1, 0, 1, 1, 0];
    const actual = schedule.map((bit) => createRealRandomGame('leaked-bit', {
      randomBytes: fixture('leaked-bit', bit),
    }).finish(0).bit);
    expect(actual, 'no challenge bit is fixed or carried into the next game').toEqual(schedule);
  });

  it('always-zero always-one and an orthogonal coin stream have exact null baseline counts', async () => {
    // Each pair (world, guess) occurs equally often in the fixed coin fixture.
    // This establishes the scoring baseline without a probabilistic CI gate.
    const worlds: readonly Bit[] = [0, 0, 1, 1];
    const coin: readonly Bit[] = [0, 1, 0, 1];
    for (const strategy of ['zero', 'one', 'coin'] as const) {
      const traces: RealRandomTrace[] = [];
      for (let trial = 0; trial < 64; trial++) {
        const bit = worlds[trial % 4]!;
        const guess: Bit = strategy === 'zero' ? 0 : strategy === 'one' ? 1 : coin[trial % 4]!;
        traces.push(await execute('leaked-bit', bit, async () => guess));
      }
      expect(countWins(traces), `${strategy} wins on the fixed balanced schedule`).toBe(32);
      expect(traces.filter((trace) => trace.bit === 0)).toHaveLength(32);
      expect(traces.filter((trace) => trace.bit === 1)).toHaveLength(32);
      expect(traces.every((trace) => trace.queries.length === 0)).toBe(true);
      expect(estimateAdvantage(countWins(traces), traces.length).estimate).toBe(0);
    }
  });

  it('fresh AES keys produce independent standard ciphertexts while each game retains its key', async () => {
    const plaintext = new Uint8Array(32);
    const actual: string[] = [];
    const expected: string[] = [];
    for (const keyByte of [7, 29, 83, 202]) {
      const game = createRealRandomGame('aes-ecb', {
        randomBytes: fixture('aes-ecb', 1, { key: keyByte }),
      });
      const first = await game.encrypt(plaintext);
      expect(await game.encrypt(plaintext), 'same key is retained inside a game').toEqual(first);
      actual.push(Buffer.from(first).toString('hex'));
      const independent = createCipheriv('aes-128-ecb', Buffer.alloc(16, keyByte), null);
      independent.setAutoPadding(false);
      expected.push(Buffer.concat([independent.update(plaintext), independent.final()]).toString('hex'));
      expect(game.finish(1).won).toBe(true);
    }
    expect(actual, 'each game uses its own scheduled AES key, checked with Node/OpenSSL').toEqual(expected);
    expect(new Set(actual).size).toBe(4);
  });

  it('fresh toy permutations retain known independent mappings inside each game', async () => {
    const alphabet = Array.from({ length: 16 }, (_, i) => i);
    // All-zero swap choices rotate [0..15] left; choosing j=i leaves it fixed.
    // These expectations are literal mappings, not a duplicate shuffle routine.
    const schedules = [Array(15).fill(0) as number[], Array.from({ length: 15 }, (_, i) => 15 - i)];
    const expected = [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0], alphabet];
    const actual: number[][] = [];
    for (let index = 0; index < schedules.length; index++) {
      const game = createRealRandomGame('toy-ecb', {
        randomBytes: fixture('toy-ecb', 1, { shuffle: schedules[index]! }),
      });
      actual.push([...await game.encrypt(alphabet)]);
      expect([...await game.encrypt([0, 0, 15])]).toEqual([expected[index]![0], expected[index]![0], expected[index]![15]]);
      game.finish(1);
    }
    expect(actual, 'a newly scheduled permutation replaces the previous trial permutation').toEqual(expected);
  });

  it('random world returns the scheduled fresh strings on repeated queries', async () => {
    const game = createRealRandomGame('aes-ecb', {
      randomBytes: fixture('aes-ecb', 0, { responses: [[0x82], [0x17], [0xe9]] }),
    });
    const actual: number[][] = [];
    for (let query = 0; query < 3; query++) actual.push([...await game.encrypt(new Uint8Array(32))]);
    expect(actual, 'the random world neither encrypts nor reuses an earlier random answer').toEqual([
      Array(32).fill(0x82), Array(32).fill(0x17), Array(32).fill(0xe9),
    ]);
    expect(game.finish(0).won).toBe(true);
  });

  it('toy responses preserve four-bit support and exact reference and inverse probabilities', async () => {
    const reference: RealRandomTrace[] = [];
    const inverse: RealRandomTrace[] = [];
    for (let left = 0; left < 16; left++) {
      for (let right = 0; right < 16; right++) {
        const responses = [[0x80 | left, 0xe0 | right]];
        const random = await execute('toy-ecb', 0, repeatedToyBlocks, { responses });
        expect(random.queries[0]!.output, 'each array element represents exactly one four-bit block').toEqual([left, right]);
        reference.push(random, await execute('toy-ecb', 1, repeatedToyBlocks, { responses }));
        inverse.push(await execute('toy-ecb', 0, async (oracle) => (1 - await repeatedToyBlocks(oracle)) as Bit, { responses }));
        inverse.push(await execute('toy-ecb', 1, async (oracle) => (1 - await repeatedToyBlocks(oracle)) as Bit, { responses }));
      }
    }
    expect(countWins(reference)).toBe(496);
    expect(countWins(inverse)).toBe(16);
    expect(estimateAdvantage(countWins(reference), 512).estimate).toBe(15 / 16);
    expect(estimateAdvantage(countWins(inverse), 512).estimate).toBe(-15 / 16);
  });

  it('one-query exposed-bit reference and inverse match exhaustive byte probabilities', async () => {
    const reference: RealRandomTrace[] = [];
    const inverse: RealRandomTrace[] = [];
    for (let response = 0; response < 256; response++) {
      for (const bit of [0, 1] as const) {
        const options = { responses: [[response]], key: 171 };
        reference.push(await execute('leaked-bit', bit, exposedLowBit, options));
        inverse.push(await execute('leaked-bit', bit, async (oracle) => (1 - await exposedLowBit(oracle)) as Bit, options));
      }
    }
    expect(countWins(reference)).toBe(384);
    expect(countWins(inverse)).toBe(128);
    expect(estimateAdvantage(countWins(reference), 512).estimate).toBe(1 / 2);
    expect(estimateAdvantage(countWins(inverse), 512).estimate).toBe(-1 / 2);
  });

  it('two-query XOR strategy has exact 511-over-512 success and a failing inverse', async () => {
    const reference: RealRandomTrace[] = [];
    const inverse: RealRandomTrace[] = [];
    // Condition on any first random byte. XOR by it is a bijection, so the
    // 256 second-byte differences exhaust the relevant uniform distribution.
    for (let difference = 0; difference < 256; difference++) {
      for (const bit of [0, 1] as const) {
        const options = { responses: [[73], [73 ^ difference]], key: difference };
        reference.push(await execute('leaked-bit', bit, xorTwoReplies, options));
        inverse.push(await execute('leaked-bit', bit, async (oracle) => (1 - await xorTwoReplies(oracle)) as Bit, options));
      }
    }
    expect(reference.every((trace) => trace.queries.length === 2)).toBe(true);
    expect(countWins(reference)).toBe(511);
    expect(countWins(inverse)).toBe(1);
    expect(estimateAdvantage(countWins(reference), 512).estimate).toBe(255 / 256);
  });

  it('eight-query low-bit strategy exhausts independent response parity patterns', async () => {
    const reference: RealRandomTrace[] = [];
    for (let pattern = 0; pattern < 256; pattern++) {
      const responses = Array.from({ length: 8 }, (_, query) => [0xa0 | ((pattern >> query) & 1)]);
      for (const bit of [0, 1] as const) {
        reference.push(await execute('leaked-bit', bit, eightLowBits, { responses, key: pattern }));
      }
    }
    expect(reference.every((trace) => trace.queries.length === 8)).toBe(true);
    expect(countWins(reference)).toBe(511);
    expect(estimateAdvantage(countWins(reference), 512).estimate).toBe(255 / 256);
  });

  it('conditional abstention produces explicit errors instead of scored missing guesses', async () => {
    let attempts = 0;
    let completed = 0;
    let errors = 0;
    let wins = 0;
    for (let response = 0; response < 256; response++) {
      for (const bit of [0, 1] as const) {
        attempts++;
        const game = createRealRandomGame('leaked-bit', {
          randomBytes: fixture('leaked-bit', bit, { responses: [[response]] }),
        });
        const observed = await game.encrypt([0]);
        if ((observed[0]! & 1) === 0) {
          expect(() => game.finish(undefined), 'abstention is an error, never a guess').toThrow('number 0 or 1');
          errors++;
        } else {
          wins += Number(game.finish(0).won);
          completed++;
        }
      }
    }
    expect({ attempts, completed, errors, wins }).toEqual({ attempts: 512, completed: 128, errors: 384, wins: 128 });
    expect(attempts).toBe(completed + errors);
    // 128/128 is a selected-sample description, not an admissible batch
    // estimate. The browser gate separately requires abort-on-first-error,
    // retained accounting, and no confidence interval for such a run.
  });

  it('fixed null fixtures validate Wilson arithmetic without demanding universal coverage', () => {
    const balanced = estimateAdvantage(32, 64);
    expect(balanced.estimate).toBe(0);
    const z = 1.959963984540054;
    const radius = z / Math.sqrt(64 + z * z);
    expect(balanced.low).toBeCloseTo(-radius, 12);
    expect(balanced.high).toBeCloseTo(radius, 12);
    // A valid 95% interval can miss the true null value on some samples. A
    // deterministic extreme fixture makes that fact testable and prevents
    // changing the estimator to force zero inside every interval.
    const extreme = estimateAdvantage(64, 64);
    expect(extreme.low).toBeGreaterThan(0);
    expect(extreme.high).toBe(1);
  });

  it('null control exposes identical values shapes and entropy work in both worlds', async () => {
    for (const exercise of ['aes-ecb', 'toy-ecb', 'leaked-bit'] as const) {
      const transcripts: unknown[] = [];
      const work: number[][] = [];
      const message = new Uint8Array(exercise === 'aes-ecb' ? 32 : exercise === 'toy-ecb' ? 2 : 1);
      for (const bit of [0, 1] as const) {
        const draws: number[] = [];
        // The control samples both candidate replies on each query. Couple
        // those two draws in this fixture to compare the same observations;
        // production uses independent WebCrypto draws for each candidate.
        const scheduled = fixture(exercise, bit, { responses: [[0x62, 0x25], [0x62, 0x25], [0xad, 0xb1], [0xad, 0xb1]] });
        const game = createNullControlGame(exercise, {
          randomBytes: (length) => { draws.push(length); return scheduled(length); },
        });
        const first = await game.encrypt(message);
        const second = await game.encrypt(message);
        transcripts.push({
          first: [...first], second: [...second],
          firstLength: first.length, secondLength: second.length,
          firstConstructor: first.constructor.name, secondConstructor: second.constructor.name,
          firstTypedArray: first instanceof Uint8Array, secondTypedArray: second instanceof Uint8Array,
          firstArray: Array.isArray(first), secondArray: Array.isArray(second),
          equal: first.every((byte, index) => byte === second[index]),
        });
        work.push(draws);
        game.finish(0);
      }
      expect(transcripts[0], `${exercise} null transcript does not disclose the hidden bit`).toEqual(transcripts[1]);
      expect(work[0], `${exercise} both worlds do the same prescribed entropy work`).toEqual(work[1]);
    }
  });

  it('null control diagnostics and follow-up failures do not disclose the hidden bit', async () => {
    for (const exercise of ['aes-ecb', 'toy-ecb', 'leaked-bit'] as const) {
      const diagnostics: string[][] = [];
      for (const bit of [0, 1] as const) {
        const game = createNullControlGame(exercise, { randomBytes: fixture(exercise, bit) });
        const seen: string[] = [];
        for (const input of [[-1], new Uint8Array(exercise === 'aes-ecb' ? 16 : 1)]) {
          try { await game.encrypt(input); seen.push('UNEXPECTED_SUCCESS'); }
          catch (error) { seen.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error)); }
        }
        try { game.finish(0); seen.push('UNEXPECTED_SCORE'); }
        catch (error) { seen.push(error instanceof Error ? `${error.name}: ${error.message}` : String(error)); }
        diagnostics.push(seen);
      }
      expect(diagnostics[0]).toEqual(diagnostics[1]);
      expect(diagnostics[0]!.some((message) => message.startsWith('UNEXPECTED'))).toBe(false);
    }
  });

  it('null control distinct candidate streams have the same exhaustive byte law', async () => {
    const distributions = [new Array<number>(256).fill(0), new Array<number>(256).fill(0)];
    let wins = 0;
    for (let value = 0; value < 256; value++) {
      for (const bit of [0, 1] as const) {
        // The candidates differ on every trial; both mappings are bijections
        // of all bytes. Identical laws do not require identical sample values.
        const game = createNullControlGame('leaked-bit', {
          randomBytes: fixture('leaked-bit', bit, { responses: [[value], [value ^ 0xa5]] }),
        });
        const answer = await game.encrypt([0]);
        distributions[bit]![answer[0]!]!++;
        wins += Number(game.finish((answer[0]! & 1) === 0 ? 1 : 0).won);
      }
    }
    expect(distributions[0]).toEqual(Array(256).fill(1));
    expect(distributions[1]).toEqual(distributions[0]);
    expect(wins).toBe(256);
  });

  it('null and ordinary games perform the same AES-ECB encryption invocations in both worlds', async () => {
    const called = vi.mocked(aes.ecb);
    try {
      const calls: { games: string; bit: Bit; encryptionLengths: number[] }[] = [];
      for (const [games, makeGame] of [['ordinary', createRealRandomGame], ['null', createNullControlGame]] as const) {
        for (const bit of [0, 1] as const) {
          called.mockClear();
          const game = makeGame('aes-ecb', { randomBytes: fixture('aes-ecb', bit) });
          await game.encrypt(new Uint8Array(16));
          await game.encrypt(new Uint8Array(32));
          const encryptionLengths = called.mock.results.flatMap((result) => result.type === 'return'
            ? vi.mocked(result.value.encrypt).mock.calls.map(([input]) => input.length)
            : []);
          calls.push({ games, bit, encryptionLengths });
          game.finish(0);
        }
      }
      expect(calls).toEqual([
        { games: 'ordinary', bit: 0, encryptionLengths: [16, 32] },
        { games: 'ordinary', bit: 1, encryptionLengths: [16, 32] },
        { games: 'null', bit: 0, encryptionLengths: [16, 32] },
        { games: 'null', bit: 1, encryptionLengths: [16, 32] },
      ]);
      // This checks a concrete work invariant, not browser timing resistance.
    } finally { called.mockClear(); }
  });

  it('seeded independent null samples retain their fixed counts and uncertainty', async () => {
    const seed = 'hidden-bit-review-null-2026-12-07-v1';
    const stream = (name: string) => {
      let counter = 0;
      return (length: number): Uint8Array => {
        const out = new Uint8Array(length);
        for (let offset = 0; offset < length; offset += 32) {
          const block = createHash('sha256').update(`${seed}/${name}/${counter++}`).digest();
          out.set(block.subarray(0, Math.min(32, length - offset)), offset);
        }
        return out;
      };
    };
    const probes: { name: string; exercise: RealRandomExercise; attack: (coin: () => Bit) => Attack }[] = [
      { name: 'always-zero', exercise: 'leaked-bit', attack: () => async () => 0 },
      { name: 'always-one', exercise: 'leaked-bit', attack: () => async () => 1 },
      { name: 'independent-coin', exercise: 'leaked-bit', attack: (coin) => async () => coin() },
      { name: 'shape-and-repeat', exercise: 'leaked-bit', attack: () => async (oracle) => {
        const first = await oracle.encrypt([0]);
        const second = await oracle.encrypt([0]);
        return first instanceof Uint8Array && first.constructor === second.constructor && first.length === second.length && first[0] === second[0] ? 1 : 0;
      } },
      { name: 'toy-repeated-blocks', exercise: 'toy-ecb', attack: () => repeatedToyBlocks },
      { name: 'exposed-low-bit', exercise: 'leaked-bit', attack: () => exposedLowBit },
      { name: 'aes-repeated-blocks', exercise: 'aes-ecb', attack: () => async (oracle) => {
        const output = await oracle.encrypt(new Uint8Array(32));
        return output.subarray(0, 16).every((byte, index) => byte === output[index + 16]) ? 1 : 0;
      } },
    ];
    const summaries = [];
    for (const probe of probes) {
      const worlds = stream(`${probe.name}/worlds`);
      const entropy = stream(`${probe.name}/oracle`);
      const coins = stream(`${probe.name}/coins`);
      const attack = probe.attack(() => (coins(1)[0]! & 1) as Bit);
      let wins = 0;
      const confusion = [[0, 0], [0, 0]];
      for (let trial = 0; trial < 1_000; trial++) {
        const bit = (worlds(1)[0]! & 1) as Bit;
        let firstDraw = true;
        const game = createNullControlGame(probe.exercise, {
          randomBytes: (length) => {
            if (firstDraw) { firstDraw = false; return new Uint8Array(length).fill(bit); }
            return entropy(length);
          },
        });
        const guess = await attack({ encrypt: game.encrypt });
        const trace = game.finish(guess);
        confusion[bit]![guess]!++;
        wins += Number(trace.won);
      }
      const interval = estimateAdvantage(wins, 1_000);
      summaries.push({ name: probe.name, trials: 1_000, wins, confusion,
        advantage: Number(interval.estimate.toFixed(9)),
        low: Number(interval.low.toFixed(9)), high: Number(interval.high.toFixed(9)),
      });
    }
    // The seed is declared before observing results and is never retried to
    // obtain coverage. Expected counts below pin this particular regression
    // fixture; arbitrary independent 95% intervals need not contain zero.
    console.info('STUDENT_NULL_EVIDENCE', JSON.stringify({ seed, summaries }));
    expect(summaries).toEqual([
      { name: 'always-zero', trials: 1000, wins: 500, confusion: [[500, 0], [500, 0]], advantage: 0, low: -0.061860799, high: 0.061860799 },
      { name: 'always-one', trials: 1000, wins: 506, confusion: [[0, 494], [0, 506]], advantage: 0.012, low: -0.049902283, high: 0.073810441 },
      { name: 'independent-coin', trials: 1000, wins: 524, confusion: [[250, 228], [248, 274]], advantage: 0.048, low: -0.013973452, high: 0.109606083 },
      { name: 'shape-and-repeat', trials: 1000, wins: 484, confusion: [[482, 1], [515, 2]], advantage: -0.032, low: -0.093706783, high: 0.029951696 },
      { name: 'toy-repeated-blocks', trials: 1000, wins: 524, confusion: [[485, 34], [442, 39]], advantage: 0.048, low: -0.013973452, high: 0.109606083 },
      { name: 'exposed-low-bit', trials: 1000, wins: 519, confusion: [[265, 225], [256, 254]], advantage: 0.038, low: -0.023961707, high: 0.099670874 },
      { name: 'aes-repeated-blocks', trials: 1000, wins: 513, confusion: [[513, 0], [487, 0]], advantage: 0.026, low: -0.035939463, high: 0.087740471 },
    ]);
    for (const summary of summaries) {
      expect(summary.low, 'this specified fixture interval includes zero').toBeLessThan(0);
      expect(summary.high, 'this specified fixture interval includes zero').toBeGreaterThan(0);
    }
  });

  it('paired null-control baselines and response probes have exact zero advantage', async () => {
    const probes: Attack[] = [
      async () => 0,
      async () => 1,
      exposedLowBit,
      xorTwoReplies,
      eightLowBits,
      async (oracle) => {
        const first = await oracle.encrypt([0]);
        const second = await oracle.encrypt([0]);
        return first.constructor === second.constructor && first.length === second.length && first[0] === second[0] ? 1 : 0;
      },
    ];
    for (const attack of probes) {
      const scores: RealRandomTrace[] = [];
      for (let sample = 0; sample < 32; sample++) {
        const responses = Array.from({ length: 8 }, (_, query) => [(sample * 37 + query * 53) & 255]).flatMap((answer) => [answer, answer]);
        for (const bit of [0, 1] as const) {
          const game = createNullControlGame('leaked-bit', { randomBytes: fixture('leaked-bit', bit, { responses }) });
          scores.push(game.finish(await attack({ encrypt: game.encrypt })));
        }
      }
      expect(countWins(scores), 'paired identical transcripts force one correct guess per pair').toBe(32);
      expect(estimateAdvantage(countWins(scores), scores.length).estimate).toBe(0);
    }
  });
});

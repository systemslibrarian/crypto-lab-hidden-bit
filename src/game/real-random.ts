import { ecb } from '@noble/ciphers/aes.js';
import type { Bit } from './types';

export type RealRandomExercise = 'aes-ecb' | 'toy-ecb' | 'leaked-bit';
export const MAX_STUDENT_QUERIES = 8;
export const MAX_STUDENT_TRIALS = 1_000;

export interface RealRandomExerciseInfo {
  readonly id: RealRandomExercise;
  readonly label: string;
  readonly description: string;
  readonly inputHint: string;
  readonly referenceSuccess: string;
  readonly referenceAdvantage: string;
}

export const REAL_RANDOM_EXERCISES: readonly RealRandomExerciseInfo[] = [
  {
    id: 'aes-ecb',
    label: 'AES-ECB · 128-bit blocks',
    description: 'Real: AES-128-ECB with one secret key and no padding. Random: fresh uniform bytes of the same length on every query.',
    inputHint: 'Send 16–128 bytes, in multiples of 16. Each array value is an integer from 0 to 255. Two blocks need 32 bytes.',
    referenceSuccess: '1 − 2⁻¹²⁹',
    referenceAdvantage: '1 − 2⁻¹²⁸',
  },
  {
    id: 'toy-ecb',
    label: 'Toy ECB · 4-bit blocks',
    description: 'Real: apply one uniformly sampled secret permutation of 0–15 to each block. Random: fresh independent uniform 4-bit blocks on every query. This is a toy permutation, not reduced AES.',
    inputHint: 'Send 1–16 block values, each an integer from 0 to 15. Each array element encodes one 4-bit block, so [0, 0] is an 8-bit message.',
    referenceSuccess: '31/32 = 0.96875',
    referenceAdvantage: '15/16 = 0.9375',
  },
  {
    id: 'leaked-bit',
    label: 'Toy XOR · one exposed bit',
    description: 'Real: C = M XOR (K AND 254), using the same uniformly sampled one-byte key within a game. Its low plaintext bit is unchanged. Random: a fresh uniform byte on every query.',
    inputHint: 'Send exactly one byte: one integer from 0 to 255. The worked attack uses one query and tests only the low bit.',
    referenceSuccess: '3/4 = 0.75',
    referenceAdvantage: '1/2 = 0.5',
  },
];

export const STUDENT_STARTER = `async function attack(oracle) {
  // Return 1 for real encryption, or 0 for random output.
  // TODO: choose a message and inspect await oracle.encrypt(message).
  // This starter guesses without making an oracle query.
  return crypto.getRandomValues(new Uint8Array(1))[0] & 1;
}`;

export function workedAttack(exercise: RealRandomExercise): string {
  if (exercise === 'aes-ecb') {
    return `async function attack(oracle) {
  // One query: two identical 16-byte blocks.
  const ciphertext = await oracle.encrypt(new Uint8Array(32));
  const equal = ciphertext.slice(0, 16).every((value, i) => value === ciphertext[i + 16]);
  return equal ? 1 : 0;
}`;
  }
  if (exercise === 'toy-ecb') {
    return `async function attack(oracle) {
  // Each element is one 4-bit block, from 0 to 15.
  const ciphertext = await oracle.encrypt([0, 0]);
  return ciphertext[0] === ciphertext[1] ? 1 : 0;
}`;
  }
  if (exercise === 'leaked-bit') {
    return `async function attack(oracle) {
  // One-query strategy: test only the exposed low bit.
  const ciphertext = await oracle.encrypt([0]);
  return (ciphertext[0] & 1) === 0 ? 1 : 0;
}`;
  }
  throw new Error('Choose a listed real-vs-random-string exercise.');
}

export interface RealRandomQuery {
  readonly input: number[];
  readonly output: number[];
}

export interface RealRandomTrace {
  readonly bit: Bit;
  readonly guess: Bit;
  readonly won: boolean;
  readonly exercise: RealRandomExercise;
  readonly queries: RealRandomQuery[];
}

export interface RealRandomGame {
  encrypt(message: unknown): Promise<Uint8Array>;
  finish(guess: unknown): RealRandomTrace;
}

type EntropySource = (length: number) => Uint8Array;

function secureBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

function uniformBelow(bound: number, random: EntropySource): number {
  const ceiling = 256 - (256 % bound);
  // Rejection sampling avoids bias in Fisher–Yates. The production entropy
  // source is WebCrypto; the finite guard diagnoses a broken injected source.
  for (let attempt = 0; attempt < 256; attempt += 1) {
    const value = random(1)[0]!;
    if (value < ceiling) return value % bound;
  }
  throw new Error('The random source could not sample a toy permutation.');
}

function toyPermutation(random: EntropySource): Uint8Array {
  const permutation = Uint8Array.from({ length: 16 }, (_, i) => i);
  for (let i = permutation.length - 1; i > 0; i -= 1) {
    const j = uniformBelow(i + 1, random);
    [permutation[i], permutation[j]] = [permutation[j]!, permutation[i]!];
  }
  return permutation;
}

function validateMessage(exercise: RealRandomExercise, message: unknown): Uint8Array {
  if (!Array.isArray(message) && !(message instanceof Uint8Array)) {
    throw new Error('oracle.encrypt expects an array of integers or a Uint8Array.');
  }
  const maxValue = exercise === 'toy-ecb' ? 15 : 255;
  const maxLength = exercise === 'aes-ecb' ? 128 : exercise === 'toy-ecb' ? 16 : 1;
  if (message.length === 0 || message.length > maxLength) {
    throw new Error(`This exercise accepts from 1 to ${maxLength} input values.`);
  }
  if (exercise === 'aes-ecb' && message.length % 16 !== 0) {
    throw new Error('AES-ECB needs complete 16-byte blocks; this game uses no padding.');
  }
  // Inspect every index, including holes in sparse arrays, before byte coercion.
  for (let index = 0; index < message.length; index += 1) {
    const value: unknown = message[index];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > maxValue) {
      throw new Error(`Every input value must be an integer from 0 to ${maxValue}.`);
    }
  }
  return Uint8Array.from(message);
}

/**
 * A new call creates an independent game. The caller retains this object;
 * student code receives only a message bridge to encrypt, never this object,
 * the bit, the key, the entropy source, or finish.
 *
 * Injected entropy is solely for deterministic tests of the game definition.
 * The browser UI always uses the default WebCrypto source.
 */
export function createRealRandomGame(
  exercise: RealRandomExercise,
  options: { readonly randomBytes?: EntropySource } = {},
): RealRandomGame {
  return createGame(exercise, options, false);
}

/**
 * Diagnostic control for the test harness only. Both worlds return independent
 * uniform strings. It deliberately reuses the production validation, private
 * state, cipher work, query accounting and scoring path. No UI, URL parameter,
 * or student oracle can enable this control or replace the entropy source.
 * The unused export is removed from the application's production bundle.
 */
export function createNullControlGame(
  exercise: RealRandomExercise,
  options: { readonly randomBytes?: EntropySource } = {},
): RealRandomGame {
  return createGame(exercise, options, true);
}

function createGame(
  exercise: RealRandomExercise,
  options: { readonly randomBytes?: EntropySource },
  uniformReal: boolean,
): RealRandomGame {
  if (!REAL_RANDOM_EXERCISES.some((candidate) => candidate.id === exercise)) {
    throw new Error('Choose a listed real-vs-random-string exercise.');
  }
  const source = options.randomBytes ?? secureBytes;
  const random: EntropySource = (length) => {
    const bytes = source(length);
    if (!(bytes instanceof Uint8Array) || bytes.length !== length) {
      throw new Error('The random source returned an invalid byte string.');
    }
    return bytes.slice();
  };
  const bit = (random(1)[0]! & 1) as Bit;
  const key = random(exercise === 'aes-ecb' ? 16 : 1);
  const permutation = exercise === 'toy-ecb' ? toyPermutation(random) : undefined;
  const queries: RealRandomQuery[] = [];
  let finished = false;
  let failure: Error | undefined;

  return {
    async encrypt(message: unknown): Promise<Uint8Array> {
      if (finished) throw new Error('This game has ended. Start a fresh game for another query.');
      if (failure) throw failure;
      try {
        if (queries.length >= MAX_STUDENT_QUERIES) {
          throw new Error(`Query limit exceeded: at most ${MAX_STUDENT_QUERIES} queries per game.`);
        }
        const input = validateMessage(exercise, message);
        let real: Uint8Array;
        if (exercise === 'aes-ecb') {
          real = ecb(key, { disablePadding: true }).encrypt(input);
        } else if (exercise === 'toy-ecb') {
          real = Uint8Array.from(input, (value) => permutation![value]!);
        } else {
          real = Uint8Array.of(input[0]! ^ (key[0]! & 254));
        }
        const fake = random(input.length);
        if (exercise === 'toy-ecb') {
          for (let i = 0; i < fake.length; i += 1) fake[i] = fake[i]! & 15;
        }
        if (uniformReal) {
          // The real construction was still evaluated above. This diagnostic
          // replaces only its returned bytes, identically for both hidden bits.
          real = random(input.length);
          if (exercise === 'toy-ecb') {
            for (let i = 0; i < real.length; i += 1) real[i] = real[i]! & 15;
          }
        }
        // Do the same cipher and entropy work in both worlds. Only the final
        // answer selection depends on b; no timing-resistance claim is made.
        const output = bit === 1 ? real : fake;
        queries.push({ input: Array.from(input), output: Array.from(output) });
        return output.slice();
      } catch (cause) {
        failure = cause instanceof Error ? cause : new Error('The oracle could not process this query.');
        throw failure;
      }
    },
    finish(guess: unknown): RealRandomTrace {
      if (finished) throw new Error('This game has already been scored.');
      finished = true;
      if (failure) throw failure;
      if (guess !== 0 && guess !== 1) throw new Error('Your attack must return the number 0 or 1.');
      return {
        bit,
        guess,
        won: guess === bit,
        exercise,
        queries: queries.map(({ input, output }) => ({ input: [...input], output: [...output] })),
      };
    },
  };
}

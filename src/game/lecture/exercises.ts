import { FF1 } from '@noble/ciphers/ff1.js';
import { createBudgetedGame, readBytes, readGuess, readRecord, type KitJudgement, type KitMethod } from '../../experiments/game-kit';
import type { StudentExercise, StudentExerciseCard, StudentGame } from '../../experiments/types';
import { LECTURE_CREDIT, PUBLIC_PI_KEY_HEX } from './credit';
import { dcmFreshEncrypt, dcmV1Encrypt, dcmV2Encrypt, gfInv, gfMul, mulT } from './dcm';
import * as D from './diagrams';
import { HINTS } from './hints';
import {
  aesDecrypt, aesEncrypt, bytesEqual, cbcRandomIv, complementBytes, concatBytes, desEncrypt, hexOf,
  hmacSha256, N, randomBytes, sha256, splitBlocks, xorBytes,
} from './primitives';
import { withReading } from './reading';
import { LECTURE_SOLUTIONS } from './solutions';

/**
 * Lecture-note exercises for Hidden Bit (H1–H15).
 *
 * `weak` is the construction the page ships. `sound` swaps in a sound
 * construction behind the same oracle interface; it exists so tests can show
 * that the same reference attack measures about zero against it. Nothing in
 * the page can select `sound`. The worked solutions (solutions.ts) ship in the
 * page on purpose, behind "Show solution".
 */
export type LectureVariant = 'weak' | 'sound';
export type CollisionAnswer = { readonly x1: Uint8Array; readonly x2: Uint8Array };
export type LectureAnswer = 0 | 1 | CollisionAnswer;

const PI_KEY = Uint8Array.from(PUBLIC_PI_KEY_HEX.match(/../g)!, (pair) => Number.parseInt(pair, 16));
const pi = (x: Uint8Array): Uint8Array => aesEncrypt(PI_KEY, x);
const piInverse = (y: Uint8Array): Uint8Array => aesDecrypt(PI_KEY, y);

const HELPERS = 'Helpers in scope: hex, bytes, xor, blocks, concat, equal, complement.';

// ─── distinguishing games ──────────────────────────────────────────────────

/** Lazily sampled random function: fresh output for a new input, the same output for a repeat. */
function lazyRandomFunction(outputLength: (input: Uint8Array) => number): (input: Uint8Array) => Uint8Array {
  const table = new Map<string, Uint8Array>();
  return (input) => {
    const key = `${input.length}:${hexOf(input)}`;
    if (!table.has(key)) table.set(key, randomBytes(outputLength(input)));
    return table.get(key)!.slice();
  };
}

interface Worlds {
  /** The counted method's name and its real-world implementation. */
  readonly method: string;
  readonly parse: (argument: unknown) => Uint8Array | readonly Uint8Array[];
  readonly real: (input: never) => Promise<Uint8Array> | Uint8Array;
  /** The random world's answer. It receives the real answer only to read its length. */
  readonly random: (input: never, realLength: number) => Uint8Array;
  readonly extra?: Readonly<Record<string, KitMethod>>;
}

function distinguishingGame(budget: number, worlds: (bit: 0 | 1) => Worlds, kind: 'prf' | 'ror' | 'lr'): StudentGame<0 | 1> {
  const bit = (randomBytes(1)[0]! & 1) as 0 | 1;
  // Only the LR world reads the bit (to pick a message); it stays in this closure.
  const w = worlds(bit);
  const counted: KitMethod = {
    counted: true,
    run: async (argument) => {
      const input = w.parse(argument) as never;
      const real = await w.real(input);
      // LR: both worlds are real encryptions; the bit selects the message inside `real`.
      if (kind === 'lr' || bit === 1) return real;
      return w.random(input, real.length);
    },
  };
  return createBudgetedGame<0 | 1>({
    methods: { [w.method]: counted, ...w.extra },
    budget,
    parseResult: readGuess,
    judge: (guess): KitJudgement => {
      const world = kind === 'lr' ? (bit === 1 ? 'right message M1 was encrypted' : 'left message M0 was encrypted')
        : bit === 1 ? 'real construction' : kind === 'prf' ? 'random function' : 'random strings';
      return {
        won: guess === bit,
        title: guess === bit ? 'GUESS MATCHED THE WORLD' : 'GUESS DID NOT MATCH',
        detail: `The program returned ${guess}; the hidden bit was ${bit} (${world}).`,
        distinguishing: { bit, guess },
        record: { bit, guess, won: guess === bit },
      };
    },
  });
}

/** PRF game: real F_K versus a lazily sampled random function with the same output length. */
function prfGame(budget: number, setup: () => { f: (m: Uint8Array) => Promise<Uint8Array> | Uint8Array; inputRule: Parameters<typeof readBytes>[2]; extra?: Record<string, KitMethod> }): StudentGame<0 | 1> {
  return distinguishingGame(budget, () => {
    const s = setup();
    let lazy: ((input: Uint8Array) => Uint8Array) | undefined;
    return {
      method: 'f',
      parse: (argument) => readBytes(argument, 'oracle.f(M)', s.inputRule),
      real: s.f as never,
      random: ((input: Uint8Array, length: number) => {
        lazy ??= lazyRandomFunction(() => length);
        return lazy(input);
      }) as never,
      extra: s.extra,
    };
  }, 'prf');
}

const publicPermutationOracles: Record<string, KitMethod> = {
  pi: { counted: false, run: (argument) => pi(readBytes(argument, 'oracle.pi(x)', { exact: N })) },
  piInverse: { counted: false, run: (argument) => piInverse(readBytes(argument, 'oracle.piInverse(y)', { exact: N })) },
};

/** A two-round (weak) or four-round (sound) Feistel network on 64-bit halves with round functions from AES-128. */
export function feistel(keys: readonly Uint8Array[], block: Uint8Array): Uint8Array {
  let left: Uint8Array = block.slice(0, 8);
  let right: Uint8Array = block.slice(8, 16);
  for (const key of keys) {
    const round = aesEncrypt(key, concatBytes(right, new Uint8Array(8))).slice(0, 8);
    [left, right] = [right, xorBytes(left, round)];
  }
  return concatBytes(left, right);
}

// ─── H6: FF1 on a small domain, as a PRF ──────────────────────────────────

/** H6 domain: 6-digit decimal strings, read as whole numbers 0..999,999. */
export const FF1_DIGITS = 6;
export const FF1_DOMAIN = 10 ** FF1_DIGITS;
/** H6 query budget, counted per input across batched calls. */
export const FF1_QUERIES = 2000;
/**
 * H6 call limit. The shared Python runner stops a game at its 1,025th oracle
 * call with a message about an invalid request, so this game sets its own,
 * lower limit with a plain message. The kit (python/labkit/hidden_bit.py) has the same.
 */
export const FF1_CALLS = 1000;
/** The sound control keeps the same inputs and maps them through FF1 on 15 digits. */
const FF1_SOUND_DIGITS = 15;

/**
 * Exact probability that q distinct inputs to a uniformly random function on
 * n points produce at least one output collision: 1 − ∏_{i=1}^{q−1} (1 − i/n).
 * The no-collision distinguisher's advantage against a permutation equals it.
 */
export function birthdayCollisionProbability(q: number, n: number): number {
  let none = 1;
  for (let i = 1; i < q; i += 1) none *= 1 - i / n;
  return 1 - none;
}

const toDigits = (value: number, digits: number): number[] => {
  const out = new Array<number>(digits);
  let rest = value;
  for (let index = digits - 1; index >= 0; index -= 1) { out[index] = rest % 10; rest = Math.floor(rest / 10); }
  return out;
};
const fromDigits = (digits: readonly number[]): number => digits.reduce((total, digit) => total * 10 + digit, 0);

/** Uniform whole number in [0, range), range ≤ 2^50, by rejection sampling. */
function uniformBelow(range: number): number {
  const space = 2 ** 50;
  const ceiling = space - (space % range);
  const words = new Uint32Array(2);
  for (;;) {
    crypto.getRandomValues(words);
    const value = (words[0]! & 0x3ffff) * 2 ** 32 + words[1]!;
    if (value < ceiling) return value % range;
  }
}

function readDigitList(argument: unknown): number[] {
  if (!Array.isArray(argument)) {
    throw new Error('oracle.f(list) needs an array of whole numbers, for example oracle.f([0, 1, 2]). A single number must be wrapped: oracle.f([x]).');
  }
  if (argument.length === 0) throw new Error('oracle.f(list): the list is empty. Send at least one number.');
  argument.forEach((item: unknown, index) => {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item >= FF1_DOMAIN) {
      throw new Error(`oracle.f(list): item ${index} is ${typeof item === 'number' ? item : typeof item}. Every input must be a whole number from 0 to ${FF1_DOMAIN - 1}.`);
    }
  });
  return argument as number[];
}

/**
 * H6 game. `forcedBit` exists for unit tests that must look at one world;
 * the exercise itself always draws the bit here, inside the host.
 * The random world's table is filled as inputs arrive and kept for the whole
 * game, so a repeated input (in one batch or across batches) gets the same output.
 * Both worlds compute FF1 and the table value for every input and only then
 * pick one: if only the real world ran FF1, a program could tell the worlds
 * apart by how long a batch of 2,000 inputs takes, without the birthday idea.
 */
export function ff1BirthdayGame(variant: LectureVariant, forcedBit?: 0 | 1): StudentGame<0 | 1> {
  const bit = forcedBit ?? ((randomBytes(1)[0]! & 1) as 0 | 1);
  const digits = variant === 'weak' ? FF1_DIGITS : FF1_SOUND_DIGITS;
  const range = 10 ** digits;
  const cipher = FF1(10, randomBytes(16));
  const table = new Map<number, number>();
  let calls = 0;
  const real = (x: number): number => fromDigits(cipher.encrypt(toDigits(x, digits)));
  const random = (x: number): number => {
    if (!table.has(x)) table.set(x, uniformBelow(range));
    return table.get(x)!;
  };
  return createBudgetedGame<0 | 1>({
    methods: {
      f: {
        counted: true,
        cost: (argument) => (Array.isArray(argument) ? argument.length : 1),
        run: (argument) => {
          calls += 1;
          if (calls > FF1_CALLS) throw new Error(`Too many calls: this game allows at most ${FF1_CALLS} calls to oracle.f. Put many inputs in one call, for example oracle.f([x1, x2, x3]).`);
          return readDigitList(argument).map((x) => {
            // The same work in both worlds; only the returned value depends on the bit.
            const fromCipher = real(x);
            const fromTable = random(x);
            return bit === 1 ? fromCipher : fromTable;
          });
        },
      },
    },
    budget: FF1_QUERIES,
    parseResult: readGuess,
    judge: (guess): KitJudgement => ({
      won: guess === bit,
      title: guess === bit ? 'GUESS MATCHED THE WORLD' : 'GUESS DID NOT MATCH',
      detail: `The program returned ${guess}; the hidden bit was ${bit} (${bit === 1 ? 'real construction' : 'random function'}).`,
      distinguishing: { bit, guess },
      record: { bit, guess, won: guess === bit },
    }),
  });
}

const FF1_ADVANTAGE = birthdayCollisionProbability(FF1_QUERIES, FF1_DOMAIN);

// ─── encryption games ──────────────────────────────────────────────────────

function xorChainEncrypt(key: Uint8Array, message: Uint8Array): Uint8Array {
  let previous: Uint8Array = randomBytes(N);
  const out = [previous];
  for (const block of splitBlocks(message)) {
    previous = xorBytes(aesEncrypt(key, block), previous);
    out.push(previous);
  }
  return concatBytes(...out);
}

// ─── collision games ───────────────────────────────────────────────────────

interface CollisionSetup {
  readonly hash: (input: Uint8Array) => Promise<Uint8Array> | Uint8Array;
  readonly inputRule: Parameters<typeof readBytes>[2];
  readonly inputName: string;
  readonly tools: Record<string, KitMethod>;
}

function readCollision(raw: unknown, rule: Parameters<typeof readBytes>[2]): CollisionAnswer {
  const record = readRecord(raw, ['x1', 'x2']);
  return { x1: readBytes(record.x1, 'x1', rule), x2: readBytes(record.x2, 'x2', rule) };
}

function collisionGame(setup: CollisionSetup): StudentGame<CollisionAnswer> {
  return createBudgetedGame<CollisionAnswer>({
    methods: setup.tools,
    budget: 0,
    publicLimit: 64,
    parseResult: (raw) => readCollision(raw, setup.inputRule),
    judge: async ({ x1, x2 }) => {
      const same = bytesEqual(x1, x2);
      const [h1, h2] = same ? [new Uint8Array(), new Uint8Array()] : [await setup.hash(x1), await setup.hash(x2)];
      const won = !same && bytesEqual(h1, h2);
      return {
        won,
        title: same ? 'X1 = X2 IS NOT A COLLISION' : won ? 'COLLISION FOUND' : 'NO COLLISION',
        detail: same
          ? 'The two inputs are identical. A collision needs two different inputs with the same hash, so this submission is rejected.'
          : `H(x1) = ${hexOf(h1)}; H(x2) = ${hexOf(h2)}. ${won ? 'The inputs differ and their hashes are equal.' : 'The hashes differ.'}`,
        record: { x1: x1.slice(), x2: x2.slice(), identical: same, won },
      };
    },
  });
}

function mdHash(compress: (block: Uint8Array, chain: Uint8Array) => Uint8Array, message: Uint8Array): Uint8Array {
  let chain: Uint8Array = new Uint8Array(N);
  for (const block of splitBlocks(message)) chain = compress(block, chain);
  return chain;
}

const daviesMeyer = (x: Uint8Array, v: Uint8Array): Uint8Array => xorBytes(aesEncrypt(x, v), v);
const DM_ZERO = daviesMeyer(new Uint8Array(N), new Uint8Array(N));
/** The teaching compression function with a planted fixed point: h(0^b ‖ 0^n) = 0^n. */
export const plantedCompress = (x: Uint8Array, v: Uint8Array): Uint8Array => xorBytes(daviesMeyer(x, v), DM_ZERO);

const messageRule = { multipleOf: N, min: N, max: 8 * N } as const;
const dcmRule = { multipleOf: N, min: N, max: 6 * N } as const;
/** The public Security Parameter Index in the Variant 2 exercises. */
export const DCM_SPI = 0x00001001;

/** Free public GF(2^128) tools for the Variant 2 exercises: no secret, no budget. */
const gfTools: Record<string, KitMethod> = {
  mulT: { counted: false, run: (argument) => mulT(readBytes(argument, 'oracle.mulT(x)', { exact: N })) },
  gfMul: { counted: false, run: (argument) => {
    if (!Array.isArray(argument) || argument.length !== 2) throw new Error('oracle.gfMul needs two blocks: call oracle.gfMul(a, b).');
    return gfMul(readBytes(argument[0], 'a', { exact: N }), readBytes(argument[1], 'b', { exact: N }));
  } },
  gfInv: { counted: false, run: (argument) => gfInv(readBytes(argument, 'oracle.gfInv(a)', { exact: N })) },
};

// ─── starters ──────────────────────────────────────────────────────────────

const prfStarter = (calls: number, inputComment: string, extra = ''): string => `async function attack(oracle) {
  // Real world: oracle.f(M) is the construction on the card. Random world: a random function.
  // You may call oracle.f at most ${calls} time${calls === 1 ? '' : 's'}. ${inputComment}${extra}
  // ${HELPERS}
  const M = bytes(16);              // choose your input(s)
  // const Y = await oracle.f(M);
  // TODO: test a property the real construction always has but a random function rarely does.
  return 0;                         // return 1 for "real", 0 for "random"
}`;

const encStarter = (method: string, calls: number, note: string): string => `async function attack(oracle) {
  // ${note}
  // You may call oracle.${method} at most ${calls} time${calls === 1 ? '' : 's'}.
  // ${HELPERS}
  const M = bytes(32);              // whole 16-byte blocks; choose your message
  // const C = await oracle.${method}(${method === 'lr' ? 'M0, M1' : 'M'});
  // const [c0, c1, c2] = blocks(C);
  // TODO: find a relation between the blocks that only the real scheme produces.
  return 0;                         // ${method === 'lr' ? 'return 1 if M1 was encrypted, 0 if M0' : 'return 1 for "real", 0 for "random"'}
}`;

const PY_HELPERS = 'Helpers in scope: xor, blocks, concat, equal, complement, fill.';
/** JavaScript comment lines in an `extra` hint, rewritten as Python comments. */
const pyExtra = (extra: string): string => extra.replace(/\n {2}\/\/ /g, '\n    # ');

const pyPrfStarter = (calls: number, inputComment: string, extra = ''): string => `def adversary(oracle) -> int:
    # Real world: oracle.f(M) is the construction on the card. Random world: a random function.
    # You may call oracle.f at most ${calls} time${calls === 1 ? '' : 's'}. ${inputComment}${pyExtra(extra)}
    # ${PY_HELPERS}
    M = bytes(16)  # choose your input(s)
    # Y = oracle.f(M)
    # TODO: test a property the real construction always has but a random function rarely does.
    return 0  # return 1 for "real", 0 for "random"
`;

const pyEncStarter = (method: string, calls: number, note: string): string => `def adversary(oracle) -> int:
    # ${note}
    # You may call oracle.${method} at most ${calls} time${calls === 1 ? '' : 's'}.
    # ${PY_HELPERS}
    M = bytes(32)  # whole 16-byte blocks; choose your message
    # C = oracle.${method}(${method === 'lr' ? 'M0, M1' : 'M'})
    # c0, c1, c2 = blocks(C)
    # TODO: find a relation between the blocks that only the real scheme produces.
    return 0  # ${method === 'lr' ? 'return 1 if M1 was encrypted, 0 if M0' : 'return 1 for "real", 0 for "random"'}
`;

const pyCollisionStarter = (tools: string, shape: string): string => `def attack(oracle) -> dict[str, bytes]:
    # No secret here: find two DIFFERENT inputs with the same hash.
    # Public tools (no budget, at most 64 calls): ${tools}
    # ${PY_HELPERS}
    x1 = ${shape}
    x2 = ${shape}
    # TODO: build x2 from x1 so that H(x1) == H(x2) but x1 != x2.
    return {"x1": x1, "x2": x2}
`;

const collisionStarter = (tools: string, shape: string): string => `async function attack(oracle) {
  // No secret here: find two DIFFERENT inputs with the same hash.
  // Public tools (no budget, at most 64 calls): ${tools}
  // ${HELPERS}
  const x1 = ${shape};
  const x2 = ${shape};
  // TODO: build x2 from x1 so that H(x1) = H(x2) but x1 is not equal to x2.
  return { x1, x2 };
}`;

// ─── the exercises ─────────────────────────────────────────────────────────

const prfGameText = 'PRF game. A fresh key and a fair hidden bit start each game. Real (bit 1): oracle.f returns F_K(M). Random (bit 0): a lazily sampled random function with the same output length: a new uniform value for a new M, the same value if M is repeated. Return 1 for real, 0 for random.';
const rorGameText = 'Real-or-random encryption game. A fresh key and a fair hidden bit start each game. Real (bit 1): the oracle returns the scheme’s ciphertext. Random (bit 0): a fresh uniform string of exactly the real ciphertext’s length, on every call. Return 1 for real, 0 for random.';
const collisionGameText = 'Collision game. There is no secret and no hidden bit. Return two inputs x1 and x2 with x1 ≠ x2. You win if H(x1) = H(x2). An identical pair is rejected as a loss.';
const advLine = (adv: string, success: string): string => `Target for a correct attack within the budget: advantage ${adv} (success probability ${success}). Derive your own program's value before running; the lab reports advantage = 2 · success − 1.`;

interface LectureDefinition {
  readonly id: string;
  readonly ref: string; // H-number, for the README and tests
  readonly label: string;
  readonly group: string;
  readonly metric: StudentExercise<LectureAnswer>['metric'];
  readonly description: string;
  readonly inputHint: string;
  readonly apiHint: string;
  readonly card: StudentExerciseCard;
  readonly starter: string;
  readonly pythonStarter: string;
  readonly create: (variant: LectureVariant) => StudentGame<0 | 1> | StudentGame<CollisionAnswer>;
}

const card = (fields: Omit<StudentExerciseCard, 'credit'>): StudentExerciseCard => ({ ...fields, credit: LECTURE_CREDIT });

// The menu lists the lecture-note games in H-number order, grouped by topic:
// PRF games H1–H6, encryption games H7–H9, collision games H10–H13, then the
// two Dual Counter Mode encryption games H14–H15, the most involved, last.
// The workspace builds one menu section per group label in order of first
// appearance, so H14–H15 need their own label to come after H10–H13.
const PRF_GROUP = 'Lecture notes · PRF games';
const ENC_GROUP = 'Lecture notes · encryption games';
const CR_GROUP = 'Lecture notes · collision games';
const DCM_GROUP = 'Lecture notes · encryption games: Dual Counter Mode';

export const LECTURE_DEFINITIONS: readonly LectureDefinition[] = [
  {
    id: 'prf-xor-key', ref: 'H1', group: PRF_GROUP, metric: { kind: 'distinguishing' },
    label: 'H1 · F_K(M) = M ⊕ K',
    description: 'A one-line function keyed with a fresh 128-bit K. Is it a PRF?',
    inputHint: 'oracle.f(M): M is exactly 16 bytes. Responses are 16 bytes.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.f(M) with a 16-byte M.',
    card: card({ construction: 'F_K(M) = M ⊕ K, n = 128, K uniform per game.', diagram: D.xorKeyDiagram, game: prfGameText, budget: '2 calls to oracle.f.', predict: advLine('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹') }),
    starter: prfStarter(2, 'M must be exactly 16 bytes.'),
    pythonStarter: pyPrfStarter(2, 'M must be exactly 16 bytes.'),
    create: (variant) => prfGame(2, () => {
      const key = randomBytes(N);
      return { inputRule: { exact: N }, f: (m) => (variant === 'weak' ? xorBytes(m, key) : aesEncrypt(key, m)) };
    }),
  },
  {
    id: 'prf-public-perm', ref: 'H2', group: PRF_GROUP, metric: { kind: 'distinguishing' },
    label: 'H2 · F_K(M) = π(M ⊕ K), π public',
    description: `Whitening a public permutation with a secret key. π is AES-128 under the PUBLIC key ${PUBLIC_PI_KEY_HEX}; oracle.pi and oracle.piInverse compute it for anyone and do not count toward the budget.`,
    inputHint: 'oracle.f(M), oracle.pi(x) and oracle.piInverse(y) each take exactly 16 bytes and return 16 bytes.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.f(M) at most twice. The public tools await oracle.pi(x) and await oracle.piInverse(y) are free.',
    card: card({ construction: `F_K(M) = π(M ⊕ K), where π = AES-128 under the public key ${PUBLIC_PI_KEY_HEX}. π and π⁻¹ are public; K is a fresh secret 128-bit key.`, diagram: D.publicPermDiagram, game: prfGameText, budget: '2 calls to oracle.f. oracle.pi and oracle.piInverse are public tools (up to 256 calls) and do not count.', predict: advLine('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹') }),
    starter: prfStarter(2, 'M must be exactly 16 bytes.', '\n  // Public and free: await oracle.pi(x), await oracle.piInverse(y).'),
    pythonStarter: pyPrfStarter(2, 'M must be exactly 16 bytes.', '\n  // Public and free: oracle.pi(x), oracle.piInverse(y).'),
    create: (variant) => prfGame(2, () => {
      const key = randomBytes(N);
      return { inputRule: { exact: N }, extra: publicPermutationOracles, f: (m) => (variant === 'weak' ? pi(xorBytes(m, key)) : aesEncrypt(key, m)) };
    }),
  },
  {
    id: 'prf-complement-pair', ref: 'H3', group: PRF_GROUP, metric: { kind: 'distinguishing' },
    label: 'H3 · F_K(M) = E_K(M) ‖ E_K(M̄)',
    description: 'Doubling the output of AES by also encrypting the bitwise complement M̄ of the input.',
    inputHint: 'oracle.f(M): M is exactly 16 bytes. Responses are 32 bytes.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.f(M) with a 16-byte M; split the 32-byte answer with blocks(Y).',
    card: card({ construction: 'F_K(M) = E_K(M) ‖ E_K(M̄), with E = AES-128 and M̄ the bitwise complement of M. 128-bit input, 256-bit output.', diagram: D.complementPairDiagram, game: prfGameText, budget: '2 calls to oracle.f.', predict: advLine('1 − 2⁻²⁵⁶', '1 − 2⁻²⁵⁷') }),
    starter: prfStarter(2, 'M is 16 bytes; each answer is 32 bytes.'),
    pythonStarter: pyPrfStarter(2, 'M is 16 bytes; each answer is 32 bytes.'),
    create: (variant) => prfGame(2, () => {
      const key = randomBytes(N);
      const macKey = randomBytes(32);
      return { inputRule: { exact: N }, f: (m) => (variant === 'weak' ? concatBytes(aesEncrypt(key, m), aesEncrypt(key, complementBytes(m))) : hmacSha256(macKey, m)) };
    }),
  },
  {
    id: 'prf-feistel-2', ref: 'H4', group: PRF_GROUP, metric: { kind: 'distinguishing' },
    label: 'H4 · Two-round Feistel network',
    description: 'A Feistel network with only two rounds, on a 128-bit block split into 64-bit halves (L, R).',
    inputHint: 'oracle.f(M): M is exactly 16 bytes, read as L = M[0..7], R = M[8..15]. Responses are 16 bytes, left half first.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.f(M) with a 16-byte M. L is the first half of M, and R is the second half.',
    card: card({
      construction: '(L, R) → (R, L ⊕ F1(R)) → (L ⊕ F1(R), R ⊕ F2(L ⊕ F1(R))). Round functions Fi(x) = the first 8 bytes of AES-128_Ki(x ‖ 0⁶⁴), with K1 and K2 independent fresh keys. This lab chose independent keys; the attack does not depend on that choice.',
      diagram: D.feistelDiagram(2), game: prfGameText, budget: '2 calls to oracle.f.', predict: advLine('1 − 2⁻⁶⁴', '1 − 2⁻⁶⁵'),
    }),
    starter: prfStarter(2, 'M is 16 bytes: L is the first 8, R the last 8.'),
    pythonStarter: pyPrfStarter(2, 'M is 16 bytes: L is the first 8, R the last 8.'),
    create: (variant) => prfGame(2, () => {
      const keys = Array.from({ length: variant === 'weak' ? 2 : 4 }, () => randomBytes(N));
      return { inputRule: { exact: N }, f: (m) => feistel(keys, m) };
    }),
  },
  {
    id: 'prf-mac-not-prf', ref: 'H5', group: PRF_GROUP, metric: { kind: 'distinguishing' },
    label: "H5 · A good MAC need not be a PRF",
    description: "F'_K(M) = HMAC-SHA256_K(M) ‖ 0x00. Appending a constant byte cannot help a forger, so F' is still an unforgeable MAC (see MAC Race). Is it a PRF?",
    inputHint: 'oracle.f(M): M is 0–64 bytes. Responses are 33 bytes.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.f(M) with up to 64 bytes.',
    card: card({
      construction: "F'_K(M) = HMAC-SHA256_K(M) ‖ 0x00, K a fresh 32-byte key. Output 33 bytes.",
      diagram: D.macNotPrfDiagram, game: prfGameText, budget: '1 call to oracle.f.', predict: advLine('1 − 2⁻⁸', '1 − 2⁻⁹'),
      notes: ["Unforgeability and pseudorandomness are different goals: a forger must produce the whole tag, while a distinguisher only needs one observable difference from a random function."],
      links: [{ href: 'https://systemslibrarian.github.io/crypto-lab-mac-race/#attack-challenge', label: 'MAC Race: forge MACs, where F′ would still resist forgery' }],
    }),
    starter: prfStarter(1, 'M may be 0–64 bytes.'),
    pythonStarter: pyPrfStarter(1, 'M may be 0–64 bytes.'),
    create: (variant) => prfGame(1, () => {
      const key = randomBytes(32);
      return { inputRule: { max: 64 }, f: async (m) => (variant === 'weak' ? concatBytes(await hmacSha256(key, m), new Uint8Array(1)) : hmacSha256(key, m)) };
    }),
  },
  {
    id: 'prf-ff1-small-domain', ref: 'H6', group: PRF_GROUP, metric: { kind: 'distinguishing' },
    label: 'H6 · FF1 on six digits, used as a PRF',
    description: 'FF1 is the NIST format-preserving cipher: it encrypts a six-digit number to a six-digit number. Is it a PRF on this domain? This exercise allows many queries, so one call can carry a whole list of inputs.',
    inputHint: `oracle.f(list): an array of whole numbers from 0 to ${FF1_DOMAIN - 1}; it returns their images in the same order. ${FF1_QUERIES.toLocaleString('en-US')} inputs in total, in at most ${FF1_CALLS.toLocaleString('en-US')} calls.`,
    apiHint: `async function attack(oracle) returns 0 or 1. Call await oracle.f([x1, x2, …]); each number in the list counts as one query, ${FF1_QUERIES.toLocaleString('en-US')} in total, in at most ${FF1_CALLS.toLocaleString('en-US')} calls.`,
    card: card({
      construction: 'F_K(x) = FF1-AES-128_K(x) on 6-digit decimal strings (radix 10, no tweak), read as whole numbers 0–999,999. K is a fresh 128-bit key per game. FF1 is specified in NIST SP 800-38G.',
      diagram: D.ff1SmallDomainDiagram,
      game: 'PRF game. A fresh key and a fair hidden bit start each game. Real (bit 1): oracle.f returns FF1_K of each input. Random (bit 0): a lazily sampled random function from {0, …, 999,999} to itself: a new uniform value for a new input, the same value if an input repeats. Return 1 for real, 0 for random.',
      budget: `${FF1_QUERIES.toLocaleString('en-US')} queries in total, in at most ${FF1_CALLS.toLocaleString('en-US')} calls. One call can carry a list: oracle.f([x1, x2, …]) returns [y1, y2, …], and each input counts as one query. A repeated input counts again each time it appears, including twice in the same list; it returns the same output each time in both worlds.`,
      predict: advLine(`≈ ${FF1_ADVANTAGE.toFixed(3)}`, `≈ ${((1 + FF1_ADVANTAGE) / 2).toFixed(3)}`),
      notes: [
        'Six decimal digits (N = 10^6) is exactly the minimum FF1 domain in NIST SP 800-38G Rev. 1 (draft): radix^minlen ≥ 1,000,000.',
        'The distinguisher this game rewards is generic: it works against any permutation on a 10^6-point domain, so it is not a weakness of FF1. FF1 is here only because it makes a small domain easy to set up.',
        'Later attacks on the same small-domain problem: Hoang, Tessaro and Trieu, “The Curse of Small Domains: New Attacks on Format-Preserving Encryption” (CRYPTO 2018).',
      ],
      links: [
        { href: 'https://systemslibrarian.github.io/crypto-lab-format-ward/', label: 'Format Ward: FF1 and FF3-1 with the NIST sample vectors' },
        { href: 'https://systemslibrarian.github.io/crypto-lab-feistel-forge/', label: 'Feistel Forge: a birthday-bound experiment on 64-bit blocks' },
      ],
    }),
    starter: `async function attack(oracle) {
  // Real world: oracle.f is FF1 on six-digit numbers. Random world: a random function.
  // oracle.f([x1, x2, ...]) takes an array of whole numbers 0-999999 and returns their images in order.
  // Budget: ${FF1_QUERIES} inputs in total, in at most ${FF1_CALLS} calls. One call can carry many inputs.
  // ${HELPERS}
  const xs = [0, 1, 2];             // choose your inputs
  // const outputs = await oracle.f(xs);
  // TODO: test a property the real construction always has but a random function rarely does.
  return 0;                         // return 1 for "real", 0 for "random"
}`,
    pythonStarter: `def adversary(oracle) -> int:
    # Real world: oracle.f is FF1 on six-digit numbers. Random world: a random function.
    # oracle.f([x1, x2, ...]) takes a list of whole numbers 0-999999 and returns their images in order.
    # Budget: ${FF1_QUERIES} inputs in total, in at most ${FF1_CALLS} calls. One call can carry many inputs.
    # ${PY_HELPERS}
    xs = [0, 1, 2]  # choose your inputs
    # outputs = oracle.f(xs)
    # TODO: test a property the real construction always has but a random function rarely does.
    return 0  # return 1 for "real", 0 for "random"
`,
    create: (variant) => ff1BirthdayGame(variant),
  },
  {
    id: 'lr-ecb', ref: 'H7', group: ENC_GROUP, metric: { kind: 'distinguishing' },
    label: 'H7 · Left-or-right warm-up: AES-ECB',
    description: 'A warm-up in the left-or-right game: you choose two messages of equal length, and the challenger encrypts one of them.',
    inputHint: 'oracle.lr(M0, M1): two messages of equal length, each 16–128 bytes in whole 16-byte blocks. Unequal lengths are rejected.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.lr(M0, M1). Return 1 if you think M1 was encrypted, 0 for M0.',
    card: card({
      construction: 'AES-128-ECB under a fresh key: each 16-byte block is encrypted on its own; no IV, no padding.',
      diagram: D.lrEcbDiagram,
      game: 'Left-or-right game. A fresh key and a fair hidden bit b start each game. oracle.lr(M0, M1) returns ECB_K(M_b). Both worlds return real ciphertexts; the bit only chooses the message. Pairs of different lengths are rejected (the game ends as an error). Return your guess for b.',
      budget: '1 call to oracle.lr.', predict: 'Target for a correct attack within the budget: advantage 1 (success probability 1). Derive your own program’s value before running.',
    }),
    starter: encStarter('lr', 1, 'oracle.lr(M0, M1) encrypts M0 if the hidden bit is 0, or M1 if it is 1. M0 and M1 must have equal length.'),
    pythonStarter: pyEncStarter('lr', 1, 'oracle.lr(M0, M1) encrypts M0 if the hidden bit is 0, or M1 if it is 1. M0 and M1 must have equal length.'),
    create: (variant) => {
      const key = randomBytes(N);
      return distinguishingGame(1, (bit) => ({
        method: 'lr',
        parse: (argument) => {
          if (!Array.isArray(argument) || argument.length !== 2) throw new Error('oracle.lr needs two messages: call oracle.lr(M0, M1).');
          const m0 = readBytes(argument[0], 'M0', messageRule);
          const m1 = readBytes(argument[1], 'M1', messageRule);
          if (m0.length !== m1.length) throw new Error(`Rejected: M0 has ${m0.length} bytes and M1 has ${m1.length}. The left-or-right game requires equal lengths, because a length difference alone would reveal the bit.`);
          return [m0, m1];
        },
        real: ((pair: readonly Uint8Array[]) => {
          const chosen = pair[bit]!;
          return variant === 'weak' ? concatBytes(...splitBlocks(chosen).map((block) => aesEncrypt(key, block))) : cbcRandomIv(key, chosen);
        }) as never,
        random: (() => { throw new Error('The left-or-right game has no random world.'); }) as never,
      }), 'lr');
    },
  },
  {
    id: 'ror-xor-chain', ref: 'H8', group: ENC_GROUP, metric: { kind: 'distinguishing' },
    label: 'H8 · XOR-chained ECB: C_i = E_K(M_i) ⊕ C_{i−1}',
    description: 'A chaining scheme that XORs AFTER the block cipher instead of before it.',
    inputHint: 'oracle.encrypt(M): 16–128 bytes in whole 16-byte blocks. The response is C0 ‖ C1 ‖ … ‖ Cm: one block longer than M.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.encrypt(M); split the answer with blocks(C).',
    card: card({ construction: 'C0 is a fresh random block; C_i = E_K(M_i) ⊕ C_{i−1} for i = 1..m, with E = AES-128. The ciphertext is C0 ‖ C1 ‖ … ‖ Cm.', diagram: D.xorChainDiagram, game: rorGameText, budget: '1 call to oracle.encrypt, with a message of up to 8 blocks. The target below needs one 2-block message.', predict: advLine('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹') }),
    starter: encStarter('encrypt', 1, 'Real: oracle.encrypt(M) returns C0 ‖ C1 ‖ … ‖ Cm. Random: a random string of the same length.'),
    pythonStarter: pyEncStarter('encrypt', 1, 'Real: oracle.encrypt(M) returns C0 ‖ C1 ‖ … ‖ Cm. Random: a random string of the same length.'),
    create: (variant) => distinguishingGame(1, () => {
      const key = randomBytes(N);
      return {
        method: 'encrypt',
        parse: (argument) => readBytes(argument, 'oracle.encrypt(M)', messageRule),
        real: ((m: Uint8Array) => (variant === 'weak' ? xorChainEncrypt(key, m) : cbcRandomIv(key, m))) as never,
        random: ((_m: Uint8Array, length: number) => randomBytes(length)) as never,
      };
    }, 'ror'),
  },
  {
    id: 'ror-cbc-chained-iv', ref: 'H9', group: ENC_GROUP, metric: { kind: 'distinguishing' },
    label: 'H9 · CBC with IV chaining (SSH-2 style)',
    description: 'CBC where each message after the first continues the chain from the previous ciphertext instead of using a fresh random IV.',
    inputHint: 'oracle.encrypt(M): 16–128 bytes in whole 16-byte blocks. First call: response C0 ‖ C1 ‖ … ‖ Cm (C0 is the random IV). Later calls: response C1 ‖ … ‖ Cm only; the IV is NOT sent again.',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.encrypt(M) twice at most; split answers with blocks(C).',
    card: card({
      construction: 'CBC: C_i = E_K(M_i ⊕ C_{i−1}). Convention in this lab: the first message uses a fresh random C0, sent as the first ciphertext block. Each later message uses the LAST ciphertext block of the previous message as its IV, and that IV is not retransmitted.',
      diagram: D.chainedIvDiagram, game: rorGameText, budget: '2 calls to oracle.encrypt.', predict: advLine('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹'),
    }),
    starter: encStarter('encrypt', 2, 'First answer: C0 ‖ C1 ‖ …; later answers omit the IV (it is the previous last block).'),
    pythonStarter: pyEncStarter('encrypt', 2, 'First answer: C0 ‖ C1 ‖ …; later answers omit the IV (it is the previous last block).'),
    create: (variant) => distinguishingGame(2, () => {
      const key = randomBytes(N);
      let chain: Uint8Array | undefined;
      return {
        method: 'encrypt',
        parse: (argument) => readBytes(argument, 'oracle.encrypt(M)', messageRule),
        real: ((m: Uint8Array) => {
          if (variant === 'sound') return cbcRandomIv(key, m);
          const first = chain === undefined;
          const out = cbcRandomIv(key, m, chain ?? randomBytes(N));
          chain = out.slice(-N);
          return first ? out : out.slice(N);
        }) as never,
        random: ((_m: Uint8Array, length: number) => randomBytes(length)) as never,
      };
    }, 'ror'),
  },
  {
    id: 'cr-md-public-perm', ref: 'H10', group: CR_GROUP, metric: { kind: 'collision' },
    label: 'H10 · Merkle–Damgård with a public permutation',
    description: 'A hash built by chaining a public permutation: v0 = 0ⁿ, v_i = π(v_{i−1} ⊕ M_i), H(M) = v_m.',
    inputHint: 'x1 and x2: 16–128 bytes in whole 16-byte blocks. oracle.pi, oracle.piInverse take 16 bytes; oracle.hash takes a message.',
    apiHint: 'async function attack(oracle) returns { x1, x2 }. Public tools: await oracle.pi(x), oracle.piInverse(y), oracle.hash(X).',
    card: card({ construction: `v0 = 0ⁿ; v_i = π(v_{i−1} ⊕ M_i) for 16-byte blocks M_1..M_m; H(M) = v_m. π = AES-128 under the public key ${PUBLIC_PI_KEY_HEX}.`, diagram: D.mdPermDiagram, game: collisionGameText, budget: 'No secret oracle. Up to 64 calls to the public tools oracle.pi, oracle.piInverse and oracle.hash.', predict: 'Target: success probability 1 for a correct attack. Predict your own program’s value before running.' }),
    starter: collisionStarter('oracle.pi(x), oracle.piInverse(y), oracle.hash(X)', 'bytes(32)'),
    pythonStarter: pyCollisionStarter('oracle.pi(x), oracle.piInverse(y), oracle.hash(X)', 'bytes(32)'),
    create: (variant) => collisionGame({
      inputName: 'message', inputRule: messageRule,
      hash: (m) => (variant === 'weak' ? mdHash((block, chain) => pi(xorBytes(chain, block)), m) : sha256(m)),
      tools: {
        ...publicPermutationOracles,
        hash: { counted: false, run: (argument) => (variant === 'weak' ? mdHash((block, chain) => pi(xorBytes(chain, block)), readBytes(argument, 'oracle.hash(X)', messageRule)) : sha256(readBytes(argument, 'oracle.hash(X)', messageRule))) },
      },
    }),
  },
  {
    id: 'cr-md-fixed-point', ref: 'H11', group: CR_GROUP, metric: { kind: 'collision' },
    label: 'H11 · Plain Merkle–Damgård, no length block',
    description: 'Merkle–Damgård without the length-encoding block, over a compression function h with h(0ᵇ ‖ 0ⁿ) = 0ⁿ.',
    inputHint: 'x1 and x2: 16–128 bytes in whole 16-byte blocks (b = n = 128). oracle.hash takes a message; oracle.compress(x, v) takes two 16-byte values.',
    apiHint: 'async function attack(oracle) returns { x1, x2 }. Public tools: await oracle.hash(X), await oracle.compress(x, v).',
    card: card({
      construction: 'v0 = 0ⁿ; v_i = h(M_i ‖ v_{i−1}); H(M) = v_m; no block encodes the length. Teaching h: h(x ‖ v) = DM(x, v) ⊕ DM(0, 0) with Davies–Meyer DM(x, v) = AES_x(v) ⊕ v. The fixed point h(0ᵇ ‖ 0ⁿ) = 0ⁿ is planted on purpose by that constant XOR.',
      diagram: D.mdFixedPointDiagram, game: collisionGameText, budget: 'No secret oracle. Up to 64 calls to the public tools oracle.hash and oracle.compress.', predict: 'Target: success probability 1 for a correct attack. Predict your own program’s value before running.',
    }),
    starter: collisionStarter('oracle.hash(X), oracle.compress(x, v)', 'bytes(16)'),
    pythonStarter: pyCollisionStarter('oracle.hash(X), oracle.compress(x, v)', 'bytes(16)'),
    create: (variant) => collisionGame({
      inputName: 'message', inputRule: messageRule,
      hash: (m) => (variant === 'weak' ? mdHash(plantedCompress, m) : sha256(m)),
      tools: {
        hash: { counted: false, run: (argument) => { const m = readBytes(argument, 'oracle.hash(X)', messageRule); return variant === 'weak' ? mdHash(plantedCompress, m) : sha256(m); } },
        compress: { counted: false, run: (argument) => {
          if (!Array.isArray(argument) || argument.length !== 2) throw new Error('oracle.compress needs two values: call oracle.compress(x, v).');
          return plantedCompress(readBytes(argument[0], 'x', { exact: N }), readBytes(argument[1], 'v', { exact: N }));
        } },
      },
    }),
  },
  {
    id: 'cr-cipher-as-hash', ref: 'H12', group: CR_GROUP, metric: { kind: 'collision' },
    label: 'H12 · h(x ‖ v) = E_x(v)',
    description: 'A compression function that uses the message block x as an AES key and the chaining value v as the plaintext.',
    inputHint: 'x1 and x2: exactly 32 bytes each, x ‖ v (x first). oracle.encrypt(x, v) and oracle.decrypt(x, c) take two 16-byte values.',
    apiHint: 'async function attack(oracle) returns { x1, x2 }. Public tools: await oracle.encrypt(x, v) = E_x(v) and await oracle.decrypt(x, c) = D_x(c).',
    card: card({ construction: 'h(x ‖ v) = E_x(v), with E = AES-128 keyed by the 16-byte x and applied to the 16-byte v. Input 32 bytes, output 16 bytes.', diagram: D.cipherAsHashDiagram, game: collisionGameText, budget: 'No secret oracle. Up to 64 calls to the public tools oracle.encrypt and oracle.decrypt.', predict: 'Target: success probability 1 for a correct attack. Predict your own program’s value before running.' }),
    starter: collisionStarter('oracle.encrypt(x, v), oracle.decrypt(x, c)', 'bytes(32)'),
    pythonStarter: pyCollisionStarter('oracle.encrypt(x, v), oracle.decrypt(x, c)', 'bytes(32)'),
    create: (variant) => {
      const pair = (argument: unknown, name: string): [Uint8Array, Uint8Array] => {
        if (!Array.isArray(argument) || argument.length !== 2) throw new Error(`oracle.${name} needs two values: call oracle.${name}(x, ${name === 'encrypt' ? 'v' : 'c'}).`);
        return [readBytes(argument[0], 'x', { exact: N }), readBytes(argument[1], name === 'encrypt' ? 'v' : 'c', { exact: N })];
      };
      return collisionGame({
        inputName: 'x ‖ v', inputRule: { exact: 2 * N },
        hash: (input) => (variant === 'weak' ? aesEncrypt(input.slice(0, N), input.slice(N)) : sha256(input)),
        tools: {
          encrypt: { counted: false, run: (argument) => { const [x, v] = pair(argument, 'encrypt'); return aesEncrypt(x, v); } },
          decrypt: { counted: false, run: (argument) => { const [x, c] = pair(argument, 'decrypt'); return aesDecrypt(x, c); } },
        },
      });
    },
  },
  {
    id: 'cr-dm-des', ref: 'H13', group: CR_GROUP, metric: { kind: 'collision' },
    label: 'H13 · Davies–Meyer on DES',
    description: 'Davies–Meyer compression over DES, a 64-bit block cipher with a 56-bit key carried in 8 bytes.',
    inputHint: 'x1 and x2: exactly 16 bytes each, x ‖ v with an 8-byte DES key x first and an 8-byte block v. oracle.des(x, v) takes two 8-byte values.',
    apiHint: 'async function attack(oracle) returns { x1, x2 }. Public tools: await oracle.des(x, v) = DES_x(v), await oracle.hash(xv) = h(x ‖ v).',
    card: card({ construction: 'h(x ‖ v) = DES_x(v) ⊕ v. DES is the full 16-round FIPS 46-3 cipher; x is used exactly as an 8-byte DES key (parity bits are ignored, as DES does).', diagram: D.dmDesDiagram, game: collisionGameText, budget: 'No secret oracle. Up to 64 calls to the public tools oracle.des and oracle.hash.', predict: 'Target: success probability 1 for a correct attack. Predict your own program’s value before running.', links: [{ href: 'https://systemslibrarian.github.io/crypto-lab-feistel-forge/', label: 'Feistel Forge: step through DES and its complementation exhibit' }] }),
    starter: collisionStarter('oracle.des(x, v), oracle.hash(xv)', 'bytes(16)'),
    pythonStarter: pyCollisionStarter('oracle.des(x, v), oracle.hash(xv)', 'bytes(16)'),
    create: (variant) => {
      const h = (input: Uint8Array): Uint8Array | Promise<Uint8Array> => {
        if (variant === 'sound') return sha256(input);
        const v = input.slice(8);
        return xorBytes(desEncrypt(input.slice(0, 8), v), v);
      };
      return collisionGame({
        inputName: 'x ‖ v', inputRule: { exact: N },
        hash: h,
        tools: {
          des: { counted: false, run: (argument) => {
            if (!Array.isArray(argument) || argument.length !== 2) throw new Error('oracle.des needs two values: call oracle.des(x, v).');
            return desEncrypt(readBytes(argument[0], 'x', { exact: 8 }), readBytes(argument[1], 'v', { exact: 8 }));
          } },
          hash: { counted: false, run: (argument) => h(readBytes(argument, 'oracle.hash(xv)', { exact: N })) },
        },
      });
    },
  },
  {
    id: 'ror-dcm-v1', ref: 'H14', group: DCM_GROUP, metric: { kind: 'distinguishing' },
    label: 'H14 · Dual Counter Mode, Variant 1 (real-or-random)',
    description: 'The NSA’s Dual Counter Mode (Boyle and Salter, 2001) as written in its Variant 1: a fixed secret x0 per key generates the offsets for every message, and a checksum block adds integrity. Is it real-or-random secure?',
    inputHint: 'oracle.encrypt(M): 16–96 bytes in whole 16-byte blocks. The response is C1 ‖ … ‖ C_{j+1}: one block longer than M (the last block is the checksum block).',
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.encrypt(M) at most twice; split answers with blocks(C).',
    card: card({
      construction: 'Key (K, x0). x_i = f(x_{i−1}); C_i = E_K(P_i ⊕ x_i) ⊕ x_i for i = 1..j; C_{j+1} = E_K(P1 ⊕ … ⊕ Pj ⊕ x_{j+1}) ⊕ x0. E = AES-128. The same x0 is used for every message under the key. This lab’s f is multiplication by t in GF(2¹²⁸) mod t¹²⁸ + t⁷ + t² + t + 1 (the note does not fix the polynomial); the attack does not depend on f.',
      diagram: D.dcmDiagram(1), game: rorGameText, budget: '2 calls to oracle.encrypt.', predict: advLine('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹'),
      notes: ['Source: P. Donescu, V. D. Gligor and D. Wagner, “A Note on NSA’s Dual Counter Mode of Encryption” (2001). DCM was designed by M. Boyle and C. Salter (NSA) and submitted to NIST in August 2001; the attacks are from Donescu, Gligor and Wagner.', 'MAC Race has the same mode’s integrity attacks (splicing and x0 recovery).'],
      links: [
        { href: 'https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf', label: 'Donescu, Gligor and Wagner (2001), the note (PDF)' },
        { href: 'https://systemslibrarian.github.io/crypto-lab-mac-race/', label: 'MAC Race: forge DCM ciphertexts' },
      ],
    }),
    starter: encStarter('encrypt', 2, 'Real: oracle.encrypt(M) returns C1 ‖ … ‖ C_{j+1}. Random: a random string of the same length.'),
    pythonStarter: pyEncStarter('encrypt', 2, 'Real: oracle.encrypt(M) returns C1 ‖ … ‖ C_{j+1}. Random: a random string of the same length.'),
    create: (variant) => distinguishingGame(2, () => {
      const key = randomBytes(N);
      const originKey = randomBytes(N);
      const cipher = { encryptBlock: (b: Uint8Array) => aesEncrypt(key, b), decryptBlock: (b: Uint8Array) => aesDecrypt(key, b) };
      const x0 = randomBytes(N);
      return {
        method: 'encrypt',
        parse: (argument) => readBytes(argument, 'oracle.encrypt(M)', dcmRule),
        real: ((m: Uint8Array) => (variant === 'weak'
          ? dcmV1Encrypt({ ...cipher, x0 }, m)
          : dcmFreshEncrypt({ ...cipher, originCipher: (b) => aesEncrypt(originKey, b), nonce: () => randomBytes(N) }, m))) as never,
        random: ((_m: Uint8Array, length: number) => randomBytes(length)) as never,
      };
    }, 'ror'),
  },
  {
    id: 'ror-dcm-v2', ref: 'H15', group: DCM_GROUP, metric: { kind: 'distinguishing' },
    label: 'H15 · Dual Counter Mode, Variant 2 (IPsec headers)',
    description: 'DCM’s IPsec-oriented Variant 2 mixes each packet’s 32-bit sequence number SEQ into the offsets: y0 = x0 + ⟨SEQ, SPI, padding⟩. Does a different starting point per packet fix Variant 1?',
    inputHint: `oracle.encrypt(seq, M): seq is a 32-bit sequence number (0 to 4,294,967,295), each used at most once; M is 16–96 bytes in whole blocks. SPI is fixed and public: 0x${DCM_SPI.toString(16).padStart(8, '0')}. Free public tools: oracle.mulT(x) = f(x), oracle.gfMul(a, b), oracle.gfInv(a).`,
    apiHint: 'async function attack(oracle) returns 0 or 1. Call await oracle.encrypt(seq, M) at most twice (each seq once); oracle.mulT, oracle.gfMul and oracle.gfInv are free public tools.',
    card: card({
      construction: 'H = ⟨SEQ, SPI, padding⟩, padding = the complement of the 64-bit ⟨SEQ, SPI⟩. y0 = x0 + H as four 32-bit additions (big-endian words, carries do not cross words). y_i = f(y_{i−1}); C_i = E_K(P_i ⊕ y_i) ⊕ y_i; C_{j+1} = E_K(H ⊕ P1 ⊕ … ⊕ Pj ⊕ y_{j+1}) ⊕ y0. E = AES-128; x0 secret and fixed per key; f as in H14.',
      diagram: D.dcmDiagram(2), game: rorGameText, budget: '2 calls to oracle.encrypt, with two different sequence numbers. oracle.mulT, oracle.gfMul and oracle.gfInv are public and free (up to 64 calls).',
      predict: 'Target lower bounds for the note’s attack: advantage at least 1/4 − 2⁻¹²⁸ and success probability at least 5/8 − 2⁻¹²⁹. Header alignment occurs with probability exactly 1/4; additional off-alignment successes are not excluded.',
      notes: ['Use the note’s sequence numbers SEQ_P = 100…0 and SEQ_Q = 110…0 (0x80000000 and 0xC0000000). The headers then differ, word by word, by c = ⟨010…0, 0…0, 110…0, 0…0⟩.', 'Source: Donescu, Gligor and Wagner (2001). DCM was designed by M. Boyle and C. Salter (NSA).'],
      links: [{ href: 'https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf', label: 'Donescu, Gligor and Wagner (2001), the note (PDF)' }],
    }),
    starter: `async function attack(oracle) {
  // Real: oracle.encrypt(seq, M) returns C1 ‖ … ‖ C_{j+1} for packet number seq. Random: a random string of the same length.
  // You may call oracle.encrypt at most 2 times, with two different seq values.
  // Free public tools: await oracle.mulT(x), await oracle.gfMul(a, b), await oracle.gfInv(a).
  // ${HELPERS}
  const M = bytes(16);
  // const C = await oracle.encrypt(0x80000000, M);
  // TODO: choose two sequence numbers whose headers differ in a way you can predict.
  return 0;                         // return 1 for "real", 0 for "random"
}`,
    pythonStarter: `def adversary(oracle) -> int:
    # Real: oracle.encrypt(seq, M) returns C1 ‖ … ‖ C_{j+1} for packet number seq. Random: a random string of the same length.
    # You may call oracle.encrypt at most 2 times, with two different seq values.
    # Free public tools: oracle.mulT(x), oracle.gfMul(a, b), oracle.gfInv(a).
    # ${PY_HELPERS}
    M = bytes(16)
    # C = oracle.encrypt(0x80000000, M)
    # TODO: choose two sequence numbers whose headers differ in a way you can predict.
    return 0  # return 1 for "real", 0 for "random"
`,
    create: (variant) => distinguishingGame(2, () => {
      const key = randomBytes(N);
      const originKey = randomBytes(N);
      const cipher = { encryptBlock: (b: Uint8Array) => aesEncrypt(key, b), decryptBlock: (b: Uint8Array) => aesDecrypt(key, b) };
      const x0 = randomBytes(N);
      const used = new Set<number>();
      return {
        method: 'encrypt',
        parse: (argument) => {
          if (!Array.isArray(argument) || argument.length !== 2) throw new Error('oracle.encrypt needs a sequence number and a message: call oracle.encrypt(seq, M).');
          const seq = argument[0];
          if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0 || seq > 0xffffffff) throw new Error('seq must be a whole number from 0 to 4,294,967,295 (a 32-bit sequence number).');
          if (used.has(seq)) throw new Error(`Rejected: sequence number ${seq} was already used. A sender never reuses SEQ within a key.`);
          used.add(seq);
          return { seq, m: readBytes(argument[1], 'M', dcmRule) } as never;
        },
        real: ((input: { seq: number; m: Uint8Array }) => (variant === 'weak'
          ? dcmV2Encrypt({ ...cipher, x0, spi: DCM_SPI }, input.seq, input.m)
          : dcmFreshEncrypt({ ...cipher, originCipher: (b) => aesEncrypt(originKey, b), nonce: () => randomBytes(N) }, input.m))) as never,
        random: ((_input: unknown, length: number) => randomBytes(length)) as never,
        extra: gfTools,
      };
    }, 'ror'),
  },
];

export function lectureExercises(variant: LectureVariant = 'weak'): StudentExercise<LectureAnswer>[] {
  return LECTURE_DEFINITIONS.map((definition) => ({
    id: definition.id,
    label: definition.label,
    group: definition.group,
    description: definition.description,
    inputHint: definition.inputHint,
    apiHint: definition.apiHint,
    metric: definition.metric,
    card: withReading(definition.id, definition.card),
    starter: definition.starter,
    python: { starter: definition.pythonStarter },
    ...(HINTS[definition.id] ? { hints: HINTS[definition.id]! } : {}),
    ...(LECTURE_SOLUTIONS[definition.id] ? {
      worked: {
        source: LECTURE_SOLUTIONS[definition.id]!.js,
        pythonSource: LECTURE_SOLUTIONS[definition.id]!.python,
        title: LECTURE_SOLUTIONS[definition.id]!.title,
        prediction: LECTURE_SOLUTIONS[definition.id]!.prediction,
        explanation: LECTURE_SOLUTIONS[definition.id]!.explanation,
      },
    } : {}),
    // Each game parses its own answer shape before finish() sees it.
    createGame: () => definition.create(variant) as StudentGame<LectureAnswer>,
  }));
}

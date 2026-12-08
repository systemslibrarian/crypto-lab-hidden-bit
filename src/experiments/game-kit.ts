import type { WireValue } from '../student/runtime';
import type { StudentGame, StudentOutcome, StudentQuery } from './types';

/**
 * Shared bookkeeping for budgeted classroom games: a per-game query budget,
 * a transcript of what the student's program could see, one final answer,
 * and fail-closed handling. Secrets live in the closures the adapter passes
 * in `run`; nothing here is sent to the student runtime except the oracle
 * methods' return values.
 *
 * Failure semantics follow the workspace's rule (b): an invalid input, an
 * over-budget call or a call after the game ended throws, which ends the game
 * as an error. An error is never counted as a win, and it ends the batch.
 */

export interface KitMethod {
  /** Counted calls draw on the game's budget; public helpers do not. */
  readonly counted: boolean;
  /**
   * How many queries one call spends, for a batched oracle that takes a list
   * of inputs in one call. Defaults to 1. It runs before the oracle does, so a
   * call that would go over the budget is refused before anything is computed.
   */
  readonly cost?: (argument: unknown) => number;
  readonly run: (argument: unknown) => Promise<WireValue> | WireValue;
}

export interface KitLogEntry {
  readonly method: string;
  readonly input: unknown;
  readonly output: WireValue;
  readonly counted: boolean;
}

export interface KitJudgement {
  readonly won: boolean;
  readonly title: string;
  readonly detail: string;
  readonly distinguishing?: { readonly bit: 0 | 1; readonly guess: 0 | 1 };
  readonly record?: WireValue;
}

export interface BudgetedGameOptions<T> {
  readonly methods: Readonly<Record<string, KitMethod>>;
  /** Maximum counted calls in one game. */
  readonly budget: number;
  /** Maximum uncounted (public) calls, to bound runtime. */
  readonly publicLimit?: number;
  readonly parseResult: (raw: unknown) => T;
  readonly judge: (answer: T, log: readonly KitLogEntry[]) => Promise<KitJudgement> | KitJudgement;
}

export const hexString = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

function display(value: unknown): string {
  if (value instanceof Uint8Array) return value.length === 0 ? '(empty)' : hexString(value);
  if (Array.isArray(value)) {
    // A batched query can carry thousands of values; show its ends and its size.
    if (value.length > 12) return `${value.slice(0, 6).map(display).join(' , ')} , … , ${value.slice(-2).map(display).join(' , ')} (${value.length} values)`;
    return value.map(display).join(' , ');
  }
  if (value && typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}: ${display(item)}`).join(' ; ');
  return String(value);
}

function copy(value: unknown): unknown {
  if (value instanceof Uint8Array) return value.slice();
  if (Array.isArray(value)) return value.map(copy);
  return value;
}

export function createBudgetedGame<T>(options: BudgetedGameOptions<T>): StudentGame<T> {
  const log: KitLogEntry[] = [];
  const publicLimit = options.publicLimit ?? 256;
  let counted = 0;
  let uncounted = 0;
  let pending = 0;
  let closed = false;
  let failed = false;
  const assertOpen = (): void => {
    if (closed || failed) throw new Error('This game has ended. Start a fresh game.');
  };
  const oracles: Record<string, (argument: unknown) => Promise<WireValue>> = {};
  for (const [name, method] of Object.entries(options.methods)) {
    oracles[name] = async (argument: unknown): Promise<WireValue> => {
      assertOpen();
      try {
        if (method.counted) {
          const cost = method.cost ? method.cost(argument) : 1;
          counted += cost;
          if (counted > options.budget) {
            throw new Error(method.cost
              ? `Over budget: this game allows ${options.budget} queries in total, and this call to oracle.${name} with ${cost} ${cost === 1 ? 'input' : 'inputs'} brings your total to ${counted}. The game ends as an error, never a win.`
              : `Over budget: this game allows ${options.budget} oracle ${options.budget === 1 ? 'call' : 'calls'}, and your program made call number ${counted} (oracle.${name}). The game ends as an error, never a win.`);
          }
        } else {
          uncounted += 1;
          if (uncounted > publicLimit) throw new Error(`This game allows at most ${publicLimit} calls to its public helper oracles.`);
        }
        pending += 1;
        try {
          const output = await method.run(argument);
          assertOpen();
          log.push({ method: name, input: copy(argument), output: copy(output) as WireValue, counted: method.counted });
          return copy(output) as WireValue;
        } finally {
          pending -= 1;
        }
      } catch (error) {
        failed = true;
        throw error;
      }
    };
  }
  return {
    oracles: Object.freeze(oracles),
    parseResult: options.parseResult,
    async finish(answer: T): Promise<StudentOutcome> {
      assertOpen();
      if (pending !== 0) {
        failed = true;
        throw new Error('Await every oracle call before returning your answer.');
      }
      closed = true;
      const judgement = await options.judge(answer, log);
      const queries: StudentQuery[] = log.map((entry) => ({
        method: entry.counted ? entry.method : `${entry.method} (public)`,
        input: display(entry.input),
        output: display(entry.output),
      }));
      return { ...judgement, queries };
    },
    dispose(): void { closed = true; },
  };
}

/**
 * Strictly convert a student byte value. Every message names the oracle and
 * says what length it wanted, so "wrong length" is a plain error.
 */
export function readBytes(value: unknown, where: string, rule: { readonly exact?: number; readonly multipleOf?: number; readonly min?: number; readonly max?: number } = {}): Uint8Array {
  if (!(value instanceof Uint8Array) && !Array.isArray(value)) {
    throw new Error(`${where} must be a byte array (Uint8Array or array of numbers 0–255), but it is ${value === undefined ? 'undefined' : typeof value}.`);
  }
  const out = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) {
    const item: unknown = value[index];
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 255) {
      throw new Error(`${where}: byte ${index} is not a whole number from 0 to 255.`);
    }
    out[index] = item;
  }
  if (rule.exact !== undefined && out.length !== rule.exact) {
    throw new Error(`Wrong length: ${where} must be exactly ${rule.exact} bytes${rule.exact % 16 === 0 && rule.exact > 0 ? ` (${rule.exact / 16} block${rule.exact === 16 ? '' : 's'})` : ''}, but you sent ${out.length}.`);
  }
  if (rule.min !== undefined && out.length < rule.min) throw new Error(`Wrong length: ${where} needs at least ${rule.min} bytes, but you sent ${out.length}.`);
  if (rule.max !== undefined && out.length > rule.max) throw new Error(`Wrong length: ${where} may have at most ${rule.max} bytes, but you sent ${out.length}.`);
  if (rule.multipleOf !== undefined && out.length % rule.multipleOf !== 0) {
    throw new Error(`Wrong length: ${where} must be whole ${rule.multipleOf}-byte blocks, but you sent ${out.length} bytes (${out.length % rule.multipleOf} left over). No padding is added.`);
  }
  return out;
}

/** Parse a returned 0/1 guess with a plain message. */
export function readGuess(raw: unknown): 0 | 1 {
  if (raw === 0 || raw === 1) return raw;
  if (raw === true || raw === false) throw new Error('attack(oracle) returned true or false. Return the number 1 (real) or 0 (random) instead, for example return ok ? 1 : 0;');
  throw new Error(`attack(oracle) must return the number 0 or 1, but it returned ${typeof raw === 'string' ? `the text "${raw.slice(0, 20)}"` : JSON.stringify(raw) ?? typeof raw}.`);
}

/** Parse an object answer with exactly the named byte fields. */
export function readRecord(raw: unknown, fields: readonly string[]): Record<string, unknown> {
  const shape = `{ ${fields.join(', ')} }`;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw instanceof Uint8Array) {
    throw new Error(`Return an object ${shape}, for example return ${shape};`);
  }
  const prototype: unknown = Object.getPrototypeOf(raw);
  const keys = Reflect.ownKeys(raw);
  const missing = fields.filter((field) => !keys.includes(field));
  const extra = keys.filter((key) => typeof key !== 'string' || !fields.includes(key));
  if ((prototype !== Object.prototype && prototype !== null) || missing.length || extra.length) {
    throw new Error(`Return an object with exactly ${shape}.${missing.length ? ` Missing: ${missing.join(', ')}.` : ''}${extra.length ? ` Unexpected: ${extra.map(String).join(', ')}.` : ''}`);
  }
  return raw as Record<string, unknown>;
}

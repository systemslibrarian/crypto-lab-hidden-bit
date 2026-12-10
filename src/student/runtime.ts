import { createSandboxDocument, STUDENT_CHANNEL } from './sandbox';
import { cloneWireValue, isOracleMethodName, type WireValue } from './wire';

export type { WireValue } from './wire';
export type OracleHandlers = Readonly<Record<string, (argument: unknown) => Promise<WireValue>>>;

export interface StudentAttackOptions<T> {
  readonly oracles: OracleHandlers;
  readonly parseResult: (raw: unknown) => T;
}

export interface StudentTrialOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** Python only: 'bit' also accepts True/False for a guess. */
  readonly resultFormat?: 'wire' | 'bit';
}

export interface StudentRuntime {
  runAttack<T>(game: StudentAttackOptions<T>, options?: StudentTrialOptions): Promise<T>;
  runTrial(
    encrypt: (message: unknown) => Promise<Uint8Array>,
    options?: StudentTrialOptions,
  ): Promise<0 | 1>;
  dispose(): void;
}

const MAX_SOURCE_LENGTH = 16_000;
const MAX_MESSAGE_BYTES = 4_096;
const DEFAULT_TIMEOUT_MS = 2_000;

function token(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function bytesFromMessage(message: unknown): Uint8Array {
  if (!(message instanceof Uint8Array) && !Array.isArray(message)) {
    throw new Error('oracle.encrypt expects a byte array or Uint8Array.');
  }
  if (message.length > MAX_MESSAGE_BYTES) throw new Error('Oracle messages may contain at most 4,096 bytes.');
  if (Array.isArray(message)) {
    for (let index = 0; index < message.length; index++) {
      const value: unknown = message[index];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 255) {
        throw new Error('Every message byte must be an integer from 0 through 255.');
      }
    }
  }
  return new Uint8Array(message);
}

function cancelled(message = 'Student trial cancelled.'): DOMException {
  return new DOMException(message, 'AbortError');
}

function errorFrom(cause: unknown, fallback: string): Error {
  return cause instanceof Error ? cause : new Error(fallback);
}

function ownOracleHandlers(oracles: OracleHandlers): Map<string, (argument: unknown) => Promise<WireValue>> {
  if (!oracles || typeof oracles !== 'object' || Array.isArray(oracles)) throw new Error('Provide a record of named classroom oracles.');
  const prototype = Object.getPrototypeOf(oracles);
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Oracle handlers must be an own-property record.');
  const names = Reflect.ownKeys(oracles);
  if (names.length > 32) throw new Error('A classroom game may expose at most 32 oracle methods.');
  const handlers = new Map<string, (argument: unknown) => Promise<WireValue>>();
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(oracles, name)!;
    if (typeof name !== 'string' || !isOracleMethodName(name) || !descriptor.enumerable
      || !Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'function') {
      throw new Error('Oracle methods must have safe own names and function values.');
    }
    handlers.set(name, descriptor.value as (argument: unknown) => Promise<WireValue>);
  }
  return handlers;
}

/**
 * The page retains all challenger state. Every game creates a new opaque-origin
 * iframe and a new worker, and removes both before resolving or rejecting. The
 * runtime is a bounded classroom runner, not an examination or grading service.
 */
export async function createStudentRuntime(source: string): Promise<StudentRuntime> {
  if (typeof source !== 'string' || !source.trim() || source.length > MAX_SOURCE_LENGTH) {
    throw new Error('Enter a JavaScript attack program of 1–16,000 characters.');
  }
  let disposed = false;
  let cancelActive: (() => void) | undefined;

  const run = async <T>(game: StudentAttackOptions<T>, options: StudentTrialOptions = {}, resultFormat: 'wire' | 'bit' = 'wire'): Promise<T> => {
    if (disposed) throw new Error('The student runner has been disposed.');
    if (cancelActive) throw new Error('A student trial is already running.');
    if (!game || typeof game.parseResult !== 'function') throw new Error('A classroom result parser is required.');
    const handlers = ownOracleHandlers(game.oracles);
    if (options.signal?.aborted) throw cancelled();
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs < 25 || timeoutMs > 30_000) {
      throw new Error('The student trial time limit must be between 25 and 30,000 milliseconds.');
    }
    return new Promise<T>((resolve, reject) => {
      const session = token();
      const trial = token();
      const methods = [...handlers.keys()];
      const pendingMessage = methods.length === 1
        ? `Await every oracle.${methods[0]} call before returning your result.`
        : 'Await every oracle call before returning your result.';
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('aria-hidden', 'true');
      frame.title = 'Isolated student code runner';
      frame.referrerPolicy = 'no-referrer';
      frame.hidden = true;
      frame.srcdoc = createSandboxDocument(session);
      const seen = new Set<number>();
      const pending = new Set<number>();
      let queue: Promise<void> = Promise.resolve();
      let ready = false;
      let settled = false;

      const post = (data: Record<string, unknown>): void => {
        frame.contentWindow?.postMessage({ ...data, channel: STUDENT_CHANNEL, session }, '*');
      };
      const finish = (result?: WireValue, error?: Error): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        options.signal?.removeEventListener('abort', abort);
        post({ type: 'stop', trial });
        frame.remove();
        if (cancelActive === abort) cancelActive = undefined;
        if (error) { reject(error); return; }
        try { resolve(game.parseResult(result)); }
        catch (cause) { reject(errorFrom(cause, 'The classroom result parser rejected this result.')); }
      };
      const abort = (): void => finish(undefined, cancelled());
      const onMessage = (event: MessageEvent): void => {
        if (settled || event.source !== frame.contentWindow || event.origin !== 'null') return;
        const data: unknown = event.data;
        if (!data || typeof data !== 'object') return;
        const value = data as Record<string, unknown>;
        if (value.channel !== STUDENT_CHANNEL || value.session !== session) return;
        if (value.type === 'ready') {
          if (!ready) {
            ready = true;
            post({ type: 'run', trial, source, methods, resultFormat, pendingMessage });
          }
          return;
        }
        if (!ready || value.trial !== trial) return;
        if (value.type === 'error') {
          finish(undefined, new Error(typeof value.message === 'string' ? value.message.slice(0, 500) : 'Student code failed.'));
          return;
        }
        if (value.type === 'result') {
          if (pending.size !== 0) { finish(undefined, new Error(pendingMessage)); return; }
          try { finish(cloneWireValue(value.result)); }
          catch (cause) { finish(undefined, errorFrom(cause, 'Invalid student result.')); }
          return;
        }
        if (value.type !== 'query') { finish(undefined, new Error('Student worker sent an unexpected message.')); return; }
        const request = value.request;
        if (typeof request !== 'number' || !Number.isSafeInteger(request) || request < 1 || seen.has(request) || seen.size >= 1_024) {
          finish(undefined, new Error('Student worker sent an invalid oracle request.'));
          return;
        }
        const method = value.method;
        if (typeof method !== 'string' || !handlers.has(method)) {
          finish(undefined, new Error('Student worker requested an unknown oracle method.'));
          return;
        }
        let argument: WireValue;
        try { argument = cloneWireValue(value.argument); }
        catch (cause) { finish(undefined, errorFrom(cause, 'Invalid oracle input.')); return; }
        seen.add(request);
        pending.add(request);
        // Serialize calls; a callback failure ends this game even when the
        // student's program tries to catch the rejected call.
        queue = queue.then(async () => {
          if (settled) return;
          try {
            const output = await handlers.get(method)!(argument);
            if (settled) return;
            const value = cloneWireValue(output);
            pending.delete(request);
            post({ type: 'reply', trial, request, value });
          } catch (cause) {
            if (!settled) finish(undefined, errorFrom(cause, 'Oracle query failed.'));
          }
        });
      };
      const timer = window.setTimeout(() => finish(undefined, new Error(`Student code exceeded its ${timeoutMs} ms time limit.`)), timeoutMs);
      cancelActive = abort;
      window.addEventListener('message', onMessage);
      options.signal?.addEventListener('abort', abort, { once: true });
      try { document.body.append(frame); }
      catch (cause) { finish(undefined, errorFrom(cause, 'The isolated student runner could not initialize.')); }
    });
  };

  return {
    runAttack: (game, options) => run(game, options),
    runTrial: async (encrypt, options) => {
      if (typeof encrypt !== 'function') throw new Error('An encryption oracle is required.');
      return run({
        oracles: { encrypt: async (argument) => {
          const output = await encrypt(bytesFromMessage(argument));
          if (!(output instanceof Uint8Array) || output.length > MAX_MESSAGE_BYTES + 256) {
            throw new Error('The classroom oracle returned an invalid byte string.');
          }
          return output;
        } },
        parseResult: (raw): 0 | 1 => {
          if (raw !== 0 && raw !== 1) throw new Error('attack(oracle) must return the number 0 or 1.');
          return raw;
        },
      }, options, 'bit');
    },
    dispose(): void {
      if (disposed) return;
      cancelActive?.();
      disposed = true;
    },
  };
}

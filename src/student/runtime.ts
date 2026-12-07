import { createSandboxDocument, STUDENT_CHANNEL } from './sandbox';

export interface StudentTrialOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface StudentRuntime {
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

interface ActiveTrial {
  readonly id: string;
  readonly encrypt: (message: unknown) => Promise<Uint8Array>;
  readonly seen: Set<number>;
  readonly pending: Set<number>;
  queue: Promise<void>;
  finish(guess?: 0 | 1, error?: Error | DOMException): void;
}

/**
 * The page keeps the challenger and all private state. Student code runs in a
 * fresh worker in an opaque-origin, network-blocked iframe for every trial.
 * This is a classroom execution boundary, not a remote grading service.
 */
export async function createStudentRuntime(source: string): Promise<StudentRuntime> {
  if (typeof source !== 'string' || !source.trim() || source.length > MAX_SOURCE_LENGTH) {
    throw new Error('Enter a JavaScript attack program of 1–16,000 characters.');
  }
  const session = token();
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = 'Isolated student code runner';
  frame.referrerPolicy = 'no-referrer';
  frame.hidden = true;
  frame.srcdoc = createSandboxDocument(session);
  let active: ActiveTrial | undefined;
  let disposed = false;
  let ready = false;
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const initialized = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });

  const post = (data: Record<string, unknown>): void => {
    frame.contentWindow?.postMessage({ ...data, channel: STUDENT_CHANNEL, session }, '*');
  };

  const onMessage = (event: MessageEvent): void => {
    if (disposed || event.source !== frame.contentWindow || event.origin !== 'null') return;
    const data: unknown = event.data;
    if (!data || typeof data !== 'object') return;
    const value = data as Record<string, unknown>;
    if (value.channel !== STUDENT_CHANNEL || value.session !== session) return;
    if (value.type === 'ready') {
      if (!ready) { ready = true; resolveReady(); }
      return;
    }
    const trial = active;
    if (!trial || value.trial !== trial.id) return;
    if (value.type === 'error') {
      trial.finish(undefined, new Error(typeof value.message === 'string' ? value.message.slice(0, 500) : 'Student code failed.'));
      return;
    }
    if (value.type === 'guess') {
      if (trial.pending.size !== 0) {
        trial.finish(undefined, new Error('Await every oracle.encrypt call before returning your guess.'));
      } else if (value.guess !== 0 && value.guess !== 1) {
        trial.finish(undefined, new Error('attack(oracle) must return the number 0 or 1.'));
      } else trial.finish(value.guess);
      return;
    }
    if (value.type !== 'query') {
      trial.finish(undefined, new Error('Student worker sent an unexpected message.'));
      return;
    }
    const request = value.request;
    if (typeof request !== 'number' || !Number.isSafeInteger(request) || request < 1 || trial.seen.has(request) || trial.seen.size >= 1_024) {
      trial.finish(undefined, new Error('Student worker sent an invalid oracle request.'));
      return;
    }
    let message: Uint8Array;
    try { message = bytesFromMessage(value.message); }
    catch (cause) { trial.finish(undefined, cause instanceof Error ? cause : new Error('Invalid oracle input.')); return; }
    trial.seen.add(request);
    trial.pending.add(request);
    // Serialize concurrent requests so stateful classroom constructions see a
    // defined query order. Callback errors end the trial even if code catches.
    trial.queue = trial.queue.then(async () => {
      if (active !== trial || disposed) return;
      try {
        const bytes = await trial.encrypt(message);
        if (active !== trial || disposed) return;
        if (!(bytes instanceof Uint8Array) || bytes.length > MAX_MESSAGE_BYTES + 256) {
          throw new Error('The classroom oracle returned an invalid byte string.');
        }
        trial.pending.delete(request);
        post({ type: 'reply', trial: trial.id, request, bytes: bytes.slice() });
      } catch (cause) {
        if (active === trial) trial.finish(undefined, cause instanceof Error ? cause : new Error('Oracle query failed.'));
      }
    });
  };
  window.addEventListener('message', onMessage);
  const initializationTimer = window.setTimeout(() => rejectReady(new Error('The isolated student runner did not initialize.')), 5_000);
  document.body.append(frame);
  try { await initialized; }
  catch (cause) { disposed = true; window.removeEventListener('message', onMessage); frame.remove(); throw cause; }
  finally { window.clearTimeout(initializationTimer); }

  return {
    async runTrial(encrypt, options = {}): Promise<0 | 1> {
      if (disposed) throw new Error('The student runner has been disposed.');
      if (active) throw new Error('A student trial is already running.');
      if (typeof encrypt !== 'function') throw new Error('An encryption oracle is required.');
      if (options.signal?.aborted) throw cancelled();
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      if (!Number.isFinite(timeoutMs) || timeoutMs < 25 || timeoutMs > 30_000) {
        throw new Error('The student trial time limit must be between 25 and 30,000 milliseconds.');
      }
      return new Promise<0 | 1>((resolve, reject) => {
        const id = token();
        const abort = (): void => trial.finish(undefined, cancelled());
        const timer = window.setTimeout(() => trial.finish(undefined, new Error(`Student code exceeded its ${timeoutMs} ms time limit.`)), timeoutMs);
        const trial: ActiveTrial = {
          id, encrypt, seen: new Set(), pending: new Set(), queue: Promise.resolve(),
          finish(guess, error): void {
            if (active !== trial) return;
            active = undefined;
            window.clearTimeout(timer);
            options.signal?.removeEventListener('abort', abort);
            post({ type: 'stop', trial: id });
            if (error) reject(error);
            else resolve(guess!);
          },
        };
        active = trial;
        options.signal?.addEventListener('abort', abort, { once: true });
        post({ type: 'run', trial: id, source });
      });
    },
    dispose(): void {
      if (disposed) return;
      active?.finish(undefined, cancelled('Student runner disposed.'));
      disposed = true;
      window.removeEventListener('message', onMessage);
      frame.remove();
    },
  };
}

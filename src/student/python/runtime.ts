import pythonHelpers from '../../../python/labkit/helpers.py?raw';
import type { StudentAttackOptions, StudentRuntime, StudentTrialOptions } from '../runtime';
import { cloneWireValue, isOracleMethodName, type WireValue } from '../wire';
import pythonRunner from './runner.py?raw';
import { createPythonSandboxDocument, PYODIDE_FILES, PYTHON_CHANNEL, type PyodideFileName } from './sandbox';

export { pythonHelpers, pythonRunner };

const MAX_SOURCE_LENGTH = 16_000;
const DEFAULT_TIMEOUT_MS = 4_000;
const BOOT_TIMEOUT_MS = 90_000;
const BYTES_TAG = '__bytes__';

/** Where the page serves Pyodide (copied there by the build). Override for a host page with another base. */
export function defaultPyodideUrl(): string {
  const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return new URL(`${base.endsWith('/') ? base : `${base}/`}pyodide/`, document.baseURI).href;
}

// ─── wire values as JSON (bytes travel as {"__bytes__": hex}) ───────────────

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const fromHex = (text: string): Uint8Array => {
  if (!/^(?:[0-9a-f]{2})*$/.test(text)) throw new Error('The Python runner sent malformed bytes.');
  return Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
};

export function wireToJson(value: WireValue): string {
  return JSON.stringify(value, (_key, item: unknown) => (item instanceof Uint8Array ? { [BYTES_TAG]: toHex(item) } : item));
}

export function wireFromJson(text: string): WireValue {
  const revive = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(revive);
    if (item && typeof item === 'object') {
      const record = item as Record<string, unknown>;
      const keys = Object.keys(record);
      if (keys.length === 1 && keys[0] === BYTES_TAG && typeof record[BYTES_TAG] === 'string') return fromHex(record[BYTES_TAG]);
      return Object.fromEntries(keys.map((key) => [key, revive(record[key])]));
    }
    return item;
  };
  return cloneWireValue(revive(JSON.parse(text)));
}

// ─── Pyodide files: fetched from this site once per page, never from a CDN ──

const fileCache = new Map<string, Promise<Record<PyodideFileName, Uint8Array>>>();

export function loadPyodideFiles(url = defaultPyodideUrl(), signal?: AbortSignal): Promise<Record<PyodideFileName, Uint8Array>> {
  let pending = fileCache.get(url);
  if (!pending) {
    pending = (async () => {
      const entries = await Promise.all(PYODIDE_FILES.map(async (name) => {
        let response: Response;
        try { response = await fetch(`${url}${name}`, { signal }); }
        catch { if (signal?.aborted) throw signal.reason; throw new Error(`Python could not be loaded: ${name} did not download (are you offline?).`); }
        if (!response.ok) throw new Error(`Python could not be loaded: ${name} answered HTTP ${response.status}.`);
        return [name, new Uint8Array(await response.arrayBuffer())] as const;
      }));
      return Object.fromEntries(entries) as Record<PyodideFileName, Uint8Array>;
    })();
    fileCache.set(url, pending);
    // A failed download is not remembered, so a later run can try again.
    pending.catch(() => { if (fileCache.get(url) === pending) fileCache.delete(url); });
  }
  return pending;
}

// ─── the persistent host ───────────────────────────────────────────────────

interface Done { readonly ok: boolean; readonly result?: unknown; readonly message?: string; readonly output: string }

type Listener = (data: Record<string, unknown>) => void;

function token(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

class PythonHost {
  readonly session = token();
  readonly frame = document.createElement('iframe');
  private readonly listeners = new Set<Listener>();
  private dead = false;
  readonly booted: Promise<string>;

  constructor(files: Record<PyodideFileName, Uint8Array>, indexURL: string, signal: AbortSignal) {
    this.frame.setAttribute('sandbox', 'allow-scripts');
    this.frame.setAttribute('aria-hidden', 'true');
    this.frame.title = 'Isolated Python runner';
    this.frame.referrerPolicy = 'no-referrer';
    this.frame.hidden = true;
    this.frame.srcdoc = createPythonSandboxDocument(this.session);
    window.addEventListener('message', this.onMessage);
    this.booted = new Promise<string>((resolve, reject) => {
      const timer = window.setTimeout(() => { stop(); this.destroy(); reject(new Error('Python did not start within 90 seconds. Reload the page, or use the take-home Python kit.')); }, BOOT_TIMEOUT_MS);
      const listener: Listener = (data) => {
        if (data.type === 'ready') {
          this.post({ type: 'boot', files, helpers: pythonHelpers, runner: pythonRunner, indexURL });
        } else if (data.type === 'booted') {
          stop(); resolve(typeof data.version === 'string' ? data.version : '');
        } else if (data.type === 'boot-error' || data.type === 'fatal') {
          stop(); this.destroy();
          reject(new Error(`Python could not start: ${typeof data.message === 'string' ? data.message : 'unknown error'}`));
        }
      };
      const abort = (): void => { stop(); this.destroy(); reject(signal.reason); };
      const stop = (): void => { window.clearTimeout(timer); this.listeners.delete(listener); signal.removeEventListener('abort', abort); };
      signal.addEventListener('abort', abort, { once: true });
      this.listeners.add(listener);
    });
    document.body.append(this.frame);
  }

  get alive(): boolean { return !this.dead; }

  private readonly onMessage = (event: MessageEvent): void => {
    if (this.dead || event.source !== this.frame.contentWindow || event.origin !== 'null') return;
    const data: unknown = event.data;
    if (!data || typeof data !== 'object') return;
    const value = data as Record<string, unknown>;
    if (value.channel !== PYTHON_CHANNEL || value.session !== this.session) return;
    for (const listener of [...this.listeners]) listener(value);
  };

  listen(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  post(data: Record<string, unknown>): void {
    this.frame.contentWindow?.postMessage({ ...data, channel: PYTHON_CHANNEL, session: this.session }, '*');
  }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    window.removeEventListener('message', this.onMessage);
    this.listeners.clear();
    this.frame.remove();
  }
}

interface HostAttempt {
  readonly url: string;
  readonly controller: AbortController;
  host: Promise<PythonHost>;
  instance?: PythonHost;
  files?: Promise<Record<PyodideFileName, Uint8Array>>;
}
let shared: HostAttempt | undefined;

function abortAttempt(attempt: HostAttempt, reason: Error): void {
  // Evict only this attempt's pending files, before an immediate retry starts.
  // Its later rejection must not delete a newer caller's cache entry.
  if (attempt.files && fileCache.get(attempt.url) === attempt.files) fileCache.delete(attempt.url);
  if (shared === attempt) shared = undefined;
  attempt.controller.abort(reason);
  attempt.instance?.destroy();
}

function getHost(url: string): HostAttempt {
  if (shared?.url === url && !shared.controller.signal.aborted && (!shared.instance || shared.instance.alive)) return shared;
  const controller = new AbortController();
  const { signal } = controller;
  const attempt: HostAttempt = { url, controller, host: undefined! };
  // The page deadline covers fetch, response bodies and Worker startup.
  const timer = window.setTimeout(() => abortAttempt(attempt, new Error('Python did not finish downloading and starting within 90 seconds. Run again or use the take-home Python kit.')), BOOT_TIMEOUT_MS);
  attempt.host = Promise.resolve().then(async () => {
    try {
      signal.throwIfAborted();
      const loading = loadPyodideFiles(url, signal);
      attempt.files = loading;
      const files = await new Promise<Record<PyodideFileName, Uint8Array>>((resolve, reject) => {
        const abort = (): void => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        void loading.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
      });
      signal.throwIfAborted();
      const host = new PythonHost(files, url, signal);
      attempt.instance = host;
      await host.booted;
      signal.throwIfAborted();
      return host;
    } catch (cause) {
      // One failed file must also cancel any other pending fetch/body. The
      // deadline is cleared below, so eviction alone would leak those requests.
      abortAttempt(attempt, cause instanceof Error ? cause : new Error('Python startup failed.'));
      throw cause;
    } finally { window.clearTimeout(timer); }
  });
  shared = attempt;
  attempt.host.catch(() => { if (shared === attempt) shared = undefined; });
  return attempt;
}

/** Explicitly reset the currently cached host. Individual trials kill only their own host. */
export function resetPythonHost(): void {
  if (shared) abortAttempt(shared, new DOMException('Python startup cancelled.', 'AbortError'));
}

export interface PythonRuntimeOptions {
  readonly pyodideUrl?: string;
  readonly signal?: AbortSignal;
  /** Called when the first run has to download and start Python. */
  readonly onBoot?: () => void;
}

export interface PythonRuntime extends StudentRuntime {
  /** Text the program printed in its most recent game (last 4,000 characters). */
  readonly lastOutput: () => string;
}

/**
 * Python counterpart of createStudentRuntime. The page keeps every secret; the
 * program gets the advertised oracle methods as awaitable Python methods. A
 * game that runs past its time limit terminates the whole Python worker.
 */
export async function createPythonRuntime(source: string, options: PythonRuntimeOptions = {}): Promise<PythonRuntime> {
  if (typeof source !== 'string' || !source.trim() || source.length > MAX_SOURCE_LENGTH) {
    throw new Error('Enter a Python attack program of 1–16,000 characters.');
  }
  const url = new URL(options.pyodideUrl ?? defaultPyodideUrl(), document.baseURI).href;
  options.signal?.throwIfAborted();
  if (!shared || shared.url !== url) options.onBoot?.();
  const attempt = getHost(url);
  const cancelBoot = (): void => abortAttempt(attempt, new DOMException('Python startup cancelled.', 'AbortError'));
  options.signal?.addEventListener('abort', cancelBoot, { once: true });
  let host: PythonHost;
  try { host = await attempt.host; options.signal?.throwIfAborted(); }
  finally { options.signal?.removeEventListener('abort', cancelBoot); }
  let disposed = false;
  let busy = false;
  let output = '';
  let cancelActive: (() => void) | undefined;

  const run = async <T>(game: StudentAttackOptions<T>, trialOptions: StudentTrialOptions = {}, resultFormat: 'wire' | 'bit' = 'wire'): Promise<T> => {
    if (disposed) throw new Error('The Python runner has been disposed.');
    if (busy) throw new Error('A student trial is already running.');
    if (!host.alive) throw new Error('The Python runner stopped. Run the experiment again to restart it.');
    const handlers = new Map<string, (argument: unknown) => Promise<WireValue>>();
    for (const [name, handler] of Object.entries(game.oracles)) {
      if (!isOracleMethodName(name) || typeof handler !== 'function') throw new Error('Oracle methods must have safe own names and function values.');
      handlers.set(name, handler);
    }
    if (trialOptions.signal?.aborted) throw new DOMException('Student trial cancelled.', 'AbortError');
    const timeoutMs = trialOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const methods = [...handlers.keys()];
    const pendingMessage = methods.length === 1
      ? `Await every oracle.${methods[0]} call before returning your result.`
      : 'Await every oracle call before returning your result.';
    busy = true;
    output = '';
    return new Promise<T>((resolve, reject) => {
      const trial = token();
      const seen = new Set<number>();
      let queue: Promise<void> = Promise.resolve();
      let settled = false;
      const finish = (value?: unknown, error?: Error, killHost = false): void => {
        if (settled) return;
        settled = true;
        busy = false;
        window.clearTimeout(timer);
        unlisten();
        trialOptions.signal?.removeEventListener('abort', abort);
        if (cancelActive === abort) cancelActive = undefined;
        if (killHost || error) abortAttempt(attempt, error ?? new Error('Python worker terminated.'));
        if (error) { reject(error); return; }
        try {
          const parsed = game.parseResult(value);
          host.post({ type: 'abandon', trial });
          resolve(parsed);
        } catch (cause) {
          const failure = cause instanceof Error ? cause : new Error('The classroom result parser rejected this result.');
          abortAttempt(attempt, failure);
          reject(failure);
        }
      };
      const abort = (): void => finish(undefined, new DOMException('Student trial cancelled.', 'AbortError'), true);
      const unlisten = host.listen((data) => {
        if (settled) return;
        if (data.type === 'fatal') { finish(undefined, new Error(`Python worker failed: ${String(data.message ?? 'unknown error')}`), true); return; }
        if (data.trial !== trial) return;
        if (data.type === 'done') {
          let body: Done;
          try { body = JSON.parse(String(data.payload)) as Done; }
          catch { finish(undefined, new Error('The Python runner sent an unreadable result.')); return; }
          output = typeof body.output === 'string' ? body.output : '';
          if (!body.ok) { finish(undefined, new Error(typeof body.message === 'string' ? body.message : 'Python code failed.')); return; }
          try { finish(wireFromJson(JSON.stringify(body.result))); }
          catch (cause) { finish(undefined, cause instanceof Error ? cause : new Error('Invalid student result.')); }
          return;
        }
        if (data.type !== 'query') return;
        const request = data.request;
        const method = data.method;
        if (typeof request !== 'number' || !Number.isSafeInteger(request) || seen.has(request) || seen.size >= 1_024) {
          finish(undefined, new Error('The Python runner sent an invalid oracle request.'));
          return;
        }
        if (typeof method !== 'string' || !handlers.has(method)) {
          finish(undefined, new Error('Your program asked for an oracle method this game does not have.'));
          return;
        }
        let argument: WireValue;
        try { argument = wireFromJson(String(data.argument)); }
        catch (cause) { finish(undefined, cause instanceof Error ? cause : new Error('Invalid oracle input.')); return; }
        seen.add(request);
        queue = queue.then(async () => {
          if (settled) return;
          try {
            const answer = cloneWireValue(await handlers.get(method)!(argument));
            if (!settled) host.post({ type: 'reply', trial, request, value: wireToJson(answer) });
          } catch (cause) {
            if (!settled) finish(undefined, cause instanceof Error ? cause : new Error('Oracle query failed.'));
          }
        });
      });
      const timer = window.setTimeout(() => finish(undefined, new Error(`Your program exceeded its ${timeoutMs} ms time limit for one game. Look for a loop that never ends, or do less work in each game. Python restarts on the next run.`), true), timeoutMs);
      cancelActive = abort;
      trialOptions.signal?.addEventListener('abort', abort, { once: true });
      host.post({ type: 'run', trial, source, methods, resultFormat, pendingMessage });
    });
  };

  return {
    runAttack: (game, trialOptions) => run(game, trialOptions, trialOptions?.resultFormat ?? 'wire'),
    runTrial: (encrypt, trialOptions) => run({
      oracles: { encrypt: async (argument) => encrypt(argument) },
      parseResult: (raw): 0 | 1 => {
        if (raw !== 0 && raw !== 1) throw new Error('attack(oracle) must return the number 0 or 1.');
        return raw;
      },
    }, trialOptions, 'bit'),
    lastOutput: () => output,
    dispose(): void {
      if (disposed) return;
      cancelActive?.();
      disposed = true;
    },
  };
}

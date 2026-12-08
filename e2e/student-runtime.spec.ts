import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { transformWithOxc } from 'vite';
import type { StudentRuntime } from '../src/student/runtime';

// Exercise the actual runtime modules in a browser without adding a test API to
// the published app. Vite's own transformer removes TypeScript; data modules
// keep these tests independent of hashed production asset names.
let runtimeUrl: string;
test.beforeAll(async () => {
  const wirePath = fileURLToPath(new URL('../src/student/wire.ts', import.meta.url));
  const sandboxPath = fileURLToPath(new URL('../src/student/sandbox.ts', import.meta.url));
  const runtimePath = fileURLToPath(new URL('../src/student/runtime.ts', import.meta.url));
  const wire = await transformWithOxc(readFileSync(wirePath, 'utf8'), wirePath);
  const wireUrl = `data:text/javascript;base64,${Buffer.from(wire.code).toString('base64')}`;
  const helpersPath = fileURLToPath(new URL('../src/student/helpers.ts', import.meta.url));
  const helpers = await transformWithOxc(readFileSync(helpersPath, 'utf8'), helpersPath);
  const helpersUrl = `data:text/javascript;base64,${Buffer.from(helpers.code).toString('base64')}`;
  const sandbox = await transformWithOxc(readFileSync(sandboxPath, 'utf8'), sandboxPath);
  const sandboxModule = sandbox.code.replace(/from\s+['"]\.\/wire['"]/g, `from ${JSON.stringify(wireUrl)}`)
    .replace(/from\s+['"]\.\/helpers['"]/g, `from ${JSON.stringify(helpersUrl)}`);
  const sandboxUrl = `data:text/javascript;base64,${Buffer.from(sandboxModule).toString('base64')}`;
  const runtime = await transformWithOxc(readFileSync(runtimePath, 'utf8'), runtimePath);
  const module = runtime.code.replace(/from\s+['"]\.\/sandbox['"]/g, `from ${JSON.stringify(sandboxUrl)}`)
    .replace(/from\s+['"]\.\/wire['"]/g, `from ${JSON.stringify(wireUrl)}`);
  runtimeUrl = `data:text/javascript;base64,${Buffer.from(module).toString('base64')}`;
});

test.beforeEach(async ({ page }) => { await page.goto('about:blank'); });

test('student runtime uses only the oracle and resets the worker for each trial', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const runtime = await createStudentRuntime(`async function attack(oracle) {
      globalThis.trialCount = (globalThis.trialCount || 0) + 1;
      if (globalThis.trialCount !== 1) throw new Error('Student globals leaked between trials');
      if (Object.keys(oracle).join(',') !== 'encrypt') throw new Error('Unexpected oracle capability');
      if (typeof window !== 'undefined' || typeof document !== 'undefined' || typeof parent !== 'undefined') throw new Error('Page is visible');
      if (typeof localStorage !== 'undefined' || typeof hiddenBit !== 'undefined' || typeof secretKey !== 'undefined') throw new Error('Private state is visible');
      crypto.getRandomValues(new Uint8Array(1));
      const ciphertext = await oracle.encrypt([7, 8]);
      return ciphertext instanceof Uint8Array && ciphertext[0] === 8 && ciphertext[1] === 7 ? 1 : 0;
    }`);
    const inputs: number[][] = [];
    const guesses: number[] = [];
    const frames: Window[] = [];
    const sandboxValues: (string | null)[] = [];
    const survivors: number[] = [];
    try {
      for (let trial = 0; trial < 3; trial++) {
        guesses.push(await runtime.runTrial(async (message) => {
          const frame = document.querySelector('iframe')!;
          frames.push(frame.contentWindow!);
          sandboxValues.push(frame.getAttribute('sandbox'));
          inputs.push(Array.from(message as Uint8Array));
          return new Uint8Array([8, 7]);
        }));
        survivors.push(document.querySelectorAll('iframe').length);
      }
      return { guesses, inputs, sandboxValues, distinctFrames: new Set(frames).size, survivors };
    } finally { runtime.dispose(); }
  }, runtimeUrl);
  expect(result).toEqual({ guesses: [1, 1, 1], inputs: [[7, 8], [7, 8], [7, 8]], sandboxValues: Array(3).fill('allow-scripts'), distinctFrames: 3, survivors: [0, 0, 0] });
  expect(await page.locator('iframe').count()).toBe(0);
});

test('student source remains data and worker CSP blocks fetch, importScripts and WebSocket', async ({ page }) => {
  let requests = 0;
  let sockets = 0;
  page.on('websocket', () => { sockets += 1; });
  await page.route('https://student-runtime.invalid/**', async (route) => {
    requests += 1;
    await route.fulfill({ body: 'This request should have been blocked.' });
  });
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const runtime = await createStudentRuntime(`async function attack() {
      const harmlessText = '</script><img src="https://student-runtime.invalid/markup">';
      if (!harmlessText.includes('img')) throw new Error('Unexpected source change');
      let fetchBlocked = false;
      let importBlocked = false;
      try { await fetch('https://student-runtime.invalid/fetch'); } catch (_) { fetchBlocked = true; }
      try { importScripts('https://student-runtime.invalid/import.js'); } catch (_) { importBlocked = true; }
      const socketBlocked = await new Promise(resolve => {
        try {
          const socket = new WebSocket('wss://student-runtime.invalid/socket');
          socket.onopen = () => { socket.close(); resolve(false); };
          socket.onerror = () => resolve(true);
          setTimeout(() => { socket.close(); resolve(false); }, 250);
        } catch (_) { resolve(true); }
      });
      return {fetchBlocked, importBlocked, socketBlocked};
    }`);
    try { return await runtime.runAttack({ oracles: {}, parseResult: (raw) => raw }); }
    finally { runtime.dispose(); }
  }, runtimeUrl);
  expect(result).toEqual({ fetchBlocked: true, importBlocked: true, socketBlocked: true });
  expect(requests).toBe(0);
  expect(sockets).toBe(0);
  expect(await page.locator('img').count()).toBe(0);
});

test('student loops time out without blocking the page and cancellation terminates a trial', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const runtime = await createStudentRuntime('async function attack() { while (true) {} }');
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 10);
    let timeout = '';
    let abort = '';
    try {
      try { await runtime.runTrial(async () => new Uint8Array(), { timeoutMs: 150 }); }
      catch (cause) { timeout = (cause as Error).message; }
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 100);
      try { await runtime.runTrial(async () => new Uint8Array(), { signal: controller.signal }); }
      catch (cause) { abort = (cause as Error).name; }
    } finally { clearInterval(timer); runtime.dispose(); }
    return { timeout, abort, ticks };
  }, runtimeUrl);
  expect(result.timeout).toContain('150 ms time limit');
  expect(result.abort).toBe('AbortError');
  expect(result.ticks).toBeGreaterThan(3);
});

test('syntax errors, thrown errors, and invalid guesses are reported as errors', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const sources = [
      'async function attack( {',
      'async function attack() { throw new Error("student failure"); }',
      'async function attack() { return "1"; }',
      'async function attack() { return 2; }',
      'async function attack() { return undefined; }',
    ];
    const errors: string[] = [];
    for (const source of sources) {
      const runtime = await createStudentRuntime(source);
      try { await runtime.runTrial(async () => new Uint8Array()); errors.push('UNEXPECTED SUCCESS'); }
      catch (cause) { errors.push((cause as Error).message); }
      finally { runtime.dispose(); }
    }
    return errors;
  }, runtimeUrl);
  expect(result[0]).not.toBe('UNEXPECTED SUCCESS');
  expect(result[0]).not.toContain('time limit');
  expect(result[1]).toBe('student failure');
  expect(result.slice(2, 4)).toEqual(Array(2).fill('attack(oracle) must return the number 0 or 1.'));
  // A program that returns nothing gets the plain missing-return error; it is still an error, never a guess.
  expect(result[4]).toMatch(/^attack\(oracle\) finished without returning anything\./);
});

test('an oracle error ends the trial even when student code tries to catch it', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const runtime = await createStudentRuntime(`async function attack(oracle) {
      for (let i = 0; i < 5; i++) { try { await oracle.encrypt([0]); } catch (_) {} }
      return 1;
    }`);
    let calls = 0;
    let error = '';
    try {
      await runtime.runTrial(async () => {
        calls += 1;
        if (calls > 1) throw new Error('Classroom query budget exceeded.');
        return new Uint8Array([0]);
      });
    } catch (cause) { error = (cause as Error).message; }
    finally { runtime.dispose(); }
    return { calls, error };
  }, runtimeUrl);
  expect(result).toEqual({ calls: 2, error: 'Classroom query budget exceeded.' });
});

test('a cancelled oracle response cannot enter the following trial', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const runtime = await createStudentRuntime('async function attack(oracle) { return (await oracle.encrypt([0]))[0]; }');
    let started!: () => void;
    let releaseOld!: (bytes: Uint8Array) => void;
    const oldStarted = new Promise<void>((resolve) => { started = resolve; });
    const controller = new AbortController();
    const oldTrial = runtime.runTrial(async () => {
      started();
      return new Promise<Uint8Array>((resolve) => { releaseOld = resolve; });
    }, { signal: controller.signal }).catch((cause: Error) => cause.name);
    try {
      await oldStarted;
      controller.abort();
      const oldResult = await oldTrial;
      const newTrial = runtime.runTrial(async () => {
        releaseOld(new Uint8Array([0]));
        return new Uint8Array([1]);
      });
      return { oldResult, newResult: await newTrial };
    } finally { runtime.dispose(); }
  }, runtimeUrl);
  expect(result).toEqual({ oldResult: 'AbortError', newResult: 1 });
});

test('invalid input is refused before reaching the trusted oracle and pending queries cannot be hidden', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const sources = [
      'async function attack(oracle) { await oracle.encrypt([256]); return 0; }',
      'async function attack(oracle) { await oracle.encrypt("secret"); return 0; }',
      'async function attack(oracle) { await oracle.encrypt(Array(2)); return 0; }',
      'async function attack(oracle) { await oracle.encrypt(["0"]); return 0; }',
      'async function attack(oracle) { oracle.encrypt([0]); return 0; }',
    ];
    const errors: string[] = [];
    let calls = 0;
    for (const source of sources) {
      const runtime = await createStudentRuntime(source);
      try {
        await runtime.runTrial(async () => { calls += 1; await new Promise((r) => setTimeout(r, 50)); return new Uint8Array([0]); });
      } catch (cause) { errors.push((cause as Error).message); }
      finally { runtime.dispose(); }
    }
    return { errors, calls };
  }, runtimeUrl);
  expect(result.errors[0]).toContain('integer from 0 through 255');
  expect(result.errors[1]).toContain('byte array or Uint8Array');
  expect(result.errors[2]).toContain('dense data arrays');
  expect(result.errors[3]).toContain('integer from 0 through 255');
  expect(result.errors[4]).toContain('Await every oracle.encrypt');
  expect(result.calls).toBeLessThanOrEqual(1);
});

test('structured MAC candidates reach the trusted parser and parser rejection cleans up the game', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const runtime = await createStudentRuntime(`async function attack(oracle) {
      if (Object.getPrototypeOf(oracle) !== null || oracle.constructor !== undefined || oracle.__proto__ !== undefined || oracle.toString !== undefined) throw new Error('Inherited capability exposed');
      const tag = await oracle.tag([1, 2]);
      return {message: new Uint8Array([3, 4]), tag};
    }`);
    const inputs: unknown[] = [];
    const outcomes: unknown[] = [];
    const survivors: number[] = [];
    let parsed = 0;
    try {
      for (const size of [16, 0, 16]) {
        try {
          outcomes.push(await runtime.runAttack({
            oracles: { tag: async (message) => { inputs.push(message); return new Uint8Array(size).fill(9); } },
            parseResult: (raw) => {
              parsed += 1;
              const candidate = raw as { message: Uint8Array; tag: Uint8Array };
              if (Object.keys(candidate).sort().join(',') !== 'message,tag' || !(candidate.message instanceof Uint8Array)
                || !(candidate.tag instanceof Uint8Array) || candidate.tag.length !== 16) {
                throw new Error('MAC candidate needs a message and a 16-byte tag.');
              }
              return { message: [...candidate.message], tag: [...candidate.tag] };
            },
          }));
        } catch (cause) { outcomes.push((cause as Error).message); }
        survivors.push(document.querySelectorAll('iframe').length);
      }
    } finally { runtime.dispose(); }
    return { inputs, outcomes, survivors, parsed };
  }, runtimeUrl);
  const accepted = { message: [3, 4], tag: Array(16).fill(9) };
  expect(result).toEqual({
    inputs: [[1, 2], [1, 2], [1, 2]],
    outcomes: [accepted, 'MAC candidate needs a message and a 16-byte tag.', accepted],
    survivors: [0, 0, 0], parsed: 3,
  });
});

test('forged unknown and prototype method requests never call a host handler or result parser', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const errors: string[] = [];
    let calls = 0;
    let parsed = 0;
    for (const method of ['constructor', '__proto__', 'toString', 'verify']) {
      const runtime = await createStudentRuntime(`async function attack() {
        self.postMessage({type: 'query', request: 1, method: ${JSON.stringify(method)}, argument: null});
        return await new Promise(() => {});
      }`);
      try {
        await runtime.runAttack({
          oracles: { tag: async () => { calls++; return new Uint8Array(16); } },
          parseResult: () => { parsed++; return true; },
        });
      } catch (cause) { errors.push((cause as Error).message); }
      finally { runtime.dispose(); }
    }
    return { errors, calls, parsed, survivors: document.querySelectorAll('iframe').length };
  }, runtimeUrl);
  expect(result).toEqual({ errors: Array(4).fill('Student worker requested an unknown oracle method.'), calls: 0, parsed: 0, survivors: 0 });
});

test('nested invalid arguments and results are terminal even when the student catches a local error', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const expressions = [
      '({message: [1, , 3]})',
      '({tag: {["__proto__"]: 1}})',
      '(() => { const value = {}; value.self = value; return value; })()',
      'new Date()',
      '({value: Infinity})',
      '({get value() { throw new Error("getter ran"); }})',
    ];
    let calls = 0;
    let parsed = 0;
    const errors: string[] = [];
    for (const expression of expressions) {
      const runtime = await createStudentRuntime(`async function attack(oracle) {
        try { await oracle.tag(${expression}); } catch (_) {}
        return null;
      }`);
      try {
        await runtime.runAttack({ oracles: { tag: async () => { calls++; return null; } }, parseResult: () => { parsed++; return true; } });
      } catch (cause) { errors.push((cause as Error).message); }
      finally { runtime.dispose(); }
    }
    const invalidResult = await createStudentRuntime('async function attack() { return {message: [0], tag: Array(2)}; }');
    try { await invalidResult.runAttack({ oracles: {}, parseResult: () => { parsed++; return true; } }); }
    catch (cause) { errors.push((cause as Error).message); }
    finally { invalidResult.dispose(); }
    return { errors, calls, parsed, survivors: document.querySelectorAll('iframe').length };
  }, runtimeUrl);
  expect(result.errors).toHaveLength(7);
  expect(result.errors[0]).toContain('dense data arrays');
  expect(result.errors[1]).toContain('unsafe property');
  expect(result.errors[2]).toContain('cycles');
  expect(result.errors[3]).toContain('plain own-property');
  expect(result.errors[4]).toContain('finite');
  expect(result.errors[5]).toContain('without accessors');
  expect(result.errors[6]).toContain('dense data arrays');
  expect(result.calls).toBe(0);
  expect(result.parsed).toBe(0);
  expect(result.survivors).toBe(0);
});

test('structured results with pending requests and invalid host replies never reach the result parser', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    let parsed = 0;
    const errors: string[] = [];
    const pending = await createStudentRuntime('async function attack(oracle) { oracle.tag([0]); return {message: [1], tag: [0]}; }');
    try {
      await pending.runAttack({
        oracles: { tag: async () => { await new Promise((resolve) => setTimeout(resolve, 50)); return new Uint8Array(16); } },
        parseResult: () => { parsed++; return true; },
      });
    } catch (cause) { errors.push((cause as Error).message); }
    finally { pending.dispose(); }
    const invalidReply = await createStudentRuntime('async function attack(oracle) { return await oracle.tag([0]); }');
    try {
      await invalidReply.runAttack({ oracles: { tag: async () => ({ tag: NaN }) }, parseResult: () => { parsed++; return true; } });
    } catch (cause) { errors.push((cause as Error).message); }
    finally { invalidReply.dispose(); }
    return { errors, parsed, survivors: document.querySelectorAll('iframe').length };
  }, runtimeUrl);
  expect(result.errors[0]).toContain('Await every oracle.tag call');
  expect(result.errors[1]).toContain('finite');
  expect(result.parsed).toBe(0);
  expect(result.survivors).toBe(0);
});

test('the frame transport contains only public requests and responses, never reveals or private challenger state', async ({ page }) => {
  // A test observer installed in every new frame records actual parent-to-frame
  // traffic. It does not change or supply any runtime message.
  await page.addInitScript(() => {
    if (window === window.parent) return;
    window.addEventListener('message', (event) => {
      if (event.source === window.parent) window.parent.postMessage({ studentTransportAudit: true, value: event.data }, '*');
    });
  });
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const traffic: Record<string, unknown>[] = [];
    const origins: string[] = [];
    const observe = (event: MessageEvent): void => {
      if (event.data?.studentTransportAudit) { traffic.push(event.data.value as Record<string, unknown>); origins.push(event.origin); }
    };
    window.addEventListener('message', observe);
    const hiddenState = { bit: 1, key: 'private-challenger-sentinel-9b427ac8' };
    const runtime = await createStudentRuntime('async function attack(oracle) { return (await oracle.encrypt([0]))[0] === 23 ? 1 : 0; }');
    try {
      for (let index = 0; index < 2; index++) {
        await runtime.runTrial(async () => Uint8Array.of(hiddenState.bit === 1 ? 23 : 24));
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        kinds: traffic.map((entry) => entry.type),
        keys: traffic.map((entry) => Object.keys(entry).sort()),
        text: JSON.stringify(traffic),
        origins,
        sessions: [...new Set(traffic.map((entry) => entry.session))],
        trials: [...new Set(traffic.map((entry) => entry.trial))],
        survivors: document.querySelectorAll('iframe').length,
      };
    } finally { runtime.dispose(); window.removeEventListener('message', observe); }
  }, runtimeUrl);
  expect(result.kinds.filter((kind) => kind === 'run')).toHaveLength(2);
  expect(result.kinds.filter((kind) => kind === 'reply')).toHaveLength(2);
  expect(result.kinds.every((kind) => ['run', 'reply', 'stop'].includes(kind as string))).toBe(true);
  for (const keys of result.keys) for (const forbidden of ['bit', 'key', 'reveal', 'won', 'hiddenState', 'finish']) expect(keys).not.toContain(forbidden);
  expect(result.text).not.toContain('private-challenger-sentinel');
  expect(result.origins.every((origin) => origin === 'null')).toBe(true);
  expect(result.sessions).toHaveLength(2);
  expect(result.trials).toHaveLength(2);
  for (const id of [...result.sessions, ...result.trials]) expect(id).toMatch(/^[0-9a-f]{32}$/);
  expect(result.survivors).toBe(0);
});

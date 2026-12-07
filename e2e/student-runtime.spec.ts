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
  const sandboxPath = fileURLToPath(new URL('../src/student/sandbox.ts', import.meta.url));
  const runtimePath = fileURLToPath(new URL('../src/student/runtime.ts', import.meta.url));
  const sandbox = await transformWithOxc(readFileSync(sandboxPath, 'utf8'), sandboxPath);
  const sandboxUrl = `data:text/javascript;base64,${Buffer.from(sandbox.code).toString('base64')}`;
  const runtime = await transformWithOxc(readFileSync(runtimePath, 'utf8'), runtimePath);
  const module = runtime.code.replace(/from\s+['"]\.\/sandbox['"]/g, `from ${JSON.stringify(sandboxUrl)}`);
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
    try {
      for (let trial = 0; trial < 3; trial++) guesses.push(await runtime.runTrial(async (message) => {
        inputs.push(Array.from(message as Uint8Array));
        return new Uint8Array([8, 7]);
      }));
      const iframe = document.querySelector('iframe')!;
      return { guesses, inputs, sandbox: iframe.getAttribute('sandbox') };
    } finally { runtime.dispose(); }
  }, runtimeUrl);
  expect(result).toEqual({ guesses: [1, 1, 1], inputs: [[7, 8], [7, 8], [7, 8]], sandbox: 'allow-scripts' });
  expect(await page.locator('iframe').count()).toBe(0);
});

test('student source remains data and cannot make network requests', async ({ page }) => {
  let requests = 0;
  await page.route('https://student-runtime.invalid/**', async (route) => {
    requests += 1;
    await route.fulfill({ body: 'This request should have been blocked.' });
  });
  const result = await page.evaluate(async (url) => {
    const { createStudentRuntime } = await import(url) as { createStudentRuntime(source: string): Promise<StudentRuntime> };
    const runtime = await createStudentRuntime(`async function attack() {
      const harmlessText = '</script><img src="https://student-runtime.invalid/markup">';
      if (!harmlessText.includes('img')) return 0;
      try { await fetch('https://student-runtime.invalid/fetch'); return 0; }
      catch (_) { return 1; }
    }`);
    try { return await runtime.runTrial(async () => new Uint8Array()); }
    finally { runtime.dispose(); }
  }, runtimeUrl);
  expect(result).toBe(1);
  expect(requests).toBe(0);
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
  expect(result.slice(2)).toEqual(Array(3).fill('attack(oracle) must return the number 0 or 1.'));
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
  expect(result.errors[2]).toContain('integer from 0 through 255');
  expect(result.errors[3]).toContain('integer from 0 through 255');
  expect(result.errors[4]).toContain('Await every oracle.encrypt');
  expect(result.calls).toBeLessThanOrEqual(1);
});

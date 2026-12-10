import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { build } from 'vite';
import { REF_CASES, type RefCase } from './ref-attacks';

/**
 * Lecture-note exercises through the REAL harness: the production page's
 * workspace, its isolated iframe/worker runtime, and its own accounting and
 * Wilson interval, read from the same data attributes the page renders.
 */
const TRIALS = 200;
const results: Record<string, unknown>[] = [];

interface Batch { completed: number; errors: number; success: number; advantage?: number; low: number; high: number }

export async function useLanguage(page: Page, language: 'python' | 'javascript'): Promise<void> {
  await page.locator(`input[name="student-language"][value="${language}"]`).check();
}

async function runBatch(page: Page, id: string, source: string, trials = TRIALS, language: 'python' | 'javascript' = 'javascript'): Promise<Batch> {
  await page.locator('#student-exercise').selectOption(id);
  await useLanguage(page, language);
  await page.locator('#student-code').fill(source);
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', /complete|error/, { timeout: 600_000 });
  const state = await page.locator('#student-state').getAttribute('data-state');
  const completed = Number(await page.locator('#student-completed').textContent());
  const errors = Number(await page.locator('#student-errors').textContent());
  if (state !== 'complete') throw new Error(`${id}: batch did not complete: ${await page.locator('#student-state').textContent()}`);
  // Collision games report success only; #student-advantage is not rendered for them.
  const advantageLocator = page.locator('#student-advantage');
  const advantageText = (await advantageLocator.count()) ? await advantageLocator.getAttribute('data-value') : null;
  return {
    completed,
    errors,
    success: Number(await page.locator('#student-success').getAttribute('data-value')),
    advantage: advantageText === null ? undefined : Number(advantageText),
    low: Number(await page.locator('#student-interval').getAttribute('data-low')),
    high: Number(await page.locator('#student-interval').getAttribute('data-high')),
  };
}

/** The measured statistic: normalized advantage for distinguishing games, success for collisions. */
const measuredOf = (entry: RefCase, batch: Batch): number => (entry.kind === 'collision' ? batch.success : batch.advantage!);

test.describe.configure({ mode: 'serial' });

test.describe('lecture exercises on the production page', () => {
  for (const entry of REF_CASES) {
    test(`${entry.ref} ${entry.id}: reference attack within the 95% interval of ${entry.statedText}; guessing near zero`, async ({ page }) => {
      test.setTimeout(900_000);
      await page.goto('./#student-adversary');
      const ref = await runBatch(page, entry.id, entry.attack);
      expect(ref.completed).toBe(TRIALS);
      expect(ref.errors).toBe(0);
      expect(entry.stated, `stated ${entry.statedText} inside [${ref.low}, ${ref.high}]`).toBeGreaterThanOrEqual(ref.low);
      expect(entry.stated).toBeLessThanOrEqual(ref.high + 1e-12);
      const nul = await runBatch(page, entry.id, entry.nullAttack);
      expect(nul.completed).toBe(TRIALS);
      if (entry.kind === 'collision') expect(nul.success).toBe(0);
      else expect(Math.abs(nul.advantage!)).toBeLessThan(0.25);
      // The same solution in Python, through Pyodide in the isolated worker.
      const py = await runBatch(page, entry.id, entry.pythonAttack, TRIALS, 'python');
      expect(py.completed).toBe(TRIALS);
      expect(py.errors).toBe(0);
      expect(entry.stated, `Python: stated ${entry.statedText} inside [${py.low}, ${py.high}]`).toBeGreaterThanOrEqual(py.low);
      expect(entry.stated).toBeLessThanOrEqual(py.high + 1e-12);
      const pyNull = await runBatch(page, entry.id, entry.pythonNullAttack, TRIALS, 'python');
      if (entry.kind === 'collision') expect(pyNull.success).toBe(0);
      else expect(Math.abs(pyNull.advantage!)).toBeLessThan(0.25);
      results.push({ ref: entry.ref, id: entry.id, kind: entry.kind, stated: entry.statedText, trials: TRIALS,
        reference: { measured: measuredOf(entry, ref), wilson95: [ref.low, ref.high] },
        null: { measured: measuredOf(entry, nul), wilson95: [nul.low, nul.high] },
        python: { measured: measuredOf(entry, py), wilson95: [py.low, py.high] },
        pythonNull: { measured: measuredOf(entry, pyNull), wilson95: [pyNull.low, pyNull.high] } });
    });
  }
});

test.describe('the same reference attacks against the sound constructions (mutation controls)', () => {
  test('every reference attack measures about zero when the weak construction is swapped for a sound one', async ({ page }) => {
    test.setTimeout(1_800_000);
    const built = await build({
      configFile: false,
      logLevel: 'silent',
      build: { lib: { entry: fileURLToPath(new URL('./mutants.fixture.ts', import.meta.url)), formats: ['es'] }, write: false, minify: false, cssCodeSplit: false },
    });
    const outputs = (Array.isArray(built) ? built : [built]).flatMap((item) => ('output' in item ? item.output : []));
    const chunk = outputs.find((item) => item.type === 'chunk');
    const css = outputs.find((item) => item.type === 'asset' && item.fileName.endsWith('.css'));
    if (!chunk || chunk.type !== 'chunk') throw new Error('The sound-construction fixture did not build');
    // A same-origin blank page: Chromium aborts when a sandboxed iframe is
    // created under an about:blank parent, so serve a real http document.
    await page.route('**/__mutation-fixture__.html', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><head><title>Mutation controls</title></head><body></body></html>' }));
    await page.goto('./__mutation-fixture__.html');
    await page.evaluate(async ({ source, style }) => {
      if (style) { const element = document.createElement('style'); element.textContent = style; document.head.append(element); }
      const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
      const fixture = await import(url) as typeof import('./mutants.fixture');
      fixture.mountSoundControls();
    }, { source: chunk.code, style: css && css.type === 'asset' ? String(css.source) : '' });
    for (const entry of REF_CASES) {
      const batch = await runBatch(page, entry.id, entry.attack);
      expect(batch.completed, entry.id).toBe(TRIALS);
      const measured = measuredOf(entry, batch);
      if (entry.kind === 'collision') expect(measured, entry.id).toBe(0);
      else expect(Math.abs(measured), entry.id).toBeLessThan(0.25);
      const pyBatch = await runBatch(page, entry.id, entry.pythonAttack, TRIALS, 'python');
      expect(pyBatch.completed, `${entry.id} (Python)`).toBe(TRIALS);
      const pyMeasured = measuredOf(entry, pyBatch);
      if (entry.kind === 'collision') expect(pyMeasured, `${entry.id} (Python)`).toBe(0);
      else expect(Math.abs(pyMeasured), `${entry.id} (Python)`).toBeLessThan(0.25);
      const record = results.find((row) => row.id === entry.id);
      const soundMutation = { measured, wilson95: [batch.low, batch.high] };
      const soundMutationPython = { measured: pyMeasured, wilson95: [pyBatch.low, pyBatch.high] };
      if (record) Object.assign(record, { soundMutation, soundMutationPython });
      else results.push({ ref: entry.ref, id: entry.id, soundMutation, soundMutationPython });
    }
    // The JavaScript runner removes its frame after every game; the Python
    // runner keeps one frame for the page, by design (Pyodide takes seconds to start).
    expect(await page.locator('iframe[title="Isolated student code runner"]').count()).toBe(0);
    expect(await page.locator('iframe').count()).toBeLessThanOrEqual(1);
  });
});

test.describe('fail-closed behaviour on a lecture exercise', () => {
  const cases: { name: string; id: string; source: string; message: RegExp }[] = [
    { name: 'over-budget query', id: 'prf-xor-key', source: 'async function attack(oracle) { for (let i = 0; i < 3; i++) await oracle.f(bytes(16)); return 1; }', message: /Over budget/ },
    { name: 'unequal-length LR pair', id: 'lr-ecb', source: 'async function attack(oracle) { await oracle.lr(bytes(16), bytes(32)); return 1; }', message: /Rejected: M0 has 16 bytes and M1 has 32/ },
    { name: 'code that throws', id: 'prf-mac-not-prf', source: 'async function attack(oracle) { throw new Error("student bug"); }', message: /student bug/ },
    { name: 'garbage return', id: 'prf-mac-not-prf', source: 'async function attack(oracle) { return "real"; }', message: /must return the number 0 or 1/ },
    { name: 'missing return', id: 'cr-md-fixed-point', source: 'async function attack(oracle) { const x1 = bytes(16); }', message: /without returning anything/ },
    { name: 'time limit', id: 'cr-dm-des', source: 'async function attack(oracle) { while (true) {} }', message: /time limit/ },
  ];
  for (const failure of cases) {
    test(`${failure.name}: the game is an error, not a win, and the page keeps working`, async ({ page }) => {
      await page.goto('./#student-adversary');
      await page.locator('#student-exercise').selectOption(failure.id);
      await useLanguage(page, 'javascript');
      await page.locator('#student-code').fill(failure.source);
      await page.locator('#student-trials').fill('10');
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 20_000 });
      await expect(page.locator('#student-state')).toContainText(failure.message);
      await expect(page.locator('#student-wins')).toHaveText('0');
      await expect(page.locator('#student-errors')).toHaveText('1');
      await expect(page.locator('#student-success')).toHaveText('—');
      await expect(page.locator('iframe')).toHaveCount(0);
      // The page keeps working: a valid program completes a fresh batch.
      const good = REF_CASES.find((entry) => entry.id === failure.id)!.nullAttack;
      await page.locator('#student-code').fill(good);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 60_000 });
    });
  }

  const pythonCases: { name: string; id: string; source: string; message: RegExp }[] = [
    { name: 'over-budget query', id: 'prf-xor-key', source: 'async def attack(oracle):\n    for _ in range(3):\n        await oracle.f(bytes(16))\n    return 1\n', message: /Over budget/ },
    { name: 'code that throws', id: 'prf-mac-not-prf', source: 'async def attack(oracle):\n    raise ValueError("student bug")\n', message: /Line 2: ValueError: student bug/ },
    { name: 'wrong return type', id: 'prf-mac-not-prf', source: 'async def attack(oracle):\n    return "real"\n', message: /must return the number 0 or 1/ },
    { name: 'wrong answer shape', id: 'cr-md-fixed-point', source: 'async def attack(oracle):\n    return {"x1": bytes(16)}\n', message: /x2/ },
    { name: 'missing return', id: 'cr-md-fixed-point', source: 'async def attack(oracle):\n    x1 = bytes(16)\n', message: /without returning anything/ },
    { name: 'forgotten await', id: 'prf-xor-key', source: 'async def attack(oracle):\n    y = oracle.f(bytes(16))\n    return 1 if y[0] == 0 else 0\n', message: /await/ },
    { name: 'time limit', id: 'cr-dm-des', source: 'async def attack(oracle):\n    while True:\n        pass\n', message: /time limit/ },
  ];
  for (const failure of pythonCases) {
    test(`Python ${failure.name}: the game is an error, not a win, and the page keeps working`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.goto('./#student-adversary');
      await page.locator('#student-exercise').selectOption(failure.id);
      await useLanguage(page, 'python');
      await page.locator('#student-code').fill(failure.source);
      await page.locator('#student-trials').fill('10');
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 120_000 });
      await expect(page.locator('#student-state')).toContainText(failure.message);
      await expect(page.locator('#student-wins')).toHaveText('0');
      await expect(page.locator('#student-errors')).toHaveText('1');
      await expect(page.locator('#student-success')).toHaveText('—');
      // The page keeps working: a valid Python program completes a fresh batch,
      // after a time limit too (the runner restarts).
      await page.locator('#student-code').fill(REF_CASES.find((entry) => entry.id === failure.id)!.pythonNullAttack);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
    });
  }

  test('X1 = X2 is rejected as a collision', async ({ page }) => {
    await page.goto('./#student-adversary');
    await page.locator('#student-exercise').selectOption('cr-md-fixed-point');
    await useLanguage(page, 'javascript');
    await page.locator('#student-code').fill('async function attack(oracle) { return { x1: bytes(16), x2: bytes(16) }; }');
    await page.locator('#student-step').click();
    await expect(page.locator('#student-trial')).toContainText('X1 = X2 IS NOT A COLLISION');
  });

  test('comparing byte arrays with === is flagged before running', async ({ page }) => {
    await page.goto('./#student-adversary');
    await useLanguage(page, 'javascript');
    await page.locator('#student-code').fill('async function attack(oracle) { const a = await oracle.f(bytes(16)); const b = await oracle.f(bytes(16)); return a === b ? 1 : 0; }');
    await expect(page.locator('#student-lint')).toContainText('Use equal(a, b)');
  });
});

test.afterAll(() => {
  if (!results.length) return;
  mkdirSync('docs/evidence', { recursive: true });
  const path = 'docs/evidence/lecture-exercises.json';
  // Merge by id so a partial run (e.g. --grep H10) keeps earlier rows.
  const previous = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { rows: Record<string, unknown>[] }).rows : [];
  const merged = [...previous.filter((row) => !results.some((fresh) => fresh.id === row.id)), ...results.map((fresh) => ({ ...previous.find((row) => row.id === fresh.id), ...fresh }))];
  const order = REF_CASES.map((entry) => entry.id);
  merged.sort((a, b) => order.indexOf(String(a.id)) - order.indexOf(String(b.id)));
  writeFileSync(path, JSON.stringify({
    schema: 'hidden-bit-lecture-evidence/v1',
    recordedAt: new Date().toISOString(),
    harness: 'Production page workspace (isolated iframe + worker per game); mutation rows use the same workspace bundle with sound constructions.',
    trialsPerBatch: TRIALS,
    rows: merged,
  }, null, 2) + '\n');
});

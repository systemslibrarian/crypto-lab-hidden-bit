import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { REF_CASES, type RefCase } from './ref-attacks';
import { mountCompatibilityWorkspace } from './mount-controls';
import { acceptance, assertAcceptedTotal, assertDisplayedBatch, type Batch, type Counts, type Role } from './statistical-plan';

/** Production Python coverage plus the unchanged optional JavaScript engine. */
const results: Record<string, unknown>[] = [];

export async function useLanguage(page: Page, language: 'python' | 'javascript'): Promise<void> {
  const choices = page.locator('input[name="student-language"]');
  if (await choices.count()) {
    await page.locator(`input[name="student-language"][value="${language}"]`).check();
  } else {
    // This is the published Python-only interface, not a missing-selector skip.
    expect(language, 'production supports Python only').toBe('python');
    await expect(page.locator('#challenge')).toHaveAttribute('data-language', 'python');
  }
}

async function runBatch(page: Page, id: string, source: string, trials: number, language: 'python' | 'javascript' = 'python'): Promise<Batch> {
  await page.locator('#student-exercise').selectOption(id);
  await useLanguage(page, language);
  await page.locator('#student-code').fill(source);
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', /complete|error/, { timeout: 600_000 });
  const state = await page.locator('#student-state').getAttribute('data-state');
  if (state !== 'complete') throw new Error(`${id}: batch did not complete: ${await page.locator('#student-state').textContent()}`);
  const advantageLocator = page.locator('#student-advantage');
  const advantageText = (await advantageLocator.count()) ? await advantageLocator.getAttribute('data-value') : null;
  return {
    completed: Number(await page.locator('#student-completed').textContent()),
    wins: Number(await page.locator('#student-wins').textContent()),
    errors: Number(await page.locator('#student-errors').textContent()),
    success: Number(await page.locator('#student-success').getAttribute('data-value')),
    advantage: advantageText === null ? undefined : Number(advantageText),
    low: Number(await page.locator('#student-interval').getAttribute('data-low')),
    high: Number(await page.locator('#student-interval').getAttribute('data-high')),
  };
}

interface Series extends Counts { batches: Batch[] }

async function runPlan(page: Page, entry: RefCase, role: Role, source: string, language: 'python' | 'javascript' = 'python'): Promise<Series> {
  const plan = acceptance(entry, role);
  const series: Series = { completed: 0, wins: 0, errors: 0, batches: [] };
  // Keep the published panel's 1,000-trial cap. H15 always runs exactly three
  // batches; no intermediate result determines whether another batch is run.
  for (let offset = 0; offset < plan.trials; offset += 1000) {
    const count = Math.min(1000, plan.trials - offset);
    const batch = await runBatch(page, entry.id, source, count, language);
    assertDisplayedBatch(entry, role, batch, count);
    series.completed += batch.completed;
    series.wins += batch.wins;
    series.errors += batch.errors;
    series.batches.push(batch);
  }
  assertAcceptedTotal(entry, role, series);
  return series;
}

const measuredOf = (entry: RefCase, counts: Counts): number => entry.kind === 'collision' ? counts.wins / counts.completed : 2 * counts.wins / counts.completed - 1;
const evidenceOf = (entry: RefCase, series: Series) => ({ trials: series.completed, wins: series.wins, errors: series.errors,
  measured: measuredOf(entry, series), batches: series.batches.map((batch) => ({ trials: batch.completed, wins: batch.wins, errors: batch.errors,
    measured: measuredOf(entry, batch), wilson95: [batch.low, batch.high] })) });

test.describe.configure({ mode: 'serial', retries: 0 });

test.describe('lecture exercises on the production page and shared JavaScript compatibility fixture', () => {
  for (const entry of REF_CASES) {
    test(`${entry.ref} ${entry.id}: independently predicted reference and null controls satisfy the predefined acceptance plan`, async ({ page }) => {
      test.setTimeout(900_000);
      await page.goto('./#challenge');
      const py = await runPlan(page, entry, 'reference', entry.pythonAttack);
      const pyNull = await runPlan(page, entry, 'null', entry.pythonNullAttack);

      // The production editor has no JavaScript selector. Keep real JS attacks
      // and the actual shared workspace/worker boundary in a test-only page.
      await mountCompatibilityWorkspace(page, 'weak');
      const ref = await runPlan(page, entry, 'reference', entry.attack, 'javascript');
      const nul = await runPlan(page, entry, 'null', entry.nullAttack, 'javascript');
      results.push({ ref: entry.ref, id: entry.id, kind: entry.kind, stated: entry.statedText,
        execution: { python: 'production page', reference: 'test-only shared workspace with weak construction' },
        acceptance: { reference: acceptance(entry, 'reference'), null: acceptance(entry, 'null') },
        reference: evidenceOf(entry, ref), null: evidenceOf(entry, nul),
        python: evidenceOf(entry, py), pythonNull: evidenceOf(entry, pyNull) });
    });
  }
});

test.describe('the same reference attacks against the sound constructions (mutation controls)', () => {
  test('every reference attack measures about zero when the weak construction is swapped for a sound one', async ({ page }) => {
    // 60 minutes: since H6 runs FF1 in both worlds (so timing cannot reveal the bit),
    // its 1,000 sound games do twice the FF1 work, and a busy machine needed more than 30.
    test.setTimeout(3_600_000);
    await mountCompatibilityWorkspace(page, 'sound');
    for (const entry of REF_CASES) {
      const batch = await runPlan(page, entry, 'sound', entry.attack, 'javascript');
      const pyBatch = await runPlan(page, entry, 'sound', entry.pythonAttack, 'python');
      const record = results.find((row) => row.id === entry.id);
      const sound = { soundAcceptance: acceptance(entry, 'sound'), soundMutation: evidenceOf(entry, batch), soundMutationPython: evidenceOf(entry, pyBatch) };
      if (record) Object.assign(record, sound);
      else results.push({ ref: entry.ref, id: entry.id, ...sound });
    }
    // JS destroys its frame after each game; Python may retain one warm host.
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
      await mountCompatibilityWorkspace(page, 'weak');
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
      await page.locator('#student-code').fill(REF_CASES.find((entry) => entry.id === failure.id)!.nullAttack);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 60_000 });
    });
  }

  const pythonCases: { name: string; id: string; source: string; message: RegExp }[] = [
    { name: 'over-budget query', id: 'prf-xor-key', source: 'def adversary(oracle) -> int:\n    for _ in range(3):\n        oracle.f(bytes(16))\n    return 1\n', message: /Over budget/ },
    { name: 'unequal-length LR pair', id: 'lr-ecb', source: 'def adversary(oracle) -> int:\n    oracle.lr(bytes(16), bytes(32))\n    return 1\n', message: /Rejected: M0 has 16 bytes and M1 has 32/ },
    { name: 'code that throws', id: 'prf-mac-not-prf', source: 'def adversary(oracle) -> int:\n    raise ValueError("student bug")\n', message: /Line 2: ValueError: student bug/ },
    { name: 'wrong return type', id: 'prf-mac-not-prf', source: 'def adversary(oracle) -> int:\n    return "real"\n', message: /must return the number 0 or 1/ },
    { name: 'wrong answer shape', id: 'cr-md-fixed-point', source: 'def attack(oracle) -> dict:\n    return {"x1": bytes(16)}\n', message: /x2/ },
    { name: 'missing return', id: 'cr-md-fixed-point', source: 'def attack(oracle) -> dict:\n    x1 = bytes(16)\n', message: /without returning anything/ },
    // Legacy async programs remain supported. Keep their missing-await guard;
    // the canonical synchronous calls above deliberately require no await.
    { name: 'forgotten await', id: 'prf-xor-key', source: 'async def attack(oracle):\n    y = oracle.f(bytes(16))\n    return 1 if y[0] == 0 else 0\n', message: /await/ },
    { name: 'time limit', id: 'cr-dm-des', source: 'def attack(oracle) -> dict:\n    while True:\n        pass\n', message: /time limit/ },
  ];
  for (const failure of pythonCases) {
    test(`Python ${failure.name}: the game is an error, not a win, and the page keeps working`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.goto('./#challenge');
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
      if (failure.name === 'time limit') await expect(page.locator('iframe')).toHaveCount(0);
      await page.locator('#student-code').fill(REF_CASES.find((entry) => entry.id === failure.id)!.pythonNullAttack);
      await page.locator('#student-run').click();
      await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
    });
  }

  test('X1 = X2 is rejected as a collision', async ({ page }) => {
    await page.goto('./#challenge');
    await page.locator('#student-exercise').selectOption('cr-md-fixed-point');
    await useLanguage(page, 'python');
    await page.locator('#student-code').fill('def attack(oracle) -> dict:\n    return {"x1": bytes(16), "x2": bytes(16)}\n');
    await page.locator('#student-step').click();
    await expect(page.locator('#student-trial')).toContainText('X1 = X2 IS NOT A COLLISION', { timeout: 120_000 });
  });

  test('comparing byte arrays with === is flagged before running', async ({ page }) => {
    await mountCompatibilityWorkspace(page, 'weak');
    await useLanguage(page, 'javascript');
    await page.locator('#student-code').fill('async function attack(oracle) { const a = await oracle.f(bytes(16)); const b = await oracle.f(bytes(16)); return a === b ? 1 : 0; }');
    await expect(page.locator('#student-lint')).toContainText('Use equal(a, b)');
  });

  test('Python byte identity is flagged before running', async ({ page }) => {
    await page.goto('./#challenge');
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    a = oracle.f(bytes(16))\n    b = oracle.f(bytes(16))\n    return 1 if a is b else 0\n');
    await expect(page.locator('#student-lint')).toContainText('Compare bytes with ==');
  });
});

test.describe('H6 cannot be won by timing the oracle', () => {
  test('a program that only times one batch of equal inputs wins about half its games', async ({ page }) => {
    test.setTimeout(600_000);
    // The outputs of 2,000 equal inputs carry no information in either world.
    // Before both worlds did the same work, the real world (FF1) took far longer,
    // and this program won 98 of 100 games. Now both worlds take as long, it
    // always answers 1, and its wins count the real-world games: Binomial(40, 1/2),
    // so 33 or more wins happens with probability below 3e-5.
    const source = [
      'import time',
      '',
      'def adversary(oracle) -> int:',
      '    start = time.perf_counter()',
      '    oracle.f([0] * 2000)',
      '    return 1 if time.perf_counter() - start > 0.03 else 0',
      '',
    ].join('\n');
    await page.goto('./#challenge');
    const batch = await runBatch(page, 'prf-ff1-small-domain', source, 40);
    expect(batch.completed).toBe(40);
    expect(batch.errors).toBe(0);
    expect(batch.wins).toBeLessThanOrEqual(32);
  });
});

test.afterAll(() => {
  if (!results.length) return;
  mkdirSync('docs/evidence', { recursive: true });
  const path = 'docs/evidence/lecture-exercises.json';
  const previousRecord = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as { schema: string; rows: Record<string, unknown>[] } : undefined;
  const previous = previousRecord?.schema === 'hidden-bit-lecture-evidence/v2' ? previousRecord.rows : [];
  const recordedAt = new Date().toISOString();
  const merged: Record<string, unknown>[] = [...previous.filter((row) => !results.some((fresh) => fresh.id === row.id)), ...results.map((fresh) => ({ ...fresh, recordedAt }))];
  const order = REF_CASES.map((entry) => entry.id);
  merged.sort((a, b) => order.indexOf(String(a.id)) - order.indexOf(String(b.id)));
  writeFileSync(path, JSON.stringify({
    schema: 'hidden-bit-lecture-evidence/v2',
    recordedAt: new Date().toISOString(),
    harness: 'Python references use the production page; JavaScript references and both sound controls use the same shared workspace in a test-only fixture.',
    samplingPlan: 'Predefined per-exercise counts and exact-binomial regression acceptance; displayed intervals remain Wilson95. H15 uses exactly three 1,000-trial batches with one aggregate decision. Every individual batch records actual counts and independently checked displayed endpoints.',
    rows: merged,
  }, null, 2) + '\n');
});

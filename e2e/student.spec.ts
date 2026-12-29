import { expect, test, type Page } from '@playwright/test';
import { boot } from './gate';
import { claimField, expectVerdict, readClaim } from './verdict-audit';

// Deterministic test fixture only. The installed application has no world
// selector: production games always sample their own bit with WebCrypto.
async function forceRealWorld(page: Page): Promise<void> {
  await page.evaluate(() => {
    const original = crypto.getRandomValues.bind(crypto);
    crypto.getRandomValues = ((array: Uint8Array<ArrayBuffer>) => {
      original(array);
      if (array instanceof Uint8Array && array.length === 1) array[0] = 1;
      return array;
    }) as typeof crypto.getRandomValues;
  });
}

async function enterStudent(page: Page): Promise<void> {
  await boot(page);
  await page.getByRole('tab', { name: 'Challenge' }).click();
  // The page opens on the first lecture-note exercise; these tests are about the original AES-ECB game.
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await expect(page.locator('#challenge')).toHaveAttribute('data-language', 'python');
  await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
}

test('the menu opens on the lecture-note games, with the two toy exercises last in a warm-up section', async ({ page }) => {
  await boot(page);
  await page.getByRole('tab', { name: 'Challenge' }).click();
  await expect(page.locator('#student-exercise')).toHaveValue('prf-xor-key');
  const groups = await page.locator('#student-exercise optgroup').evaluateAll((nodes) => nodes.map((node) => ({
    label: node.getAttribute('label'),
    ids: [...node.querySelectorAll('option')].map((option) => option.value),
  })));
  expect(groups.map((group) => group.label)).toEqual([
    'Lecture notes · PRF games', 'Lecture notes · encryption games', 'Lecture notes · collision games',
    'Lecture notes · encryption games: Dual Counter Mode',
    'Real vs random strings (original exercises)', 'Warm-up · toy parameters',
  ]);
  expect(groups.at(-2)!.ids).toEqual(['aes-ecb']);
  expect(groups.at(-1)!.ids).toEqual(['toy-ecb', 'leaked-bit']);
  for (const id of ['toy-ecb', 'leaked-bit']) {
    await page.locator('#student-exercise').selectOption(id);
    await expect(page.locator('#student-description')).toContainText('Warm-up with toy parameters, for practising oracle queries. The lecture-note exercises use full-size primitives and test how they are composed.');
  }
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await expect(page.locator('#student-description')).not.toContainText('Warm-up');
});

async function runBatch(page: Page, source: string, trials = 20): Promise<void> {
  await page.locator('#student-code').fill(source);
  await page.locator('#student-trials').fill(String(trials));
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
}

test('student exact game contract and public predictions follow the selected construction', async ({ page }) => {
  await enterStudent(page);
  await page.locator('#student-worked > summary').click();
  const expected = [
    { id: 'aes-ecb', contract: 'Send 16–128 bytes, in multiples of 16.', success: '1 − 2⁻¹²⁹', advantage: '1 − 2⁻¹²⁸' },
    { id: 'toy-ecb', contract: 'Send 1–16 block values, each an integer from 0 to 15.', success: '31/32 = 0.96875', advantage: '15/16 = 0.9375' },
    { id: 'leaked-bit', contract: 'Send exactly one byte: one integer from 0 to 255.', success: '3/4 = 0.75', advantage: '1/2 = 0.5' },
  ];
  for (const construction of expected) {
    await page.locator('#student-exercise').selectOption(construction.id);
    expect((await readClaim(page, 'student-contract')).text).toContain(construction.contract);
    const reference = await readClaim(page, 'student-reference');
    expect(reference.text).toContain(`Theoretical success: ${construction.success}.`);
    expect(reference.text).toContain(`Normalized advantage: ${construction.advantage}.`);
  }
  expect(await page.locator('#student-code').inputValue()).toContain('This starter guesses');
});

test('student completed ledger and interval match independent trial accounting', async ({ page }) => {
  await enterStudent(page);
  await forceRealWorld(page);
  await page.locator('#student-prediction').fill('98');
  await runBatch(page, "def adversary(oracle) -> int:\n    c = oracle.encrypt(bytes(32))\n    return 1 if c[:16] == c[16:32] else 0\n");
  const ledger = await readClaim(page, 'student-ledger');
  for (const [field, expected] of [['Completed', '20'], ['Wins', '20'], ['Losses', '0'], ['Errors', '0'], ['Interrupted', '0'], ['Attempted', '20']]) {
    expect(claimField(ledger, field!), `student-ledger ${field}`).toBe(expected);
  }
  const estimate = await readClaim(page, 'student-estimate');
  expect(estimate.text).toContain('100.00%');
  expect(estimate.text).toContain('1.0000');
  expect(estimate.text).toContain('Measured minus predicted: 2.00 percentage points');
  expect(Number(await page.locator('#student-success').getAttribute('data-value'))).toBe(1);
  expect(Number(await page.locator('#student-advantage').getAttribute('data-value'))).toBe(1);
  // Wilson's endpoint has this independent closed form when all n trials win.
  const z = 1.959963984540054;
  const expectedLowerAdvantage = 2 * 20 / (20 + z * z) - 1;
  expect(Number(await page.locator('#student-interval').getAttribute('data-low'))).toBeCloseTo(expectedLowerAdvantage, 12);
  expect(Number(await page.locator('#student-interval').getAttribute('data-high'))).toBeCloseTo(1, 12);
});

test('student state and last-game verdict follow the committed guess', async ({ page }) => {
  await enterStudent(page);
  await forceRealWorld(page);
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    return 1\n");
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await expectVerdict(page, 'student-state', { text: 'ONE GAME COMPLETED', state: 'neutral' });
  await expectVerdict(page, 'student-trial', { text: 'GUESS MATCHED THE WORLD', state: 'neutral' });
  await expect(page.locator('#student-trial-icon')).toHaveText('✓');
  await expect(page.locator('#student-trial-icon')).toHaveAttribute('data-result', 'met');
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    return 0\n");
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await expectVerdict(page, 'student-state', { text: 'ONE GAME COMPLETED', state: 'neutral' });
  await expectVerdict(page, 'student-trial', { text: 'GUESS DID NOT MATCH', state: 'neutral' });
  await expect(page.locator('#student-trial-icon')).toHaveText('×');
  await expect(page.locator('#student-trial-icon')).toHaveAttribute('data-result', 'missed');
  await runBatch(page, "def adversary(oracle) -> int:\n    return 1\n", 10);
  await expectVerdict(page, 'student-state', { text: 'BATCH COMPLETE', state: 'neutral' });
});

test('student transcript preserves the submitted queries and their order', async ({ page }) => {
  await enterStudent(page);
  await forceRealWorld(page);
  await page.locator('#student-exercise').selectOption('toy-ecb');
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    a = oracle.encrypt([5, 5])\n    b = oracle.encrypt([7, 9])\n    return 1 if a[0] == a[1] and b[0] != b[1] else 0\n");
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  const transcript = await readClaim(page, 'student-trace');
  expect(transcript.text).toContain('Query 1');
  expect(transcript.text).toContain('Query 2');
  expect(transcript.text).not.toContain('Query 3');
  // Rejection-sampled Fisher–Yates with all shuffle draws equal to 1 gives
  // [0,2,3,...,15,1]. These are fixed expected values, not read-back oracles.
  expect(transcript.text).toContain('[5, 5] (four-bit blocks)');
  expect(transcript.text).toContain('[6, 6] (four-bit blocks)');
  expect(transcript.text).toContain('[7, 9] (four-bit blocks)');
  expect(transcript.text).toContain('[8, a] (four-bit blocks)');
});

test('student errors and query-limit violations terminate batches without a selected-sample estimate', async ({ page }) => {
  await enterStudent(page);
  for (const source of [
    "def adversary(oracle) -> int:\n    return 2\n",
    "def adversary(oracle) -> int:\n    for _ in range(9):\n        oracle.encrypt(bytes(16))\n    return 1\n",
    "def adversary(oracle) -> int:\n    try:\n        oracle.encrypt([256])\n    except Exception:\n        pass\n    return 1\n",
  ]) {
    await page.locator('#student-code').fill(source);
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 120_000 });
    await expect(page.locator('#student-errors')).toHaveText('1');
    await expect(page.locator('#student-attempted')).toHaveText('1');
    await expect(page.locator('#student-completed')).toHaveText('0');
    await expect(page.locator('#student-success')).toHaveText('—');
    await expect(page.locator('#student-interval')).not.toHaveAttribute('data-low');
    await expect(page.locator('#student-run')).toBeEnabled();
  }
});

test('student negative advantage remains signed and editing retires old results', async ({ page }) => {
  await enterStudent(page);
  await forceRealWorld(page);
  await runBatch(page, "def adversary(oracle) -> int:\n    return 0\n", 10);
  expect(Number(await page.locator('#student-advantage').getAttribute('data-value'))).toBe(-1);
  await expect(page.locator('#student-advantage')).toHaveText('-1.0000');
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    return 1\n");
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
  await expect(page.locator('#student-success')).toHaveText('—');
  await expect(page.locator('#student-completed')).toHaveText('0');
  await page.goto('#student-adversary'); // published legacy link remains valid
  await expect(page).toHaveURL(/#challenge$/);
  await expect(page.getByRole('tab', { name: 'Challenge' })).toHaveAttribute('aria-selected', 'true');
});

test('student infinite programs can be stopped and do not report a completed experiment', async ({ page }) => {
  await enterStudent(page);
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    while True:\n        pass\n");
  await page.locator('#student-run').click();
  await expect(page.locator('#student-attempted')).toHaveText('1', { timeout: 120_000 });
  await page.locator('#student-stop').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'stopped');
  await expect(page.locator('#student-interrupted')).toHaveText('1');
  await expect(page.locator('#student-errors')).toHaveText('0');
  await expect(page.locator('#student-success')).toHaveText('—');
  await expect(page.locator('#student-run')).toBeEnabled();
});

test('hints open one at a time, stay open for their own exercise, and are never shown unasked', async ({ page }) => {
  await enterStudent(page);
  const items = page.locator('#student-hint-list > li');
  const next = page.locator('#student-hint-next');
  await expect(items).toHaveCount(0);
  await expect(next).toHaveText('Show hint 1 of 3: where to look');
  await next.press('Enter');
  await expect(items).toHaveCount(1);
  await expect(next).toHaveText('Show hint 2 of 3: the key idea');
  await expect(next).toBeFocused();
  await page.locator('#student-exercise').selectOption('prf-xor-key');
  await expect(items).toHaveCount(0);
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await expect(items).toHaveCount(1);
  await next.press('Enter');
  await next.press('Enter');
  await expect(items).toHaveCount(3);
  await expect(next).toBeHidden();
  await expect(items.last()).toBeFocused();
  expect(await page.locator('#student-hints').evaluate((hints) => hints.nextElementSibling?.id)).toBe('student-worked');
  // Every exercise in the menu offers them.
  for (const id of await page.locator('#student-exercise option').evaluateAll((all) => all.map((option) => (option as HTMLOptionElement).value))) {
    await page.locator('#student-exercise').selectOption(id);
    await expect(page.locator('#student-hints')).toBeVisible();
  }
});

test('a batch no better than guessing says what to do next, and a working attack is left alone', async ({ page }) => {
  await enterStudent(page);
  const nudge = page.locator('#student-nudge');
  await expect(nudge).toBeHidden();
  await runBatch(page, "def adversary(oracle) -> int:\n    return 0\n", 100);
  await expect(nudge).toContainText('did not ask the oracle anything');
  await expect(nudge).toContainText('hints just above the solution');
  await runBatch(page, "def adversary(oracle) -> int:\n    oracle.encrypt(bytes(32))\n    return 0\n", 100);
  await expect(nudge).toContainText('returned 0 in every game');
  await runBatch(page, "def adversary(oracle) -> int:\n    a, b = blocks(oracle.encrypt(bytes(32)))\n    return 0 if a == b else 1\n", 100);
  await expect(nudge).toContainText('may be swapped');
  await runBatch(page, "def adversary(oracle) -> int:\n    a, b = blocks(oracle.encrypt(bytes(32)))\n    return 1 if a == b else 0\n", 100);
  await expect(nudge).toBeHidden();
  // One game is not a measurement, so it gives no nudge.
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    return 0\n");
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await expect(nudge).toBeHidden();
});

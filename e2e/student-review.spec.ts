import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { boot } from './gate';
import { readClaim } from './verdict-audit';

async function enter(page: Page): Promise<void> {
  await boot(page);
  await page.getByRole('tab', { name: 'Challenge' }).click();
  // The page opens on the first lecture-note exercise; these tests are about the original games.
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await expect(page.locator('#challenge')).toHaveAttribute('data-language', 'python');
  await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
}

// Parent-only regression fixture, installed after boot. The first twenty games
// have a random-world response with odd low bit; the next has a real response
// with even low bit. This is an intentionally selected prefix, not a random
// sample used to justify a cryptographic prediction. Worker entropy is separate.
async function twentyCompletionsThenAbstention(page: Page): Promise<void> {
  await page.evaluate(() => {
    const original = crypto.getRandomValues.bind(crypto);
    let draw = 0;
    crypto.getRandomValues = ((array: Uint8Array<ArrayBuffer>) => {
      original(array);
      if (array instanceof Uint8Array && array.length === 1) {
        const game = Math.floor(draw / 3);
        const field = draw++ % 3;
        array[0] = field === 0 ? Number(game >= 20) : field === 1 ? 0 : 1;
      }
      return array;
    }) as typeof crypto.getRandomValues;
  });
}

async function alternatingBits(page: Page): Promise<void> {
  await page.evaluate(() => {
    const original = crypto.getRandomValues.bind(crypto);
    let draw = 0;
    crypto.getRandomValues = ((array: Uint8Array<ArrayBuffer>) => {
      original(array);
      // AES uses one-byte draws only for the bit. Keys and runtime tokens are
      // sixteen bytes and retain normal entropy. These attacks make no query.
      if (array instanceof Uint8Array && array.length === 1) array[0] = draw++ % 2;
      return array;
    }) as typeof crypto.getRandomValues;
  });
}

test('abstention, invalid queries and timeouts invalidate the whole fixed batch', async ({ page }) => {
  test.setTimeout(360_000);
  for (const abstain of [
    `raise ValueError('I abstain')`,
    `try:
    oracle.encrypt([256])
except Exception:
    pass
return 0`,
    `while True:
    pass`,
  ]) {
    await enter(page);
    await page.locator('#student-exercise').selectOption('leaked-bit');
    await twentyCompletionsThenAbstention(page);
    await page.locator('#student-code').fill(`def adversary(oracle) -> int:
    c = oracle.encrypt([0])
    if (c[0] & 1) == 0:
        ${abstain.replace(/\n/g, "\n        ")}
    return 0
`);
    await page.locator('#student-trials').fill('1000');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 120_000 });
    await expect(page.locator('#student-completed')).toHaveText('20');
    await expect(page.locator('#student-wins')).toHaveText('20');
    await expect(page.locator('#student-errors')).toHaveText('1');
    await expect(page.locator('#student-attempted')).toHaveText('21');
    const estimate = await readClaim(page, 'student-estimate');
    expect(estimate.text, 'abstention must invalidate the entire requested 1000-game batch').toContain('No batch estimate');
    await expect(page.locator('#student-success')).toHaveText('—');
    await expect(page.locator('#student-advantage')).toHaveText('—');
    await expect(page.locator('#student-interval')).not.toHaveAttribute('data-low');
    // If errors were omitted, these twenty selected wins would produce a lower
    // success endpoint > 0.75. Such a completed-sample claim is forbidden here.
    expect(20 / (20 + 1.959963984540054 ** 2)).toBeGreaterThan(0.75);
    await expect(page.locator('#student-batches-failed')).toHaveText('1');
  }
});

test('per-world table independently accounts for both constant guesses and conditional gap', async ({ page }) => {
  await enter(page);
  await alternatingBits(page);
  for (const guess of [1, 0]) {
    await page.locator('#student-code').fill(`def adversary(oracle) -> int:
    return ${guess}
`);
    await page.locator('#student-trials').fill('20');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
    const claim = await readClaim(page, 'student-world-counts');
    // The shared table names the actual bits. In a left-or-right game both
    // worlds contain real ciphertexts, so "Real" is not a generic bit label.
    expect(claim.text).toContain('Bit 1');
    expect(claim.text).toContain('Bit 0');
    for (const bit of [0, 1]) {
      await expect(page.locator(`#student-bit${bit}-total`)).toHaveText('10');
      await expect(page.locator(`#student-bit${bit}-guess${guess}`)).toHaveText('10');
      await expect(page.locator(`#student-bit${bit}-guess${1 - guess}`)).toHaveText('0');
      expect(Number(await page.locator(`#student-guess1-given-bit${bit}`).getAttribute('data-value'))).toBe(guess);
    }
    expect(Number(await page.locator('#student-conditional-gap').getAttribute('data-value'))).toBe(0);
    await expect(page.locator('#student-wins')).toHaveText('10');
    expect(Number(await page.locator('#student-advantage').getAttribute('data-value'))).toBe(0);
  }
});

test('batch history survives settings changes and returning to the same code and construction', async ({ page }) => {
  await enter(page);
  await alternatingBits(page);
  const source = "def adversary(oracle) -> int:\n    return 1\n";
  await page.locator('#student-code').fill(source);
  for (let batch = 1; batch <= 2; batch += 1) {
    await page.locator('#student-trials').fill(String(10 * batch));
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
    await readClaim(page, 'student-batches');
    await expect(page.locator('#student-batches-attempted')).toHaveText(String(batch));
    await expect(page.locator('#student-batches-completed')).toHaveText(String(batch));
  }
  await expect(page.locator('#student-batch-warning')).toContainText('Selecting');
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await expect(page.locator('#student-batches-attempted')).toHaveText('2');
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    return 0\n");
  await expect(page.locator('#student-batches-attempted')).toHaveText('0');
  await page.locator('#student-code').fill(source);
  await expect(page.locator('#student-batches-attempted')).toHaveText('2');
  await page.locator('#student-exercise').selectOption('toy-ecb');
  await expect(page.locator('#student-batches-attempted')).toHaveText('0');
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await expect(page.locator('#student-batches-attempted')).toHaveText('2');
  await page.locator('#student-prediction').fill('50');
  await expect(page.locator('#student-batches-attempted')).toHaveText('2');
});

test('exposed-bit extension preserves the one-query prediction and runs eight oracle queries', async ({ page }) => {
  await enter(page);
  await page.locator('#student-exercise').selectOption('leaked-bit');
  await page.locator('#student-worked > summary').click();
  const reference = await readClaim(page, 'student-reference');
  expect(reference.text).toContain('3/4 = 0.75');
  expect(reference.text).toContain('1/2 = 0.5');
  expect(reference.text).toContain('511/512');
  expect(reference.text).toContain('255/256');
  expect(reference.text).toContain('not an upper bound');
  // The explanatory paragraph mentions the two-query strategy separately.
  // Inspect the eight-query prediction field itself so a correct explanation
  // cannot conceal a corrupted displayed prediction.
  await expect(page.locator('#student-extension-values')).toHaveText(
    'Theoretical success: 1 − 2⁻⁹ = 511/512. Normalized advantage: 1 − 2⁻⁸ = 255/256.',
  );
  await page.locator('#student-load-extension').click();
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await expect(page.locator('#student-trace .student-query')).toHaveCount(8);
  await expect(page.locator('#student-success')).toHaveText('—');
});

test('completed exports retain code counts history and post-guess evidence while edits retire them', async ({ page }) => {
  await enter(page);
  await alternatingBits(page);
  const source = "def adversary(oracle) -> int:\n    return 1\n";
  await page.locator('#student-code').fill(source);
  await page.locator('#student-trials').fill('20');
  await expect(page.locator('#student-export')).toBeDisabled();
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
  const downloading = page.waitForEvent('download');
  await page.locator('#student-export').click();
  const path = await (await downloading).path();
  if (!path) throw new Error('The completed experiment download was not available');
  const record = JSON.parse(readFileSync(path, 'utf8'));
  expect(record.code).toBe(source);
  expect(record.configuration.requestedTrials).toBe(20);
  expect(record.counts).toMatchObject({ attempted: 20, completed: 20, wins: 10, errors: 0, interrupted: 0 });
  expect(record.batchesWithSameCode).toEqual({ attempted: 1, completed: 1, failed: 0, stopped: 0 });
  expect(record.perWorldCounts).toEqual([[0, 10], [0, 10]]);
  expect(record.statistics.successRate).toBe(0.5);
  expect(record.statistics.signedAdvantage).toBe(0);
  expect(record.lastGame.distinguishing).toEqual({ bit: 1, guess: 1 });
  expect(record.lastGame.record).not.toHaveProperty('key');
  expect(record.lastGame.record).not.toHaveProperty('permutation');
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    while True:\n        pass\n");
  await expect(page.locator('#student-export')).toBeDisabled();
  await page.locator('#student-run').click();
  await expect(page.locator('#student-attempted')).toHaveText('1');
  await page.locator('#student-stop').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'stopped');
  await expect(page.locator('#student-batches-attempted')).toHaveText('1');
  await expect(page.locator('#student-batches-stopped')).toHaveText('1');
  await expect(page.locator('#student-interrupted')).toHaveText('1');
  await expect(page.locator('#student-success')).toHaveText('—');
  await expect(page.locator('#student-export')).toBeDisabled();
});

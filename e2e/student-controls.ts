import { expect, type Page } from '@playwright/test';

/** Every construction and every distinct rendered student-program state. */
export async function driveStudentStates(page: Page, visit: (label: string) => Promise<void>): Promise<void> {
  await page.getByRole('tab', { name: 'Challenge' }).click();
  await visit('student initial editor (Python)');
  await page.locator('#student-python-reference > summary').click();
  await visit('student Python quick reference open');
  await page.locator('#student-share').click();
  await visit('student share link shown');
  await page.locator('#student-code').fill('# ' + 'x'.repeat(9000));
  await page.locator('#student-share').click();
  await visit('student share link refused as too long');
  await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
  await page.locator('#student-reset').click();
  await visit('student Python-only editor restored');
  const mine = await page.evaluate(() => window.location.hash);
  await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return 0  # mine\n');
  await page.evaluate(() => {
    const program = JSON.stringify({ v: 1, e: 'aes-ecb', l: 'python', c: 'def adversary(oracle) -> int:\n    return 1\n' });
    window.location.hash = `#share=${btoa(program).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
  });
  await expect(page.locator('#student-share-load')).toBeVisible();
  await visit('student shared program offered beside the reader’s own');
  await page.evaluate((hash) => { window.history.replaceState(null, '', hash || window.location.pathname); }, mine);
  await page.locator('#student-reset').click();
  // The page opens on a lecture-note exercise; visit the original three too.
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await page.locator('#student-worked > summary').click();
  for (const exercise of ['aes-ecb', 'toy-ecb', 'leaked-bit']) {
    await page.locator('#student-exercise').selectOption(exercise);
    await page.locator('#student-load-worked').click();
    await page.locator('#student-step').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
    await visit(`student worked single game: ${exercise}`);
  }
  await page.locator('#student-load-extension').click();
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await visit('student eight-query extension');
  await page.locator('#student-load-worked').click();
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-prediction').fill('75');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
  await visit('student complete batch and prediction');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
  await visit('student repeated-batch selection warning');
  await page.locator('#student-prediction').fill('50');
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
  await visit('student result retired by prediction edit');
  await page.locator('#student-trials').fill('9');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toContainText('INPUT REFUSED');
  await visit('student invalid trial count');
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    return 2\n");
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toContainText('RUN DID NOT COMPLETE');
  await visit('student invalid return value');
  await page.locator('#student-code').fill("def adversary(oracle) -> int:\n    while True:\n        pass\n");
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('#student-attempted')).toHaveText('1');
  await page.locator('#student-stop').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'stopped');
  await visit('student explicitly interrupted program');
  await page.locator('#student-reset').click();
  await page.locator('#student-prediction').fill('');
  for (const label of ['one hint open', 'two hints open', 'all hints open']) {
    await page.locator('#student-hint-next').click();
    await visit(`student ${label}`);
  }
  // 100 games: a batch in which only one world comes up would give no nudge.
  await page.locator('#student-trials').fill('100');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
  await expect(page.locator('#student-nudge')).toBeVisible();
  await visit('student batch no better than guessing');
  await page.locator('.student-classroom > summary').click();
  await visit('student restored starter and classroom questions');
}

import { expect, type Page } from '@playwright/test';

/** Every construction and every distinct rendered student-program state. */
export async function driveStudentStates(page: Page, visit: (label: string) => Promise<void>): Promise<void> {
  await page.getByRole('tab', { name: 'Write an adversary' }).click();
  await visit('student initial editor (Python)');
  await page.locator('#student-python-reference > summary').click();
  await visit('student Python quick reference open');
  await page.locator('#student-share').click();
  await visit('student share link shown');
  await page.locator('#student-code').fill('# ' + 'x'.repeat(9000));
  await page.locator('#student-share').click();
  await visit('student share link refused as too long');
  await page.locator('input[name="student-language"][value="javascript"]').check();
  await visit('student initial editor (JavaScript)');
  // The page opens on a lecture-note exercise, which has no public worked attack.
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await page.locator('#student-worked > summary').click();
  for (const exercise of ['aes-ecb', 'toy-ecb', 'leaked-bit']) {
    await page.locator('#student-exercise').selectOption(exercise);
    await page.locator('#student-load-worked').click();
    await page.locator('#student-step').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step');
    await visit(`student worked single game: ${exercise}`);
  }
  await page.locator('#student-load-extension').click();
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step');
  await visit('student eight-query extension');
  await page.locator('#student-load-worked').click();
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-prediction').fill('75');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete');
  await visit('student complete batch and prediction');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete');
  await visit('student repeated-batch selection warning');
  await page.locator('#student-prediction').fill('50');
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
  await visit('student result retired by prediction edit');
  await page.locator('#student-trials').fill('9');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toContainText('INPUT REFUSED');
  await visit('student invalid trial count');
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-code').fill('async function attack() { return 2; }');
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toContainText('RUN DID NOT COMPLETE');
  await visit('student invalid return value');
  await page.locator('#student-code').fill('async function attack() { while (true) {} }');
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('#student-attempted')).toHaveText('1');
  await page.locator('#student-stop').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'stopped');
  await visit('student explicitly interrupted program');
  await page.locator('#student-reset').click();
  await page.locator('#student-prediction').fill('');
  await page.locator('.student-classroom > summary').click();
  await visit('student restored starter and classroom questions');
}

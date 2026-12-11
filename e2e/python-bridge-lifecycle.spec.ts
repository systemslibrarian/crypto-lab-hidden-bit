import { expect, test } from '@playwright/test';
import { boot } from './gate';

const failures = [
  {
    title: 'a legacy Python oracle call without await is rejected even when its value is unused',
    source: 'async def attack(oracle):\n    oracle.f(bytes(16))\n    return 0\n',
    message: /Await every oracle\.f call/,
  },
  {
    title: 'a caught local Python wire-encoding error cannot become a scored game',
    source: 'def adversary(oracle) -> int:\n    try:\n        oracle.f(object())\n    except Exception:\n        pass\n    return 0\n',
    message: /cannot send a value of type object/,
  },
];

for (const failure of failures) {
  test(`FAIL-CLOSED: ${failure.title}`, async ({ page }) => {
    test.setTimeout(180_000);
    await boot(page);
    await page.getByRole('tab', { name: 'Challenge' }).click();
    await page.locator('#student-code').fill(failure.source);
    await page.locator('#student-trials').fill('10');
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 120_000 });
    await expect(page.locator('#student-state')).toContainText(failure.message);
    await expect(page.locator('#student-completed')).toHaveText('0');
    await expect(page.locator('#student-errors')).toHaveText('1');
    await expect(page.locator('#student-attempted')).toHaveText('1');
    await expect(page.locator('#student-success')).toHaveText('—');
    await expect(page.locator('iframe[title="Isolated Python runner"]')).toHaveCount(0);
    await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    oracle.f(bytes(16))\n    return 0\n');
    await page.locator('#student-step').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
    await expect(page.locator('#student-completed')).toHaveText('1');
  });
}

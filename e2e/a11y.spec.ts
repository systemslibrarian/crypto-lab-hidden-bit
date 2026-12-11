import { expect, test } from '@playwright/test';
import { boot, driveAllStates, NARROW, watchPageErrors } from './gate';

test('zero WCAG 2.1 A/AA violations across real desktop states', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchPageErrors(page);
  await boot(page);
  await driveAllStates(page, 'desktop');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('zero WCAG 2.1 A/AA violations across real 380px states', async ({ page }) => {
  test.setTimeout(300_000);
  const errors = watchPageErrors(page);
  await page.setViewportSize(NARROW);
  await boot(page);
  await driveAllStates(page, '380px');
  expect(errors, errors.join('\n')).toEqual([]);
});

for (const narrow of [false, true]) {
  test(`zero WCAG 2.1 A/AA violations with a light system preference at ${narrow ? '380px' : 'desktop'}`, async ({ page }) => {
    test.setTimeout(300_000);
    const errors = watchPageErrors(page);
    await page.emulateMedia({ colorScheme: 'light' });
    if (narrow) await page.setViewportSize(NARROW);
    await boot(page);
    // Hidden Bit's existing theme contract is dark-only. A light system
    // preference must preserve that contract and all contrast/focus checks.
    await driveAllStates(page, `${narrow ? '380px' : 'desktop'} / light preference`);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

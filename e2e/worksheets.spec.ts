import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/** The printable worksheets: every lecture exercise, the credits, solutions only in the instructor version. */
for (const [name, path] of [['student', 'worksheets/'], ['instructor', 'worksheets/instructor.html']] as const) {
  test(`the ${name} worksheet renders H1–H15 with the credits and has no WCAG A/AA violations`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('.ws-exercise')).toHaveCount(15);
    await expect(page.locator('.ws-header')).toContainText('Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).');
    await expect(page.locator('.ws-header a[href="https://cseweb.ucsd.edu/~mihir/teaching.html"]')).toHaveCount(1);
    await expect(page.locator('.ws-solution')).toHaveCount(name === 'instructor' ? 15 : 0);
    await expect(page.locator('.ws-work')).toHaveCount(name === 'instructor' ? 0 : 15);
    await expect(page.locator('#ws-ror-dcm-v2')).toContainText('Donescu');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
}

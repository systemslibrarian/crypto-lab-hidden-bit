import { expect, test, type Page } from '@playwright/test';
import { boot } from './gate';

/** Each cell of the exhibit strip: the tab's name (its number is aria-hidden) and the panel it opens. */
const CELLS = [
  ['Hidden-bit game', 'panel-cpa'],
  ['CCA2 oracle', 'panel-cca'],
  ['Signature oracle', 'panel-forgery'],
  ['PRP / PRF', 'panel-switching'],
  ['DDH reduction Advanced', 'panel-reduction'],
  ['Multi-key toy', 'panel-multi-key'],
  ['Hybrid proof Advanced', 'panel-hybrid-proof'],
  ['Target collisions Advanced', 'panel-tcr'],
  ['Challenge', 'challenge'],
  ['Blum–Micali Advanced', 'panel-blum-micali'],
] as const;

/** How far the panel's top sits below the sticky top bar; a landed panel is just under it. */
const gapUnderBar = (page: Page, id: string): Promise<number> => page.evaluate((panel) =>
  document.getElementById(panel)!.getBoundingClientRect().top - document.querySelector('.cl-topbar')!.getBoundingClientRect().bottom, id);

async function expectLanded(page: Page, id: string): Promise<void> {
  await expect(page.locator(`#${id}`)).toBeVisible();
  await expect.poll(() => gapUnderBar(page, id), { message: `#${id} lands just under the top bar` }).toBeGreaterThanOrEqual(0);
  await expect.poll(() => gapUnderBar(page, id), { message: `#${id} lands just under the top bar` }).toBeLessThanOrEqual(40);
}

for (const width of [1280, 380]) {
  test(`the exhibit strip names, numbers and opens every exhibit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await boot(page);
    await expect(page.locator('.exhibit-strip-num')).toHaveText(CELLS.map((_, index) => String(index + 1).padStart(2, '0')));
    for (const [name, panel] of CELLS) {
      const tab = page.getByRole('tab', { name, exact: true });
      await tab.click();
      await expect(tab).toHaveAttribute('aria-selected', 'true');
      await expectLanded(page, panel);
      await expect(page.locator('main > [role="tabpanel"]:visible')).toHaveCount(1);
    }
  });
}

test('arrow keys, Home and End move along the strip and keep the focused tab in view', async ({ page }) => {
  await boot(page);
  const tab = (index: number) => page.getByRole('tab', { name: CELLS[index]![0], exact: true });
  await tab(0).focus();
  for (const [key, index] of [['ArrowRight', 1], ['End', 9], ['ArrowRight', 0], ['ArrowLeft', 9], ['Home', 0]] as const) {
    await page.keyboard.press(key);
    await expect(tab(index)).toBeFocused();
    await expect(tab(index)).toHaveAttribute('aria-selected', 'true');
    await expect(tab(index)).toBeInViewport();
    await expect(page.locator(`#${CELLS[index]![1]}`)).toBeVisible();
  }
});

test('the Challenge callout and the hero link land on the Challenge', async ({ page }) => {
  for (const link of ['.challenge-callout a', '.cl-hero-desc a[href="#student-adversary"]']) {
    await page.goto('about:blank');
    await boot(page);
    await page.locator(link).click();
    await expect(page.getByRole('tab', { name: 'Challenge', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expectLanded(page, 'challenge');
  }
});

test('a beginner path link opens its exhibit and keeps the strip in view with its tab focused', async ({ page }) => {
  await boot(page);
  await page.locator('.beginner-route a[data-route-tab="tab-cca"]').click();
  await expect(page.locator('#panel-cca')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'CCA2 oracle', exact: true })).toBeFocused();
  await expect(page.locator('.exhibit-strip')).toBeInViewport({ ratio: 1 });
});

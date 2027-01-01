import { expect, test } from '@playwright/test';
import { boot } from './gate';
import { formatUnmarked, unmarkedVerdicts } from './verdict-audit';

/**
 * Further reading on the lecture-note cards (src/game/lecture/reading.ts, with
 * each citation and DOI from src/reading.json).
 * The card prints the citation and links the DOI; the DOI itself stays out of
 * the card's text, because the card is inside the audited result region.
 */
const WITH_READING = ['prf-feistel-2', 'prf-ff1-small-domain', 'lr-ecb', 'ror-xor-chain', 'ror-cbc-chained-iv', 'cr-cipher-as-hash', 'cr-dm-des', 'ror-dcm-v1', 'ror-dcm-v2'];

for (const id of WITH_READING) {
  test(`${id}: the card cites its paper, links the DOI and renders nothing unmarked`, async ({ page }) => {
    await boot(page);
    await page.getByRole('tab', { name: 'Challenge' }).click();
    await page.locator('#student-exercise').selectOption(id);
    await expect(page.locator('.student-card-links a[href^="https://doi.org/"]').first()).toBeVisible();
    await expect(page.getByText(/^Read: /).first()).toBeVisible();
    const findings = await unmarkedVerdicts(page);
    expect(findings, formatUnmarked(findings)).toEqual([]);
  });
}

test('the worksheet prints each DOI and closes with the further-reading list', async ({ page }) => {
  for (const version of ['worksheets/', 'worksheets/instructor.html']) {
  await page.goto(version);
  await expect(page.locator('#ws-prf-feistel-2 .ws-doi')).toHaveText('doi:10.1137/0217022');
  const reading = page.locator('.ws-reading');
  await expect(reading.getByRole('heading', { name: 'Further reading' })).toBeVisible();
  await expect(reading.locator('ul.ws-links')).toHaveAttribute('data-component-release', '2026.12.29.1');
  await expect(reading.locator('.ws-doi')).toHaveText([
    'doi:10.1137/0217022',
    'doi:10.1145/2976749.2978390',
    'doi:10.1109/SFCS.1997.646128',
    'doi:10.1007/3-540-45708-9_21',
    'doi:10.1007/3-540-44987-6_32',
  ]);
  expect(await reading.evaluate((section) => section.parentElement?.lastElementChild === section)).toBe(true);
  }
});

test('the page has a visible further-reading section listing every paper with its DOI', async ({ page }) => {
  for (const preference of ['light', 'dark'] as const) {
  await page.emulateMedia({ colorScheme: preference });
  await boot(page);
  // Generated from src/reading.json by scripts/reading-sync.mjs.
  const section = page.locator('#further-reading');
  expect(await section.evaluate((element) => element.closest('main') === null)).toBe(true);
  // The generated list carries no component release; the Challenge that the list serves does.
  await expect(page.locator('#challenge')).toHaveAttribute('data-runner-release', '2026.12.29.1');
  await expect(section.getByRole('heading', { name: 'Further reading', exact: true })).toBeVisible();
  await expect(section.locator('a[href^="https://doi.org/"]')).toHaveText([
    'doi:10.1016/0022-0000(84)90070-9',
    'doi:10.1145/996943.996945',
    'doi:10.1007/bfb0055716',
    'doi:10.1145/73007.73010',
    'doi:10.1137/0213053',
    'doi:10.1109/SFCS.1982.45',
    'doi:10.1137/0217022',
    'doi:10.1145/2976749.2978390',
    'doi:10.1109/SFCS.1997.646128',
    'doi:10.1007/3-540-45708-9_21',
    'doi:10.1007/3-540-44987-6_32',
  ]);
  await expect(section.locator('li').nth(8)).toContainText('H7, H8, H9');
  for (const link of await section.locator('a[href^="https://doi.org/"]').all()) {
    expect(await link.getAttribute('href')).toBe(`https://doi.org/${(await link.innerText()).slice(4)}`);
  }
  // This tabbed lab has no separate Demo/Full-lab toggle. Reading remains
  // visible on arrival and when the final Challenge tab is active.
  await page.getByRole('tab', { name: 'Challenge' }).click();
  await expect(section).toBeVisible();
  const findings = await unmarkedVerdicts(page);
  expect(findings, formatUnmarked(findings)).toEqual([]);
  }
});

test('the page ends with Further reading, Related demos and the verse, in the exhibits column', async ({ page }) => {
  for (const width of [1280, 380]) {
    await page.setViewportSize({ width, height: 800 });
    await boot(page);
    await expect(page.locator('.related-demos a')).toHaveText(['RSA Forge', 'ECDSA Forge', 'KEM Trap', 'Protocol Checker']);
    const end = await page.evaluate(() => {
      const edges = (selector: string): number[] => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return [Math.round(box.left), Math.round(box.right)];
      };
      return {
        last: Array.from(document.querySelector('#app')!.children).slice(-4).map((element) => element.id || element.className || element.tagName),
        column: edges('#panel-cpa'),
        blocks: ['.exhibit-strip', '#further-reading', '.related-demos', '.scripture-footer'].map(edges),
      };
    });
    expect(end.last).toEqual(['MAIN', 'further-reading', 'related-demos', 'scripture-footer']);
    for (const block of end.blocks) expect(block).toEqual(end.column);
    await expect(page.locator('.scripture-footer')).toHaveText('So whether you eat or drink or whatever you do, do it all for the glory of God. — 1 Corinthians 10:31');
  }
});

test('a link to Further reading, at its present and its old address, lands on it just under the top bar', async ({ page }) => {
  for (const width of [1280, 380]) {
    await page.setViewportSize({ width, height: 800 });
    for (const address of ['./#further-reading', './#lecture-reading']) {
      await page.goto('about:blank');
      await page.goto(address);
      await expect(page).toHaveURL(/#further-reading$/);
      // Exhibit 01 draws itself late and moves the section; the landing must hold after that.
      await expect(page.locator('#cpa-scheme')).toBeEnabled({ timeout: 30_000 });
      const gap = (): Promise<number> => page.evaluate(() =>
        document.querySelector('#further-reading')!.getBoundingClientRect().top - document.querySelector('.cl-topbar')!.getBoundingClientRect().bottom);
      await expect.poll(gap, { message: `${address} at ${width}px` }).toBeGreaterThanOrEqual(0);
      await expect.poll(gap, { message: `${address} at ${width}px` }).toBeLessThanOrEqual(40);
    }
  }
});

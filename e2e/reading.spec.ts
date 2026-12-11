import { expect, test } from '@playwright/test';
import { boot } from './gate';
import { formatUnmarked, unmarkedVerdicts } from './verdict-audit';

/**
 * Further reading on the lecture-note cards (src/game/lecture/reading.ts).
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
  await expect(reading.locator('ul.ws-links')).toHaveAttribute('data-component-release', '2026.12.10.1');
  await expect(reading.locator('.ws-doi')).toHaveText([
    'doi:10.1137/0217022',
    'doi:10.1145/2976749.2978390',
    'doi:10.1109/SFCS.1997.646128',
    'doi:10.1007/3-540-44987-6_32',
    'doi:10.1007/3-540-45708-9_21',
  ]);
  expect(await reading.evaluate((section) => section.parentElement?.lastElementChild === section)).toBe(true);
  }
});

test('the page has a visible further-reading section listing every paper with its DOI', async ({ page }) => {
  for (const preference of ['light', 'dark'] as const) {
  await page.emulateMedia({ colorScheme: preference });
  await boot(page);
  const section = page.locator('#lecture-reading');
  expect(await section.evaluate((element) => element.closest('main') === null)).toBe(true);
  await expect(section.locator('ul.reading-list')).toHaveAttribute('data-component-release', '2026.12.10.1');
  await expect(section.getByRole('heading', { name: 'Further reading', exact: true })).toBeVisible();
  await expect(section.locator('a[href^="https://doi.org/"]')).toHaveText([
    'doi:10.1137/0217022',
    'doi:10.1145/2976749.2978390',
    'doi:10.1109/SFCS.1997.646128',
    'doi:10.1007/3-540-45708-9_21',
    'doi:10.1007/3-540-44987-6_32',
  ]);
  await expect(section.locator('li').nth(2)).toContainText('H7, H8, H9');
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

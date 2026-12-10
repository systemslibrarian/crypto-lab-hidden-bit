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
    await page.getByRole('tab', { name: 'Write an adversary' }).click();
    await page.locator('#student-exercise').selectOption(id);
    await expect(page.locator('.student-card-links a[href^="https://doi.org/"]').first()).toBeVisible();
    await expect(page.getByText(/^Read: /).first()).toBeVisible();
    const findings = await unmarkedVerdicts(page);
    expect(findings, formatUnmarked(findings)).toEqual([]);
  });
}

test('the worksheet prints each DOI and closes with the further-reading list', async ({ page }) => {
  await page.goto('worksheets/');
  await expect(page.locator('#ws-prf-feistel-2 .ws-doi')).toHaveText('doi:10.1137/0217022');
  const reading = page.locator('.ws-reading');
  await expect(reading.getByRole('heading', { name: 'Further reading' })).toBeVisible();
  await expect(reading.locator('.ws-doi')).toHaveText([
    'doi:10.1137/0217022',
    'doi:10.1145/2976749.2978390',
    'doi:10.1109/SFCS.1997.646128',
    'doi:10.1007/3-540-44987-6_32',
    'doi:10.1007/3-540-45708-9_21',
  ]);
});

test('the page has a visible further-reading section listing every paper with its DOI', async ({ page }) => {
  await boot(page);
  const section = page.locator('#lecture-reading');
  await expect(section.getByRole('heading', { name: 'The papers behind the lecture-note exercises' })).toBeVisible();
  await expect(section.locator('a[href^="https://doi.org/"]')).toHaveText([
    'doi:10.1137/0217022',
    'doi:10.1145/2976749.2978390',
    'doi:10.1109/SFCS.1997.646128',
    'doi:10.1007/3-540-45708-9_21',
    'doi:10.1007/3-540-44987-6_32',
  ]);
  await expect(section.locator('li').nth(2)).toContainText('H7, H8, H9');
  const findings = await unmarkedVerdicts(page);
  expect(findings, formatUnmarked(findings)).toEqual([]);
});

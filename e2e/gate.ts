import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { auditContrast, formatContrastFailures } from './contrast';
import { auditControlNames, formatControlNameFailures } from './control-names';
import { auditNonText, formatNonTextFailures } from './nontext';
import { NONTEXT_BASELINE } from './nontext-baseline';
import { assertThisLab } from './identity';
import { driveStudentStates } from './student-controls';

export const NARROW = { width: 380, height: 800 };
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== 'running'),
  );
}

export function watchPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
  });
  return errors;
}

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth, `horizontal overflow in ${label}`).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

async function expectScrollersReachable(page: Page, label: string): Promise<void> {
  const failures = await page.evaluate(() => {
    const focusable = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    return Array.from(document.querySelectorAll<HTMLElement>('body *'))
      .filter((element) => element.scrollWidth > element.clientWidth + 1 || element.scrollHeight > element.clientHeight + 1)
      .filter((element) => {
        const style = getComputedStyle(element);
        return ['auto', 'scroll'].includes(style.overflowX) || ['auto', 'scroll'].includes(style.overflowY);
      })
      .filter((element) => element.tabIndex < 0 && !element.querySelector(focusable))
      .map((element) => `${element.tagName.toLowerCase()}.${element.className}`);
  });
  expect(failures, `scrolling regions without a keyboard route in ${label}`).toEqual([]);
}

async function expectNoInvisibleFocusTargets(page: Page, label: string): Promise<void> {
  const failures = await page.evaluate(() => {
    const selector = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])';
    return Array.from(document.querySelectorAll<HTMLElement>(selector))
      .filter((element) => element.tabIndex >= 0 && element.checkVisibility?.({ checkVisibilityCSS: true }))
      .filter((element) => {
        const box = element.getBoundingClientRect();
        let opacity = 1;
        for (let node: Element | null = element; node; node = node.parentElement) {
          opacity *= Number.parseFloat(getComputedStyle(node).opacity);
        }
        return opacity === 0 || box.width === 0 || box.height === 0;
      })
      .map((element) => `${element.tagName.toLowerCase()}#${element.id}.${element.className}`);
  });
  expect(failures, `focus targets that paint nothing in ${label}`).toEqual([]);
}

async function expectHiddenReallyHidden(page: Page, label: string): Promise<void> {
  const failures = await page.locator('[hidden]').evaluateAll((elements) =>
    elements
      .filter((element) => getComputedStyle(element).display !== 'none')
      .map((element) => (element as HTMLElement).id || (element as HTMLElement).className),
  );
  expect(failures, `[hidden] elements painted in ${label}`).toEqual([]);
}

export async function boot(page: Page): Promise<void> {
  page.setDefaultTimeout(30_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  /* Not page.goto: a suite that navigates and starts asserting cannot
   * tell this lab's server from anyone else's. See e2e/identity.ts. */
  await assertThisLab(page, '.');
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#kat-strip')).toHaveAttribute('data-state', 'pass');
  await expect(page.locator('#cpa-scheme')).toBeEnabled();
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.locator('header[role="banner"]')).toHaveCount(1);
  await expect(page.locator('a.cl-skip-link')).toHaveAttribute('href', '#app');
  await expect(page.locator('#app')).toHaveCount(1);
  await expect(page.locator('#theme-toggle, #themeToggle, .theme-toggle, [data-theme-toggle]')).toHaveCount(0);
  const tabList = page.locator('.tab-list');
  await expect(tabList.getByRole('tab')).toHaveCount(10);
  const tabTracks = await tabList.evaluate((element) =>
    getComputedStyle(element).gridTemplateColumns.split(/\s+/).filter(Boolean).length,
  );
  // The shared exhibit strip: one row of ten on a desktop, two rows of five at 1040px and below, five rows of two at 560px and below.
  const width = page.viewportSize()!.width;
  expect(tabTracks, 'the exhibit strip must fill its rows with the ten exhibits').toBe(width > 1040 ? 10 : width > 560 ? 5 : 2);
  // Every cell is on the page at once: nothing to scroll sideways for, at either width.
  const cells = await tabList.evaluate((element) => ({
    scrolls: element.scrollWidth > element.clientWidth + 1,
    tabs: Array.from(element.querySelectorAll<HTMLElement>('[role="tab"]')).map((tab) => {
      const box = tab.getBoundingClientRect();
      return { id: tab.id, left: Math.round(box.left), top: Math.round(box.top), inside: box.width > 0 && box.left >= -1 && box.right <= document.documentElement.clientWidth + 1, clipped: tab.scrollWidth > tab.clientWidth + 1 };
    }),
  }));
  // Every track is used and every row is full: no wrapped orphan, no empty cell, no two tabs in one cell.
  expect({
    columns: new Set(cells.tabs.map((tab) => tab.left)).size,
    rows: new Set(cells.tabs.map((tab) => tab.top)).size,
    places: new Set(cells.tabs.map((tab) => `${tab.left},${tab.top}`)).size,
  }, 'the ten exhibits must fill the strip, one to a cell').toEqual({ columns: tabTracks, rows: 10 / tabTracks, places: 10 });
  expect(cells.scrolls, 'the exhibit strip must not scroll sideways').toBe(false);
  expect(cells.tabs.filter((tab) => !tab.inside || tab.clipped), 'exhibit strip cells outside the page or cutting their text').toEqual([]);
}

export async function scan(page: Page, label: string): Promise<void> {
  await settle(page);
  const wcag = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const landmarks = await new AxeBuilder({ page })
    .withRules(['landmark-no-duplicate-banner', 'landmark-unique', 'landmark-one-main', 'landmark-complementary-is-top-level'])
    .analyze();
  const violations = [...wcag.violations, ...landmarks.violations].map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.map((node) => node.target.join(' ')).slice(0, 8),
  }));
  expect(violations, `axe violations in ${label}`).toEqual([]);
  const incomplete = [...wcag.incomplete, ...landmarks.incomplete]
    .filter((result) => result.id !== 'color-contrast')
    .map((result) => ({ id: result.id, nodes: result.nodes.map((node) => node.target.join(' ')).slice(0, 8) }));
  expect(incomplete, `unexplained axe incomplete results in ${label}`).toEqual([]);
  expect(formatContrastFailures(await auditContrast(page)), `measured text contrast in ${label}`).toEqual([]);
  // axe's `label` rule accepts a bare `placeholder` as an accessible name, so a
  // deleted label can leave this gate green. See `control-names.ts`.
  expect(formatControlNameFailures(await auditControlNames(page)), `form controls named only by placeholder/title in ${label}`).toEqual([]);
  expect(formatNonTextFailures(await auditNonText(page)), `measured non-text contrast in ${label}`).toEqual([]);
  expect(Object.keys(NONTEXT_BASELINE), 'non-text baseline is a ratchet, not an exemption').toEqual([]);
  await expectNoHorizontalOverflow(page, label);
  await expectScrollersReachable(page, label);
  await expectNoInvisibleFocusTargets(page, label);
  await expectHiddenReallyHidden(page, label);
}

async function openTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole('tab', { name });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const panelId = await tab.getAttribute('aria-controls');
  await expect(page.locator(`#${panelId}`)).toBeVisible();
}

export async function driveAllStates(page: Page, viewport: string): Promise<void> {
  await scan(page, `${viewport} / arrival`);
  await page.keyboard.press('Tab');
  await expect(page.locator('.cl-skip-link')).toBeFocused();
  await scan(page, `${viewport} / skip link focused`);

  await page.locator('#cpa-scheme').selectOption('rsa-textbook');
  await page.locator('#cpa-adversary').selectOption('reencrypt');
  await page.locator('#cpa-trials').fill('10');
  await page.locator('#cpa-run').click();
  await expect(page.locator('#cpa-retirement')).toContainText('Fresh result');
  await scan(page, `${viewport} / deterministic IND-CPA break`);

  await page.locator('#cpa-scheme').selectOption('aes-cbc-chained');
  await page.locator('#cpa-adversary').selectOption('beast');
  await page.locator('#cpa-trials').fill('10');
  await page.locator('#cpa-run').click();
  await expect(page.locator('#cpa-retirement')).toContainText('Fresh result');
  await scan(page, `${viewport} / CBC predictor and negative claim`);

  await page.locator('#panel-cpa .guard-rails > summary').click();
  await scan(page, `${viewport} / CPA guard rails open`);

  await openTab(page, 'CCA2 oracle');
  await page.locator('#cca-scheme').selectOption('elgamal-cca');
  await page.locator('#cca-trials').fill('10');
  await page.locator('#cca-run').click();
  await expect(page.locator('#cca-retirement')).toContainText('Fresh CCA2 result');
  await scan(page, `${viewport} / CCA exact refusal and ElGamal alarm`);

  await openTab(page, 'Signature oracle');
  await page.locator('#forgery-scheme').selectOption('ecdsa-malleation');
  await page.locator('#forgery-run').click();
  await expect(page.locator('#forgery-retirement')).toContainText('Fresh result');
  await scan(page, `${viewport} / ECDSA twin verdict`);

  await openTab(page, 'PRP / PRF');
  await page.locator('#switch-bits').fill('8');
  await page.locator('#switch-queries').fill('8');
  await page.locator('#switch-trials').fill('100');
  await page.locator('#switch-run').click();
  await expect(page.locator('#switch-status')).toContainText('Fresh switching curve');
  await scan(page, `${viewport} / switching chart and table`);
  await page.locator('#ggm-randomize').click();
  await page.locator('#ggm-repeat-tree [data-ggm-path="111"]').click();
  await scan(page, `${viewport} / GGM tree with fresh seed and selected leaf`);

  await openTab(page, 'DDH reduction');
  await page.locator('#reduction-trials').fill('20');
  await page.locator('#reduction-run').click();
  await expect(page.locator('#reduction-status')).toContainText('Fresh reduction run');
  await scan(page, `${viewport} / live DDH wrapper`);

  await page.locator('.definition-table > summary').click();
  await page.locator('main > .lab-scope > .sources > summary').click();
  await page.locator('#reduction-run').focus();
  await scan(page, `${viewport} / disclosures open and action focused`);
  await openTab(page, 'Multi-key toy');
  await scan(page, `${viewport} / multi-key budget`);
  await page.locator('#multi-run').click();
  await scan(page, `${viewport} / multi-key sampled game`);
  await page.locator('#multi-users').fill('0');
  await scan(page, `${viewport} / multi-key invalid input`);

  await openTab(page, 'Hybrid proof');
  await expect(page.locator('#hardcore-run')).toBeEnabled();
  for (let hop = 0; hop < 5; hop += 1) await page.locator('#hybrid-next').click();
  await expect(page.locator('#hybrid-ledger [data-field="hybrid-through"]')).toHaveText('H5');
  await page.locator('#hybrid-oracle-run').click();
  await expect(page.locator('#hybrid-oracles [data-field="oracle-summary"]')).toContainText('All three oracles');
  await scan(page, `${viewport} / complete adjacent-hybrid and oracle checks`);

  await page.locator('#hardcore-run').click();
  await expect(page.locator('#hardcore-status')).toContainText('Fresh uniform reconstruction run', { timeout: 90_000 });
  await page.locator('#panel-hybrid-proof .guard-rails > summary').click();
  await page.locator('#panel-hybrid-proof .sources > summary').click();
  await scan(page, `${viewport} / hard-core reconstruction and boundaries`);

  await page.locator('#hybrid-queries').fill('1');
  await expect(page.locator('#hybrid-proof-verdict')).toContainText('INPUT REFUSED');
  await scan(page, `${viewport} / hybrid invalid query count`);

  await openTab(page, 'Target collisions');
  await page.locator('#tcr-key').selectOption('00');
  await page.locator('#tcr-play').click();
  await expect(page.locator('#tcr-verdict')).toContainText('TARGET COLLISION');
  await page.locator('#cr-play').click();
  await expect(page.locator('#cr-verdict')).toContainText('COLLISION');
  await scan(page, `${viewport} / target-collision machines, both orders replayed`);
  await page.locator('#tcr-key').selectOption('10');
  await page.locator('#tcr-play').click();
  await expect(page.locator('#tcr-transcript')).toContainText('forfeit (no partner)');
  await expect(page.locator('#tcr-transcript')).toContainText('forfeited without a partner');
  await scan(page, `${viewport} / target-collision explicit no-answer forfeit`);
  await page.locator('#tcr-strategy').selectOption('spray-multi');
  await page.locator('#tcr-play').click();
  await expect(page.locator('#tcr-transcript')).toContainText('exactly one target');
  await scan(page, `${viewport} / spray strategy refused its second target`);
  await page.locator('#tcr-strategy').selectOption('plant-shift');
  await page.locator('#tcr-trials').fill('64');
  await page.locator('#tcr-trials').blur();
  await page.locator('#tcr-sample-run').click();
  await expect(page.locator('#tcr-sample')).toContainText('Target-first wins');
  await scan(page, `${viewport} / sampled both orders with Wilson intervals`);
  await page.locator('#panel-tcr .guard-rails > summary').click();
  await page.locator('#panel-tcr .sources > summary').click();
  await scan(page, `${viewport} / target-collision boundaries and sources open`);
  await page.locator('#tcr-trials').fill('5');
  await page.locator('#tcr-trials').blur();
  await page.locator('#tcr-sample-run').click();
  await expect(page.locator('#tcr-status')).toContainText('Trials must be an integer');
  await scan(page, `${viewport} / target-collision invalid sample budget`);

  await openTab(page, 'Blum–Micali');
  await expect(page.locator('#bm-vector-verdict')).toContainText('FIXED-SEED VECTOR REPRODUCED', { timeout: 60_000 });
  await page.locator('#bm-generate').click();
  await expect(page.locator('#bm-status')).toContainText('Fresh 8-bit output', { timeout: 60_000 });
  await scan(page, `${viewport} / Blum–Micali group check, vector and generator output`);
  await page.locator('#bm-invert').click();
  await expect(page.locator('#bm-invert-status')).toContainText('Fresh inversion complete', { timeout: 60_000 });
  await page.locator('#bm-stream .bm-raw > summary').click();
  await page.locator('#bm-reduction .bm-raw > summary').click();
  await scan(page, `${viewport} / Blum–Micali Lemma 1 trace and raw data open`);
  await page.locator('#bm-construction').selectOption('counter');
  await page.locator('#bm-adversary').selectOption('all-equal');
  await page.locator('#bm-trials').fill('10');
  await page.locator('#bm-trials').blur();
  await page.locator('#bm-game-run').click();
  await expect(page.locator('#bm-game-status')).toContainText('Fresh game', { timeout: 60_000 });
  await page.locator('#bm-hybrid-run').click();
  await expect(page.locator('#bm-game-status')).toContainText('Fresh hybrid ledger', { timeout: 60_000 });
  await scan(page, `${viewport} / Blum–Micali broken counter game and hybrid ledger`);
  await page.locator('#bm-parity-run').click();
  await expect(page.locator('#bm-parity-status')).toContainText('Fresh parity samples', { timeout: 60_000 });
  await page.locator('#panel-blum-micali .guard-rails > summary').click();
  await page.locator('#panel-blum-micali .sources > summary').click();
  await scan(page, `${viewport} / Blum–Micali parity negative claim and boundaries`);
  await page.locator('#bm-trials').fill('5');
  await page.locator('#bm-trials').blur();
  await page.locator('#bm-game-run').click();
  await expect(page.locator('#bm-game-verdict')).toContainText('INPUT REFUSED');
  await scan(page, `${viewport} / Blum–Micali invalid trial count`);
  await driveStudentStates(page, (label) => scan(page, `${viewport} / ${label}`));
}

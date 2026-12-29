import { expect, test, type Page } from '@playwright/test';
import { boot } from './gate';
import { mountCompatibilityWorkspace } from './lecture/mount-controls';

/** Python-only production UI; optional JavaScript behavior uses a test fixture. */
async function enter(page: Page): Promise<void> {
  await boot(page);
  await page.getByRole('tab', { name: 'Challenge' }).click();
}

const H1_PYTHON = `def adversary(oracle) -> int:
    y0 = oracle.f(bytes(16))
    y1 = oracle.f(fill(16, 0xFF))
    print("xor of the two answers:", xor(y0, y1).hex())
    return 1 if xor(y0, y1) == fill(16, 0xFF) else 0
`;

test('Python is the default language, and the page downloads nothing from pyodide/ until Python runs', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/pyodide/')) requests.push(request.url()); });
  await enter(page);
  await expect(page.locator('#challenge')).toHaveAttribute('data-language', 'python');
  await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
  await expect(page.locator('#student-code-label')).toHaveText('Your Python adversary');
  await expect(page.locator('#student-code')).toHaveValue(/^def adversary\(oracle\) -> int:/);
  await page.waitForTimeout(500);
  expect(requests).toEqual([]);
  await page.locator('#student-code').fill(H1_PYTHON);
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every((url) => url.startsWith(new URL(page.url()).origin))).toBe(true);
  await expect(page.locator('#student-output')).toContainText('xor of the two answers:');
});

test('switching language keeps each language’s own editor text', async ({ page }) => {
  // The four permitted consumers still need this shared-component capability.
  await mountCompatibilityWorkspace(page);
  await page.locator('#student-code').fill(H1_PYTHON);
  await page.locator('input[name="student-language"][value="javascript"]').check();
  await expect(page.locator('#student-code')).toHaveValue(/^async function attack\(oracle\)/);
  await expect(page.locator('#student-code-label')).toHaveText('Your JavaScript adversary');
  await expect(page.locator('#student-python-reference')).toBeHidden();
  await page.locator('input[name="student-language"][value="python"]').check();
  await expect(page.locator('#student-code')).toHaveValue(H1_PYTHON);
  await expect(page.locator('#student-python-reference')).toBeVisible();
});

test('FAIL-CLOSED: Pyodide fails to load: the page says so, links the take-home kit, and a later Python run recovers', async ({ page }) => {
  await page.route('**/pyodide/**', (route) => route.fulfill({ status: 404, body: 'gone' }));
  await enter(page);
  await page.locator('#student-code').fill(H1_PYTHON);
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 30_000 });
  await expect(page.locator('#student-state')).toContainText('Python could not be loaded');
  await expect(page.locator('#student-python-fallback')).toBeVisible();
  await expect(page.locator('#student-python-fallback a')).toHaveAttribute('href', /python-kit\.zip$/);
  await expect(page.locator('#student-wins')).toHaveText('0');
  await expect(page.locator('#student-success')).toHaveText('—');
  await expect(page.locator('input[name="student-language"]')).toHaveCount(0);
  await page.unroute('**/pyodide/**');
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 120_000 });
  await expect(page.locator('#student-python-fallback')).toBeHidden();
  await expect(page.locator('#student-completed')).toHaveText('10');
});

test('shared compatibility workspace still runs JavaScript after a Python-load failure', async ({ page }) => {
  // Preserve the old independent-runner fallback assertion in its valid scope.
  await page.route('**/pyodide/**', (route) => route.fulfill({ status: 404, body: 'gone' }));
  await mountCompatibilityWorkspace(page);
  await page.locator('#student-code').fill(H1_PYTHON);
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 30_000 });
  await expect(page.locator('#student-state')).toContainText('Python could not be loaded');
  await page.locator('input[name="student-language"][value="javascript"]').check();
  await page.locator('#student-code').fill('async function attack(oracle) { const a = await oracle.f(bytes(16)); const b = await oracle.f(bytes(16, 255)); return equal(xor(a, b), bytes(16, 255)) ? 1 : 0; }');
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'complete', { timeout: 60_000 });
});

test('FAIL-CLOSED: Python code cannot reach the network', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => { if (request.url().includes('example.com')) outside.push(request.url()); });
  await enter(page);
  // Keep both probes: the whitelisted-file fetch and the native browser fetch.
  await page.locator('#student-code').fill(`import js
from pyodide.ffi import run_sync

def adversary(oracle) -> int:
    attempts = (
        ("worker fetch", lambda: js.fetch("https://example.com/a")),
        ("original fetch", lambda: js.Object.getPrototypeOf(js.self).fetch.call(js.self, "https://example.com/b")),
    )
    for name, call in attempts:
        try:
            response = run_sync(call())
            print(name, "answered", response.status)
        except Exception:
            print(name, "blocked")
    return 0
`);
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', /step|error/, { timeout: 120_000 });
  await expect(page.locator('#student-output')).toContainText('worker fetch answered 404');
  await expect(page.locator('#student-output')).toContainText('original fetch blocked');
  expect(outside).toEqual([]);
});

test('Share my solution: the link carries the program in the fragment only and loads it without running', async ({ page, context }) => {
  await enter(page);
  await page.locator('#student-exercise').selectOption('ror-dcm-v1');
  const source = 'def adversary(oracle) -> int:\n    return 1  # shared\n';
  await page.locator('#student-code').fill(source);
  await page.locator('#student-share').click();
  const link = await page.locator('#student-share-link').inputValue();
  const url = new URL(link);
  expect(url.search).toBe('');
  expect(url.hash.startsWith('#share=')).toBe(true);
  const second = await context.newPage();
  const requested: string[] = [];
  second.on('request', (request) => requested.push(request.url()));
  await second.goto(link);
  await second.getByRole('tab', { name: 'Challenge' }).click();
  await expect(second.locator('#student-exercise')).toHaveValue('ror-dcm-v1');
  await expect(second.locator('#challenge')).toHaveAttribute('data-language', 'python');
  await expect(second.locator('input[name="student-language"]')).toHaveCount(0);
  await expect(second.locator('#student-code')).toHaveValue(source);
  await expect(second.locator('#student-share-status')).toContainText('It has not been run');
  await expect(second.locator('#student-completed')).toHaveText('0');
  await expect(second.locator('#student-attempted')).toHaveText('0');
  expect(requested.some((r) => r.includes('share='))).toBe(false);
  expect(requested.some((r) => r.includes('/pyodide/'))).toBe(false);
});

test('FAIL-CLOSED: an oversized program is refused as a link, and a damaged link is not loaded', async ({ page, context }) => {
  await enter(page);
  await page.locator('#student-code').fill(`# ${'x'.repeat(9000)}\ndef adversary(oracle) -> int:\n    return 0\n`);
  await page.locator('#student-share').click();
  await expect(page.locator('#student-share-status')).toContainText('too long to share as a link');
  await expect(page.locator('#student-share-link')).toBeHidden();
  const second = await context.newPage();
  await second.goto(`${page.url().split('#')[0]}#share=not-really-base64!!`);
  await second.getByRole('tab', { name: 'Challenge' }).click();
  await expect(second.locator('#student-share-status')).toContainText('damaged');
  await expect(second.locator('#student-code')).toHaveValue(/^def adversary\(oracle\) -> int:/);
});

/** The address of a link to `source`, taken from a page of its own, so the page under test never makes one. */
async function linkTo(page: Page, source: string, exercise = 'ror-dcm-v1'): Promise<string> {
  const maker = await page.context().newPage();
  await enter(maker);
  await maker.locator('#student-exercise').selectOption(exercise);
  await maker.locator('#student-code').fill(source);
  await maker.locator('#student-share').click();
  const link = await maker.locator('#student-share-link').inputValue();
  await maker.close();
  return link;
}

/** What the browser does when a link to this same page is opened in it: the address changes and nothing reloads. */
async function openHere(page: Page, link: string): Promise<void> {
  await page.evaluate((hash) => { window.location.hash = hash; }, new URL(link).hash);
}

const SHARED = 'def adversary(oracle) -> int:\n    return 1  # shared\n';
const MINE = 'def adversary(oracle) -> int:\n    return 0  # mine\n';

test('a shared link opened while the page is already open loads its program and does not run it', async ({ page }) => {
  const link = await linkTo(page, SHARED);
  const requested: string[] = [];
  page.on('request', (request) => requested.push(request.url()));
  await boot(page);
  await expect(page.locator('#challenge')).toBeHidden();
  await openHere(page, link);
  await expect(page.locator('#challenge')).toBeVisible();
  await expect(page.locator('#student-exercise')).toHaveValue('ror-dcm-v1');
  await expect(page.locator('#student-construction-title')).toHaveText(await page.locator('#student-exercise option:checked').innerText());
  await expect(page.locator('#student-code')).toHaveValue(SHARED);
  await expect(page.locator('#student-share-status')).toContainText('It has not been run');
  await expect(page.locator('#student-share-status')).toBeInViewport();
  await expect(page.locator('#student-share-load')).toBeHidden();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'ready');
  await expect(page.locator('#student-attempted')).toHaveText('0');
  expect(requested.some((url) => url.includes('/pyodide/') || url.includes('share='))).toBe(false);
  // The program came from a link and is unchanged, so the next link may replace it without asking.
  await openHere(page, await linkTo(page, MINE));
  await expect(page.locator('#student-code')).toHaveValue(MINE);
  await expect(page.locator('#student-attempted')).toHaveText('0');
});

test('a shared link never replaces the reader’s own program without their word', async ({ page }) => {
  const link = await linkTo(page, SHARED);
  await enter(page);
  const exercise = await page.locator('#student-exercise').inputValue();
  await page.locator('#student-code').fill(MINE);
  await openHere(page, link);
  await expect(page.locator('#student-share-status')).toContainText('Your own program is still in the editor');
  await expect(page.locator('#student-share-status')).toBeInViewport();
  await expect(page.locator('#student-code')).toHaveValue(MINE);
  await expect(page.locator('#student-exercise')).toHaveValue(exercise);
  // Following the advice (share your own first) keeps the offer.
  await page.locator('#student-share').click();
  await expect(page.locator('#student-share-link')).toHaveValue(/#share=/);
  await expect(page.locator('#student-share-load')).toBeVisible();
  await page.locator('#student-share-load').click();
  await expect(page.locator('#student-code')).toHaveValue(SHARED);
  await expect(page.locator('#student-exercise')).toHaveValue('ror-dcm-v1');
  await expect(page.locator('#student-share-load')).toBeHidden();
  await expect(page.locator('#student-attempted')).toHaveText('0');
});

test('a shared link does not stop a run, and loading its program retires the old result', async ({ page }) => {
  test.setTimeout(180_000);
  const link = await linkTo(page, SHARED);
  await enter(page);
  await page.locator('#student-exercise').selectOption('aes-ecb');
  await page.locator('#student-worked > summary').click();
  await page.locator('#student-load-worked').click();
  const worked = await page.locator('#student-code').inputValue();
  await page.locator('#student-trials').fill('1000');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'running');
  await openHere(page, link);
  await expect(page.locator('#student-share-status')).toContainText('A run was still going');
  await expect(page.locator('#student-share-load')).toBeDisabled();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('#student-code')).toHaveValue(worked);
  await page.locator('#student-stop').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'stopped');
  await page.locator('#student-share-load').click();
  await expect(page.locator('#student-code')).toHaveValue(SHARED);
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'retired');
  await expect(page.locator('#student-attempted')).toHaveText('0');
});

test('FAIL-CLOSED: a damaged link opened in an open page changes nothing and says so in view', async ({ page }) => {
  await enter(page);
  await page.locator('#student-code').fill(MINE);
  await openHere(page, `${page.url().split('#')[0]}#share=not-really-base64!!`);
  await expect(page.locator('#student-share-status')).toContainText('damaged');
  await expect(page.locator('#student-share-status')).toBeInViewport();
  await expect(page.locator('#student-share-load')).toBeHidden();
  await expect(page.locator('#student-code')).toHaveValue(MINE);
  // The reader's own link still appears beside its button, not at the top of the panel.
  await page.locator('#student-share').click();
  await expect(page.locator('#student-share + #student-share-panel')).toBeVisible();
  await expect(page.locator('#student-share-link')).toHaveValue(/#share=/);
});

test('the transcript folds: short ones start open, long ones start folded, and the reader’s choice holds', async ({ page }) => {
  test.setTimeout(180_000);
  await enter(page);
  await page.locator('#student-exercise').selectOption('leaked-bit');
  const box = page.locator('#student-transcript');
  const summary = page.locator('#student-transcript-summary');
  await expect(box).not.toHaveAttribute('open');
  const step = async (queries: number): Promise<void> => {
    await page.locator('#student-code').fill(`def adversary(oracle) -> int:\n    for _ in range(${queries}):\n        oracle.encrypt([0])\n    return 0\n`);
    await page.locator('#student-step').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
    await expect(page.locator('#student-trace .student-query')).toHaveCount(queries);
  };
  await step(1);
  await expect(summary).toHaveText('Oracle transcript (1 query)');
  await expect(box).toHaveAttribute('open', '');
  await step(8);
  await expect(summary).toHaveText('Oracle transcript (8 queries)');
  await expect(box).toHaveAttribute('open', '');
  await summary.press('Enter');
  await expect(page.locator('#student-trace')).toBeHidden();
  await step(1);
  await expect(page.locator('#student-trace')).toBeHidden();
  await summary.press('Enter');
  await expect(page.locator('#student-trace .student-query').first()).toBeVisible();
  // A page where the reader has not chosen yet: nine queries start folded.
  await page.reload();
  await page.getByRole('tab', { name: 'Challenge' }).click();
  await page.locator('#student-exercise').selectOption('prf-ff1-small-domain');
  await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    for x in range(9):\n        oracle.f([x])\n    return 0\n');
  await page.locator('#student-step').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await expect(summary).toHaveText('Oracle transcript (9 queries)');
  await expect(page.locator('#student-trace .student-query')).toHaveCount(9);
  await expect(page.locator('#student-trace')).toBeHidden();
});

test('an error names the game, the line and its text, and Python that cannot start is not blamed on the program', async ({ page }) => {
  test.setTimeout(180_000);
  await enter(page);
  await page.locator('#student-trials').fill('10');
  await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    y = oracle.f(byt(16))\n    return 1\n');
  await page.locator('#student-run').click();
  const state = page.locator('#student-state');
  await expect(state).toHaveAttribute('data-state', 'error', { timeout: 120_000 });
  await expect(state).toContainText('Game 1 of 10 stopped the run. Line 2: NameError');
  await expect(state).toContainText('Line 2 reads “y = oracle.f(byt(16))”.');
  await expect(state).toContainText('counts as an error, not as a loss');
  // An annotation that names nothing is no error: the program runs.
  await page.locator('#student-code').fill('def adversary(oracle: Oracle) -> int:\n    return 1\n');
  await page.locator('#student-step').click();
  await expect(state).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await page.locator('#student-code').fill('def adversary(oracle) -> int:\n    return "real"\n');
  await page.locator('#student-step').click();
  await expect(state).toContainText("adversary(oracle) must return the number 0 or 1, but it returned 'real'.", { timeout: 120_000 });
  await page.route('**/pyodide/**', (route) => route.fulfill({ status: 404, body: 'gone' }));
  await page.reload();
  await page.getByRole('tab', { name: 'Challenge' }).click();
  await page.locator('#student-run').click();
  await expect(state).toHaveAttribute('data-state', 'error', { timeout: 30_000 });
  await expect(state).toContainText('No game was played. Your program is not the cause');
});

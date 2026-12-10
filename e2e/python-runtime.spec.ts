import { expect, test, type Page } from '@playwright/test';
import { boot } from './gate';

/**
 * The Python runner (Pyodide in an isolated worker) and the share link.
 * Fail-closed paths are named one per test, as the template asks.
 */
async function enter(page: Page): Promise<void> {
  await boot(page);
  await page.getByRole('tab', { name: 'Write an adversary' }).click();
}

const H1_PYTHON = `async def attack(oracle):
    y0 = await oracle.f(bytes(16))
    y1 = await oracle.f(fill(16, 0xFF))
    print("xor of the two answers:", xor(y0, y1).hex())
    return 1 if xor(y0, y1) == fill(16, 0xFF) else 0
`;

test('Python is the default language, and the page downloads nothing from pyodide/ until Python runs', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (request) => { if (request.url().includes('/pyodide/')) requests.push(request.url()); });
  await enter(page);
  await expect(page.locator('input[name="student-language"][value="python"]')).toBeChecked();
  await expect(page.locator('#student-code-label')).toHaveText('Your Python adversary');
  await expect(page.locator('#student-code')).toHaveValue(/^async def attack\(oracle\):/);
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
  await enter(page);
  await page.locator('#student-code').fill(H1_PYTHON);
  await page.locator('input[name="student-language"][value="javascript"]').check();
  await expect(page.locator('#student-code')).toHaveValue(/^async function attack\(oracle\)/);
  await expect(page.locator('#student-code-label')).toHaveText('Your JavaScript adversary');
  await page.locator('input[name="student-language"][value="python"]').check();
  await expect(page.locator('#student-code')).toHaveValue(H1_PYTHON);
});

test('FAIL-CLOSED: Pyodide fails to load: the page says so, links the take-home kit, and JavaScript still runs', async ({ page }) => {
  await page.route('**/pyodide/**', (route) => route.fulfill({ status: 404, body: 'gone' }));
  await enter(page);
  await page.locator('#student-code').fill(H1_PYTHON);
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 30_000 });
  await expect(page.locator('#student-state')).toContainText('Python could not be loaded');
  await expect(page.locator('#student-python-fallback')).toBeVisible();
  await expect(page.locator('#student-python-fallback a')).toHaveAttribute('href', /python-kit\.zip$/);
  await expect(page.locator('#student-wins')).toHaveText('0');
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
  // Two routes out: the worker's fetch (answered only from Pyodide's own files)
  // and the browser's original fetch (refused by the frame's connect-src 'none').
  await page.locator('#student-code').fill(`import js

async def attack(oracle):
    attempts = (
        ("worker fetch", lambda: js.fetch("https://example.com/a")),
        ("original fetch", lambda: js.Object.getPrototypeOf(js.self).fetch.call(js.self, "https://example.com/b")),
    )
    for name, call in attempts:
        try:
            response = await call()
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
  await page.locator('#student-code').fill('async def attack(oracle):\n    return 1  # shared\n');
  await page.locator('#student-share').click();
  const link = await page.locator('#student-share-link').inputValue();
  const url = new URL(link);
  expect(url.search).toBe('');
  expect(url.hash.startsWith('#share=')).toBe(true);
  const second = await context.newPage();
  const requested: string[] = [];
  second.on('request', (request) => requested.push(request.url()));
  await second.goto(link);
  await second.getByRole('tab', { name: 'Write an adversary' }).click();
  await expect(second.locator('#student-exercise')).toHaveValue('ror-dcm-v1');
  await expect(second.locator('input[name="student-language"][value="python"]')).toBeChecked();
  await expect(second.locator('#student-code')).toHaveValue('async def attack(oracle):\n    return 1  # shared\n');
  await expect(second.locator('#student-share-status')).toContainText('It has not been run');
  await expect(second.locator('#student-completed')).toHaveText('0');
  expect(requested.some((r) => r.includes('share='))).toBe(false);
});

test('FAIL-CLOSED: an oversized program is refused as a link, and a damaged link is not loaded', async ({ page, context }) => {
  await enter(page);
  await page.locator('#student-code').fill(`# ${'x'.repeat(9000)}\nasync def attack(oracle):\n    return 0\n`);
  await page.locator('#student-share').click();
  await expect(page.locator('#student-share-status')).toContainText('too long to share as a link');
  await expect(page.locator('#student-share-link')).toBeHidden();
  const second = await context.newPage();
  await second.goto(`${page.url().split('#')[0]}#share=not-really-base64!!`);
  await second.getByRole('tab', { name: 'Write an adversary' }).click();
  await expect(second.locator('#student-share-status')).toContainText('damaged');
  await expect(second.locator('#student-code')).toHaveValue(/^async def attack\(oracle\):/);
});

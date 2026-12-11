import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, test, type Page } from '@playwright/test';

let assets: Promise<{ source: string; style: string }> | undefined;

async function mount(page: Page): Promise<void> {
  assets ??= (async () => {
    const result = await build({
      configFile: false, logLevel: 'silent',
      build: {
        lib: { entry: fileURLToPath(new URL('./canonical-contracts.fixture.ts', import.meta.url)), formats: ['es'] },
        write: false, minify: false, cssCodeSplit: false,
        rolldownOptions: { output: { inlineDynamicImports: true } },
      },
    });
    const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => 'output' in item ? item.output : []);
    const chunks = outputs.filter((item) => item.type === 'chunk');
    const entry = chunks.find((item) => item.isEntry);
    const style = outputs.find((item) => item.type === 'asset' && item.fileName.endsWith('.css'));
    if (!entry || chunks.length !== 1 || entry.imports.length || entry.dynamicImports.length) throw new Error('Expected one self-contained contract fixture.');
    return { source: entry.code, style: style?.type === 'asset' ? String(style.source) : '' };
  })();
  await page.route('**/__canonical_contracts__.html', (route) => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><html lang="en"><head><title>Canonical contract fixtures</title></head><body></body></html>',
  }));
  await page.goto('./__canonical_contracts__.html');
  await page.evaluate(async ({ source, style }) => {
    const css = document.createElement('style'); css.textContent = style; document.head.append(css);
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try { (await import(url) as typeof import('./canonical-contracts.fixture')).mountCanonicalContracts(); }
    finally { URL.revokeObjectURL(url); }
  }, await assets);
}

test('canonical Recover Predict Build and Forge run through actual Python with one exact check', async ({ page }) => {
  await mount(page);
  await page.locator('#student-exercise').selectOption('build-sampled-controls');
  await page.locator('#student-trials').fill('17');
  const cases = [
    ['recover-fixed', 'Recover', 'def recover(oracle) -> bytes:\n    return oracle.sample()\n', [165, 195]],
    ['predict-fixed', 'Predict', 'def predict(scenario) -> int:\n    public = scenario.values()\n    return int(public["value"] > public["limit"])\n', 1],
    ['build-fixed', 'Build', 'def build_input() -> bytes:\n    data = concat(hex("00ff"), bytes([1]))\n    assert equal(xor(data, complement(data)), fill(3, 255))\n    assert blocks(data, 1) == [bytes([0]), bytes([255]), bytes([1])]\n    return data\n', [0, 255, 1]],
    ['forge-fixed', 'Forge', 'def forge(oracle) -> tuple[bytes, bytes]:\n    tag = oracle.tag(bytes([0]))\n    return hex("0102"), tag\n', { message: [1, 2], tag: [3, 4] }],
  ] as const;
  for (const [id, kind, source, expected] of cases) {
    await page.locator('#student-exercise').selectOption(id);
    await page.locator('#student-code').fill(source);
    await expect(page.locator('.challenge-kind')).toHaveText(kind);
    await expect(page.locator('#challenge')).toHaveAttribute('data-metric-mode', 'exact');
    await expect(page.locator('#student-trials')).toBeVisible();
    await expect(page.locator('#student-trials')).toHaveValue('1');
    await expect(page.locator('#student-trials')).toHaveJSProperty('readOnly', true);
    await expect(page.locator('label[for="student-trials"]')).toHaveText('Checks');
    await expect(page.locator('#student-prediction')).toBeHidden();
    await page.locator('#student-run').click();
    await expect(page.locator('#student-state')).toHaveAttribute('data-state', /step|complete/, { timeout: 120_000 });
    await expect(page.locator('#student-attempted')).toHaveText('1');
    await expect(page.locator('#student-completed')).toHaveText('1');
    await expect(page.locator('#student-success')).toHaveText('Requirement met');
    await expect(page.locator('#student-interval')).toBeHidden();
    await expect(page.locator('#student-interval')).toHaveText('');
    await expect(page.locator('#student-advantage')).toHaveCount(0);
    await expect(page.locator('#student-batches')).toBeHidden();
    const downloading = page.waitForEvent('download');
    await page.locator('#student-export').click();
    const stream = await (await downloading).createReadStream();
    if (!stream) throw new Error('No exact-check export stream.');
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
    const record = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    expect(record.lastGame.record).toEqual(expected);
    expect(record.exercise.mode).toBe('exact');
    expect(record.configuration.requestedTrials).toBe(1);
    expect(record.statistics).toBeNull();
  }
  await page.locator('#student-exercise').selectOption('build-sampled-controls');
  await expect(page.locator('#challenge')).toHaveAttribute('data-metric-mode', 'sampled');
  await expect(page.locator('#student-trials')).toHaveValue('17');
  await expect(page.locator('#student-trials')).toHaveJSProperty('readOnly', false);
  await expect(page.locator('#student-trials')).toHaveAttribute('min', '10');
  await expect(page.locator('#student-trials')).toHaveAttribute('max', '1000');
  await expect(page.locator('label[for="student-trials"]')).toHaveText('Independent trials');
});

test('exact checks distinguish a valid wrong answer from a malformed return', async ({ page }) => {
  await mount(page);
  await page.locator('#student-code').fill('def recover(oracle) -> bytes:\n    return bytes(2)\n');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'step', { timeout: 120_000 });
  await expect(page.locator('#student-success')).toHaveText('Requirement not met');
  await expect(page.locator('#student-errors')).toHaveText('0');
  await page.locator('#student-code').fill('def recover(oracle) -> bytes:\n    return "not bytes"\n');
  await page.locator('#student-run').click();
  await expect(page.locator('#student-state')).toHaveAttribute('data-state', 'error', { timeout: 120_000 });
  await expect(page.locator('#student-state')).toContainText('recover result must be a byte array');
  await expect(page.locator('#student-completed')).toHaveText('0');
  await expect(page.locator('#student-errors')).toHaveText('1');
  await expect(page.locator('#student-success')).toHaveText('—');
  await expect(page.locator('#student-interval')).toBeHidden();
});

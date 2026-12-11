import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { build } from 'vite';

let assets: Promise<{ source: string; style: string }> | undefined;

/** The optional JavaScript UI remains covered without adding it to Hidden Bit. */
export async function mountCompatibilityWorkspace(page: Page, variant: 'weak' | 'sound' = 'weak'): Promise<void> {
  assets ??= (async () => {
    const built = await build({
      configFile: false,
      logLevel: 'silent',
      build: {
        lib: { entry: fileURLToPath(new URL('./mutants.fixture.ts', import.meta.url)), formats: ['es'] },
        write: false,
        minify: false,
        cssCodeSplit: false,
        // The production runtime is lazy. A blob-imported fixture must be
        // self-contained rather than resolving another chunk relative to blob:.
        rolldownOptions: { output: { inlineDynamicImports: true } },
      },
    });
    const outputs = (Array.isArray(built) ? built : [built]).flatMap((item) => 'output' in item ? item.output : []);
    const chunks = outputs.filter((item) => item.type === 'chunk');
    const entry = chunks.find((item) => item.isEntry);
    const css = outputs.find((item) => item.type === 'asset' && item.fileName.endsWith('.css'));
    if (!entry || chunks.length !== 1 || entry.imports.length || entry.dynamicImports.length) {
      throw new Error('The compatibility fixture must be one self-contained module.');
    }
    return { source: entry.code, style: css && css.type === 'asset' ? String(css.source) : '' };
  })();
  await page.route('**/__student-compatibility-fixture__.html', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="en"><head><title>Shared workspace compatibility controls</title></head><body></body></html>',
  }));
  await page.goto('./__student-compatibility-fixture__.html');
  await page.evaluate(async ({ source, style, variant }) => {
    if (style) { const element = document.createElement('style'); element.textContent = style; document.head.append(element); }
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      const fixture = await import(url) as typeof import('./mutants.fixture');
      fixture.mountControls(variant);
    } finally { URL.revokeObjectURL(url); }
  }, { ...await assets, variant });
  await expect(page.locator('#student-exercise')).toBeVisible();
}

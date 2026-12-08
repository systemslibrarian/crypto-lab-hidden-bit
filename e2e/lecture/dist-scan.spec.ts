import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { REF_CASES, REF_TOKENS } from './ref-attacks';

/**
 * The reference attacks are for tests only. The Playwright web server builds
 * dist/ before serving it, so this scans exactly the bundle the suite tested:
 * no REF- token, no reference-attack body, and no source maps.
 */
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : [path];
});

test('the built dist/ contains no reference attack and no source map', () => {
  const all = files('dist');
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((path) => path.endsWith('.map'))).toEqual([]);
  const text = all.filter((path) => /\.(js|html|css|json|txt|svg)$/.test(path)).map((path) => [path, readFileSync(path, 'utf8')] as const);
  for (const [path, body] of text) {
    expect(body, path).not.toMatch(/sourceMappingURL/);
    for (const token of REF_TOKENS) expect(body.includes(token), `${token} in ${path}`).toBe(false);
    for (const entry of REF_CASES) {
      // The distinctive working line of each attack, not shared boilerplate.
      const line = entry.attack.split('\n').find((row) => /await oracle|return \{ x1/.test(row))?.trim();
      if (line) expect(body.includes(line), `${entry.ref} attack line in ${path}`).toBe(false);
    }
  }
});

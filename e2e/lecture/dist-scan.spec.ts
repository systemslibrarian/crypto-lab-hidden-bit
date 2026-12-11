import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LECTURE_SOLUTIONS } from '../../src/game/lecture/solutions';

/**
 * Until December 2026 this scan proved that no reference attack shipped. The
 * worked solutions now ship on purpose, behind "Show solution" (Prof. Hoang,
 * 10 Dec 2026: the exercises are done in class for no credit and "revealing
 * solutions is fine"). So the scan now checks the opposite for the solutions,
 * and still checks that the build has no source maps.
 */
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : [path];
});

test('the built dist/ ships every worked solution and no source map', () => {
  const all = files('dist');
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((path) => path.endsWith('.map'))).toEqual([]);
  const text = all.filter((path) => /\.(js|mjs|html|css|json|txt|svg)$/.test(path)).map((path) => [path, readFileSync(path, 'utf8')] as const);
  for (const [path, body] of text) expect(body, path).not.toMatch(/sourceMappingURL/);
  const bundle = text.map(([, body]) => body).join('\n');
  for (const [id, solution] of Object.entries(LECTURE_SOLUTIONS)) {
    expect(bundle.includes(solution.title), `${id} solution title in dist`).toBe(true);
    const signature = solution.python.split('\n').find((line) => /^(?:async )?def /.test(line));
    expect(signature, `${id} Python entry point exists`).toBeTruthy();
    expect(bundle.includes(signature!), `${id} Python entry point in dist`).toBe(true);
  }
});

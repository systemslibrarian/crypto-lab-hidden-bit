import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build } from 'vite';

test('a fixed timing probe runs against the uniform null control through the production worker boundary', async ({ page }) => {
  test.setTimeout(180_000);
  // Bundle the actual core/runtime into a test-only module. It has no route in
  // the app and is never shipped as a selectable classroom construction.
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      lib: { entry: fileURLToPath(new URL('./student-null.fixture.ts', import.meta.url)), formats: ['es'] },
      write: false,
      minify: true,
    },
  });
  const outputs = (Array.isArray(built) ? built : [built]).flatMap((item) => 'output' in item ? item.output : []);
  const chunk = outputs.find((item) => item.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error('The null-control fixture did not build');
  await page.goto('about:blank');
  const tapes = Array.from({ length: 1_000 }, (_, trial) => Array.from(Buffer.concat(Array.from({ length: 3 }, (_, block) => createHash('sha256').update(`hidden-bit-browser-timing-null-2026-12-07-v1/${trial}/${block}`).digest()))));
  const result = await page.evaluate(async ({ source, tapes }) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      const fixture = await import(url) as typeof import('./student-null.fixture');
      return await fixture.runTimingNullControl(tapes);
    } finally { URL.revokeObjectURL(url); }
  }, { source: chunk.code, tapes });
  expect(result.rows).toHaveLength(1_000);
  expect(result.survivingFrames).toBe(0);
  const confusion = [[0, 0], [0, 0]];
  let wins = 0;
  for (const row of result.rows) {
    expect(row.guess).toBe(row.elapsedMs >= result.thresholdMs ? 1 : 0);
    expect(row.won).toBe(row.guess === row.bit);
    confusion[row.bit]![row.guess]!++;
    wins += Number(row.guess === row.bit);
  }
  const n = result.trials;
  const p = wins / n;
  const z = 1.959963984540054;
  const denominator = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / denominator;
  const radius = z / denominator * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  const interval = [2 * (center - radius) - 1, 2 * (center + radius) - 1];
  const evidence = { ...result, wins, confusion, advantage: 2 * p - 1, wilson95: interval,
    includesZero: interval[0]! <= 0 && interval[1]! >= 0,
    interpretation: 'One preregistered 1 ms threshold, one fixed entropy seed, one 1000-game run. Timing is measured, not deterministic. This diagnostic cannot prove constant-time behavior. The test asserts execution and accounting; it does not force every 95% interval to contain zero.' };
  mkdirSync('test-results', { recursive: true });
  writeFileSync('test-results/student-null-timing.json', JSON.stringify(evidence, null, 2) + '\n');
  console.info('STUDENT_TIMING_NULL', JSON.stringify({ seed: result.seed, trials: n, thresholdMs: result.thresholdMs, wins, confusion, advantage: evidence.advantage, wilson95: interval, includesZero: evidence.includesZero }));
});

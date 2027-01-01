import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { claimField, expectVerdict, readClaim } from './verdict-audit';

/*
 * Exhibit 10 (Blum–Micali). Every number the page renders is re-derived here with
 * arithmetic written out again in this file: nothing below imports src/. The RFC 3526
 * prime is copied from the RFC text, not from the implementation.
 */
const P = BigInt(`0x${[
  'FFFFFFFF FFFFFFFF C90FDAA2 2168C234 C4C6628B 80DC1CD1',
  '29024E08 8A67CC74 020BBEA6 3B139B22 514A0879 8E3404DD',
  'EF9519B3 CD3A431B 302B0A6D F25F1437 4FE1356D 6D51C245',
  'E485B576 625E7EC6 F44C42E9 A637ED6B 0BFF5CB6 F406B7ED',
  'EE386BFB 5A899FA5 AE9F2411 7C4B1FE6 49286651 ECE45B3D',
  'C2007CB8 A163BF05 98DA4836 1C55D39A 69163FA8 FD24CF5F',
  '83655D23 DCA3AD96 1C62F356 208552BB 9ED52907 7096966D',
  '670C354E 4ABC9804 F1746C08 CA18217C 32905E46 2E36CE3B',
  'E39E772C 180E8603 9B2783A2 EC07A28F B5C55DF0 6F4C52C9',
  'DE2BCBF6 95581718 3995497C EA956AE5 15D22618 98FA0510',
  '15728E5A 8AACAA68 FFFFFFFF FFFFFFFF',
].join('').replace(/\s+/g, '')}`);
const Q = (P - 1n) / 2n;
const G = 11n;
const TOY_P = 1_048_343;
const TOY_G = 5;
const SEED_LABEL = 'crypto-lab-hidden-bit:blum-micali:fixed-seed:v1';

function modPow(base: bigint, exponent: bigint, modulus: bigint): bigint {
  let result = 1n;
  let factor = base % modulus;
  for (let power = exponent; power > 0n; power >>= 1n) {
    if (power & 1n) result = (result * factor) % modulus;
    factor = (factor * factor) % modulus;
  }
  return result;
}

/** The page's elided hex, written out again. */
function shortHex(value: bigint): string {
  const hex = value.toString(16);
  return hex.length <= 20 ? hex : `${hex.slice(0, 10)}…${hex.slice(-6)}`;
}

function formatted(value: number): string {
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value);
}

/** Wilson 95% interval for a proportion, as in verdicts.spec.ts, written out again. */
function wilsonProportion(successes: number, trials: number): [number, number] {
  const z = 1.959963984540054;
  const p = successes / trials;
  const denominator = 1 + (z * z) / trials;
  const center = (p + (z * z) / (2 * trials)) / denominator;
  const radius = (z / denominator) * Math.sqrt((p * (1 - p)) / trials + (z * z) / (4 * trials * trials));
  return [Math.max(0, center - radius), Math.min(1, center + radius)];
}

function half(x: bigint): 0 | 1 {
  return x <= Q ? 1 : 0;
}

async function boot(page: Page): Promise<void> {
  await page.goto('.');
  await expect(page.locator('#cpa-scheme')).toBeEnabled({ timeout: 30_000 });
}

async function openExhibit(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Blum–Micali' }).click();
  await expect(page.locator('#bm-generate')).toBeEnabled({ timeout: 60_000 });
}

async function raw<T>(page: Page, id: string): Promise<T> {
  return JSON.parse((await page.locator(`#${id}`).textContent()) ?? 'null') as T;
}

async function setNumber(page: Page, selector: string, value: string): Promise<void> {
  await page.locator(selector).fill(value);
  await page.locator(selector).blur();
}

test.beforeEach(async ({ page }) => {
  await boot(page);
  await openExhibit(page);
});

test('Blum–Micali group check and fixed-seed vector match independent arithmetic', async ({ page }) => {
  const group = await readClaim(page, 'bm-group');
  expect(modPow(2n, Q, P)).toBe(1n);
  expect(modPow(G, Q, P)).toBe(P - 1n);
  expect(claimField(group, 'Prime p (RFC 3526, 2048-bit MODP)')).toBe(shortHex(P));
  expect(claimField(group, 'Bit length of p')).toBe(String(P.toString(2).length));
  expect(claimField(group, 'Published g = 2: 2^q mod p')).toBe('1 (a square: generates only the squares)');
  expect(claimField(group, 'Used g = 11: 11^q mod p')).toBe('p − 1 (a non-square)');
  expect(claimField(group, '11^2 mod p')).toBe(String(modPow(G, 2n, P)));
  expect(group.value).toBe('true');

  // A third derivation of the fixed vector, beside the Python script and the page.
  let state = BigInt(`0x${createHash('sha256').update(SEED_LABEL).digest('hex')}`) % (P - 1n) + 1n;
  let bits = '';
  for (let index = 0; index < 32; index += 1) {
    bits += half(state);
    state = modPow(G, state, P);
  }
  await expectVerdict(page, 'bm-vector', { text: 'FIXED-SEED VECTOR REPRODUCED', state: 'pass' });
  await expect(page.locator('#bm-vector-verdict')).toHaveAttribute('data-value', bits);
});

test('Blum–Micali stream re-derives from its raw states and prints them last-first', async ({ page }) => {
  await page.locator('#bm-length').selectOption('32');
  await page.locator('#bm-generate').click();
  await expect(page.locator('#bm-status')).toContainText('Fresh 32-bit output', { timeout: 60_000 });
  const data = await raw<{ seed: string; states: string[]; chainBits: string; emitted: string }>(page, 'bm-stream-raw');
  const seed = BigInt(`0x${data.seed}`);
  const states = [seed];
  while (states.length < 32) states.push(modPow(G, states[states.length - 1]!, P));
  expect(data.states).toEqual(states.map((value) => value.toString(16)));
  const chainBits = states.map(half).join('');
  const emitted = [...chainBits].reverse().join('');
  const stream = await readClaim(page, 'bm-stream');
  expect(claimField(stream, 'Seed x₀')).toBe(shortHex(seed));
  expect(claimField(stream, 'Output, last state first')).toBe(emitted);
  expect(claimField(stream, 'Exponentiations')).toBe('31');
  expect(stream.value).toBe(emitted);
});

test('Blum–Micali reduction recovers each discrete log that brute force confirms', async ({ page }) => {
  const total = TOY_P - 1;
  const epsilons: Record<string, number> = { perfect: 1 / 2, quarter: 1 / 4, eighth: 1 / 8 };
  for (const option of ['perfect', 'quarter', 'eighth']) {
    await page.locator('#bm-oracle').selectOption(option);
    await page.locator('#bm-invert').click();
    await expect(page.locator('#bm-invert-status')).not.toContainText('Building', { timeout: 60_000 });
    await expect(page.locator('#bm-invert-status')).toHaveText('Fresh inversion complete.');
    const data = await raw<{ y: number; recovered: number | null; bruteForce: number; oracleCorrect: number; oracleTotal: number; bits: string }>(page, 'bm-reduction-raw');
    // Brute force here, not the page's: walk the powers of 5 until y appears.
    let value = 1;
    let index = 0;
    while (value !== data.y) { value = (value * TOY_G) % TOY_P; index += 1; }
    const epsilon = epsilons[option]!;
    expect(data.oracleTotal).toBe(total);
    expect(data.oracleCorrect).toBe(total - Math.floor((1 / 2 - epsilon) * total));
    const reduction = await readClaim(page, 'bm-reduction');
    expect(claimField(reduction, 'Predictor right on (exact count)')).toBe(`${data.oracleCorrect} / ${total}`);
    expect(claimField(reduction, 'Brute-force index of y')).toBe(String(index === 0 ? total : index));
    expect(data.recovered).not.toBeNull();
    expect(data.recovered! % total).toBe(index % total);
    expect(claimField(reduction, 'Recovered exponent')).toBe(String(data.recovered));
    if (option === 'perfect') {
      // Lemma 1 reads one bit per step, right to left.
      expect(Number.parseInt(data.bits, 2)).toBe(data.recovered);
      await expect(page.locator('#bm-reduction tbody tr')).toHaveCount(data.bits.length);
    } else {
      expect(claimField(reduction, 'Segments t = ⌈2/ε⌉')).toBe(String(Math.ceil(2 / epsilon)));
      expect(claimField(reduction, 'Votes per root, trials(ε/2, 1/40)')).toBe(String(Math.ceil(1 / (4 * (epsilon / 2) ** 2 * (1 / 40)))));
    }
    await expectVerdict(page, 'bm-inversion', { text: 'DISCRETE LOG RECOVERED', state: 'pass' });
  }
});

test('Blum–Micali counter generator is broken and the hybrid ledger finds the predicted bit', async ({ page }) => {
  const trials = 200;
  await page.locator('#bm-construction').selectOption('counter');
  await page.locator('#bm-adversary').selectOption('all-equal');
  await setNumber(page, '#bm-trials', String(trials));
  await page.locator('#bm-game-run').click();
  await expect(page.locator('#bm-game-status')).toContainText(`Fresh game: ${trials} trials`, { timeout: 60_000 });
  const game = await readClaim(page, 'bm-game');
  const wins = Number(claimField(game, 'Wins'));
  expect(wins + Number(claimField(game, 'Losses'))).toBe(trials);
  expect(Number(claimField(game, 'Trials'))).toBe(trials);
  const [saidReal, realWorld] = claimField(game, 'Said "generator" in the generator world').split(' / ').map(Number);
  const [saidUniform, uniformWorld] = claimField(game, 'Said "generator" in the uniform world').split(' / ').map(Number);
  expect(realWorld! + uniformWorld!).toBe(trials);
  // The counter repeats one bit, so the run test says "generator" on every real sample.
  expect(saidReal).toBe(realWorld);
  // Wins are the right answers in each world.
  expect(wins).toBe(saidReal! + (uniformWorld! - saidUniform!));
  const advantage = (2 * wins) / trials - 1;
  expect(claimField(game, 'Advantage 2·wins/trials − 1')).toBe(formatted(advantage));
  const [low, high] = wilsonProportion(wins, trials);
  expect(claimField(game, 'Wilson 95% interval')).toBe(`[${formatted(2 * low - 1)}, ${formatted(2 * high - 1)}]`);
  // Only 2 of the 16 uniform strings are constant, so the exact advantage is 7/8.
  expect(advantage).toBeGreaterThan(0.5);
  await expectVerdict(page, 'bm-prg', { text: 'BROKEN: ADVANTAGE', state: 'alarm' });

  await page.locator('#bm-hybrid-run').click();
  await expect(page.locator('#bm-game-status')).toContainText('Fresh hybrid ledger', { timeout: 60_000 });
  const ledger = await readClaim(page, 'bm-hybrids');
  const counts = (await page.locator('#bm-hybrids tr[data-hybrid] [data-field="count"]').allTextContents())
    .map((text) => Number(text.split(' / ')[0]));
  expect(counts).toHaveLength(5);
  expect(counts[4]).toBe(trials);
  let best = 0;
  for (let j = 1; j < 4; j += 1) if (Math.abs(counts[j + 1]! - counts[j]!) > Math.abs(counts[best + 1]! - counts[best]!)) best = j;
  expect(best).toBe(3);
  const gap = (counts[4]! - counts[3]!) / trials;
  expect(claimField(ledger, 'End-to-end gap H4 − H0')).toBe(formatted((counts[4]! - counts[0]!) / trials));
  expect(claimField(ledger, 'Largest hop')).toBe(`H3 → H4, gap ${formatted(gap)}`);
  expect(claimField(ledger, "Yao's forecast 1/2 + gap")).toBe(formatted(0.5 + gap));
  // With three equal bits in front, the predictor keeps c exactly when c repeats them: always right.
  expect(claimField(ledger, 'Predictor for bit 4 from the 3 before it')).toBe(`${trials} / ${trials} right`);
});

test('Blum–Micali null control verdict follows its own interval', async ({ page }) => {
  await setNumber(page, '#bm-trials', '10');
  await page.locator('#bm-game-run').click();
  await expect(page.locator('#bm-game-status')).toContainText('Fresh game: 10 trials', { timeout: 60_000 });
  const wins = Number(claimField(await readClaim(page, 'bm-game'), 'Wins'));
  const [low, high] = wilsonProportion(wins, 10);
  const flat = 2 * low - 1 <= 0 && 2 * high - 1 >= 0;
  await expect(page.locator('#bm-game-verdict')).toContainText(flat ? 'NO ADVANTAGE FOUND BY THESE ADVERSARIES' : 'BROKEN: ADVANTAGE');
  await expect(page.locator('#bm-game-verdict')).toHaveAttribute('data-tone', flat ? 'neutral' : 'alarm');
  await setNumber(page, '#bm-trials', '5');
  await expect(page.locator('#bm-game-verdict')).toContainText('RESULT RETIRED');
  await page.locator('#bm-game-run').click();
  await expect(page.locator('#bm-game-verdict')).toContainText('INPUT REFUSED');
  await expect(page.locator('#bm-game-status')).toContainText('Trials must be an integer from 10 to 200');
});

test('Blum–Micali parity is balanced, passes the frequency test and is predicted every time', async ({ page }) => {
  await expect(page.locator('#kat-strip')).toHaveAttribute('data-state', 'pass');
  await page.locator('#bm-parity-run').click();
  await expect(page.locator('#bm-parity-status')).toContainText('Fresh parity samples', { timeout: 60_000 });
  const samples = await raw<{ x: string; y: string; lsb: number; predictedLsb: number }[]>(page, 'bm-parity-raw');
  expect(samples).toHaveLength(24);
  let ones = 0;
  for (const sample of samples) {
    const x = BigInt(`0x${sample.x}`);
    const y = modPow(G, x, P);
    expect(sample.y).toBe(y.toString(16));
    const parity = Number(x & 1n);
    ones += parity;
    expect(sample.lsb).toBe(parity);
    // Euler's criterion, independently: y is a square exactly when x is even.
    expect(modPow(y, Q, P) === 1n ? 0 : 1).toBe(parity);
    expect(sample.predictedLsb).toBe(parity);
  }
  const parity = await readClaim(page, 'bm-parity');
  expect(claimField(parity, 'Odd exponents in [1, p − 1]')).toBe('(p − 1)/2 of p − 1: exactly half');
  expect(claimField(parity, 'Frequency test: odd x drawn')).toBe(`${ones} / 24`);
  const [low, high] = wilsonProportion(ones, 24);
  expect(claimField(parity, 'Share of ones, Wilson 95%')).toBe(`[${formatted(low)}, ${formatted(high)}]`);
  expect(claimField(parity, 'Euler predictor right')).toBe('24 / 24');
  expect(claimField(parity, 'Jacobi symbol agrees with Euler')).toBe('24 / 24');
  expect(parity.value).toBe('24');
  await expectVerdict(page, 'bm-parity-check', { text: 'PARITY PREDICTED IN EVERY SAMPLE', state: 'alarm' });
  await expect(page.locator('.bm-limitation')).toBeVisible();
  await expect(page.locator('.bm-limitation')).toContainText('not thereby hard-core');
});

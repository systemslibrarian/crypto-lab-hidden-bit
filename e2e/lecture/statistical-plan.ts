import { expect } from '@playwright/test';
import type { RefCase } from './ref-attacks';

export type Role = 'reference' | 'null' | 'sound';
export interface Counts {
  completed: number;
  wins: number;
  errors: number;
}
export interface Batch extends Counts {
  success: number;
  advantage?: number;
  low: number;
  high: number;
}
export interface Acceptance {
  readonly trials: number;
  readonly minimumWins: number;
  readonly maximumWins: number;
  readonly rationale: string;
}

/**
 * Fixed BEFORE collecting evidence. These are regression acceptance limits,
 * not the student-facing 95% interval. That interval is checked independently.
 *
 * H6: p=(1+[1-product(i=1..1999)(1-i/10^6)])/2.
 * H15: p >= 5/8-2^-129, so only a lower rejection boundary is justified.
 * H5: p=1-2^-9. Other reference failures are at most cryptographically tiny.
 *
 * Exact-binomial rejection probabilities per comparison:
 * H6 reference <=1.619e-7; H15 reference <=1.102e-8;
 * H5 reference <=1.045e-8; N500 null <=1.921e-8;
 * N600 null <=9.716e-10; H15 sound N3000 uses the tighter integer
 * boundary 1276..1724. Union bound for the browser family's 66
 * distinguishing decisions is <4.6e-7 under the specified Bernoulli models.
 * No random batch is retried to obtain an acceptable result.
 */
export function acceptance(entry: RefCase, role: Role): Acceptance {
  if (entry.kind === 'collision') {
    return { trials: 200, minimumWins: role === 'reference' ? 200 : 0,
      maximumWins: role === 'reference' ? 200 : 0,
      rationale: role === 'reference' ? 'The constructive collision is exact.' : 'Independent negative/sound collision control.' };
  }
  if (role === 'reference') {
    if (entry.ref === 'H6') return { trials: 600, minimumWins: 525, maximumWins: 588,
      rationale: 'Exact birthday model; accepts advantage from 0.75 to 0.96.' };
    if (entry.ref === 'H15') return { trials: 3000, minimumWins: 1726, maximumWins: 3000,
      rationale: 'One-sided check of the attack lower bound; additional successes remain valid.' };
    if (entry.ref === 'H5') return { trials: 400, minimumWins: 391, maximumWins: 400,
      rationale: 'HMAC with a zero byte: keep the strong advantage >0.95 check.' };
    return { trials: 200, minimumWins: 200, maximumWins: 200,
      rationale: 'Exact or cryptographically near-certain constructive reference.' };
  }
  if (role === 'sound' && entry.ref === 'H15') return { trials: 3000, minimumWins: 1276, maximumWins: 1724,
    rationale: 'Strict |advantage|<0.15 by integer count, separating the minimum weak advantage 0.25 with high power.' };
  if (role === 'sound' && entry.ref === 'H6') return { trials: 500, minimumWins: 188, maximumWins: 312,
    rationale: 'Keep strict |advantage|<0.25 while limiting the expensive FF1 sound sample.' };
  return { trials: 600, minimumWins: 226, maximumWins: 374,
    rationale: 'Keep strict |advantage|<0.25 with a family-appropriate sample size.' };
}

/** Apply the predefined acceptance once to the total, with no optional stopping. */
export function assertAcceptedTotal(entry: RefCase, role: Role, total: Counts): void {
  const plan = acceptance(entry, role);
  const label = `${entry.ref} ${role}`;
  expect(total.completed, label).toBe(plan.trials);
  expect(total.errors, label).toBe(0);
  expect(Number.isInteger(total.wins), label).toBe(true);
  expect(total.wins, `${label}: ${plan.rationale}`).toBeGreaterThanOrEqual(plan.minimumWins);
  expect(total.wins, `${label}: ${plan.rationale}`).toBeLessThanOrEqual(plan.maximumWins);
  if (entry.kind === 'distinguishing' && role !== 'reference') {
    expect(Math.abs(2 * total.wins / total.completed - 1), `${label}: retain existing null threshold`).toBeLessThan(0.25);
  }
}

/**
 * Verify every displayed batch independently, including each of H15's three
 * fixed 1,000-trial batches. The panel's 1,000-trial cap stays intact. Intermediate
 * H15 batches have no statistical pass/fail boundary: only the predeclared total
 * is accepted or rejected after all three finish.
 * No import from the production statistics module is used.
 */
export function assertDisplayedBatch(entry: RefCase, role: Role, batch: Batch, expectedTrials: number): void {
  const label = `${entry.ref} ${role} displayed batch`;
  expect(batch.completed, label).toBe(expectedTrials);
  expect(batch.errors, label).toBe(0);
  expect(Number.isInteger(batch.wins), label).toBe(true);
  expect(batch.wins, label).toBeGreaterThanOrEqual(0);
  expect(batch.wins, label).toBeLessThanOrEqual(batch.completed);
  const n = batch.completed;
  const p = batch.wins / n;
  expect(batch.success, `${label}: success comes from the actual win count`).toBeCloseTo(p, 12);
  const z = 1.959963984540054;
  const denominator = 1 + z * z / n;
  const center = (p + z * z / (2 * n)) / denominator;
  const radius = z / denominator * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  const probabilityLow = Math.max(0, center - radius);
  const probabilityHigh = Math.min(1, center + radius);
  if (entry.kind === 'collision') {
    expect(batch.advantage, `${label}: collision success has no guessing advantage`).toBeUndefined();
    expect(batch.low, `${label}: displayed Wilson95 lower endpoint`).toBeCloseTo(probabilityLow, 12);
    expect(batch.high, `${label}: displayed Wilson95 upper endpoint`).toBeCloseTo(probabilityHigh, 12);
  } else {
    expect(batch.advantage, `${label}: advantage comes from the actual win count`).toBeCloseTo(2 * p - 1, 12);
    expect(batch.low, `${label}: displayed Wilson95 lower endpoint`).toBeCloseTo(2 * probabilityLow - 1, 12);
    expect(batch.high, `${label}: displayed Wilson95 upper endpoint`).toBeCloseTo(2 * probabilityHigh - 1, 12);
  }
}

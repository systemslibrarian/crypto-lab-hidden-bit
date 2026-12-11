import type { ChallengeKind, StudentMetric, StudentMetricKind } from './types';

const KIND: Readonly<Record<StudentMetricKind, ChallengeKind>> = {
  distinguishing: 'Distinguish',
  forgery: 'Forge',
  'ciphertext-forgery': 'Forge',
  collision: 'Build',
  recovery: 'Recover',
  prediction: 'Predict',
  build: 'Build',
};

const EXPLANATION: Readonly<Record<StudentMetricKind, string>> = {
  distinguishing: "Success rate is wins / completed games. This lab reports 2 × success rate − 1, retaining negative sample estimates. An advantage near zero describes this program's performance; it does not prove the construction secure.",
  forgery: 'Forgery success is wins / completed games: the fraction of independent games in which a fresh submitted message and tag pass the verifier. The Wilson interval describes sampling uncertainty for this program. A sample does not prove that the construction is unforgeable.',
  'ciphertext-forgery': 'Forgery success is wins / completed games: the fraction of independent games in which a submitted ciphertext that the encryption oracle never returned is accepted by decryption. The Wilson interval describes sampling uncertainty for this program. A sample does not prove that the scheme resists forgery.',
  collision: 'Collision success is wins / completed games: the fraction of independent games in which two different submitted inputs have the same hash value. The Wilson interval describes sampling uncertainty for this program. A sample does not prove that the hash is collision resistant.',
  recovery: 'Recovery success is wins / completed games: the fraction of independent games in which the submitted bytes equal the target specified by the game. The Wilson interval describes sampling uncertainty for this program under the stated target distribution.',
  prediction: 'Prediction accuracy is correct answers / completed scenarios. The Wilson interval describes sampling uncertainty under the scenario distribution stated by this exercise; it does not extend the result to other scenarios.',
  build: 'Construction success is accepted inputs / completed attempts. The Wilson interval describes sampling uncertainty for the independent cases or randomized attempts specified by this exercise; it does not prove that every input satisfies the condition.',
};

export const metricKind = (metric: StudentMetric): ChallengeKind => KIND[metric.kind];

export function metricExplanation(metric: StudentMetric): string {
  return metric.explanation ?? (metric.mode === 'exact'
    ? 'This is one exact check of the submitted answer against the stated condition. The checker reports whether that condition is met; no success probability or sampling interval is estimated.'
    : EXPLANATION[metric.kind]);
}

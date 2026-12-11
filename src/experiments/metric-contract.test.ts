import { describe, expect, it } from 'vitest';
import { metricExplanation, metricKind } from './metrics';
import { pythonApiHint, pythonStarterFor } from './python-text';
import type { StudentExercise, StudentMetricKind } from './types';

function exercise(kind: StudentMetricKind): StudentExercise<unknown> {
  return {
    id: kind, label: kind, description: 'Public contract fixture.',
    inputHint: 'The owning adapter supplies widths, encoding and public methods.',
    apiHint: 'async function attack(oracle) returns the documented answer.',
    metric: { kind }, starter: 'async function attack(oracle) { return 0; }',
    createGame: () => { throw new Error('This source-shape test does not execute a game.'); },
  };
}

describe('canonical shared Challenge contracts', () => {
  it('has correctly typed synchronous fallback entry points without oracle or attack logic', () => {
    const signatures: Readonly<Record<StudentMetricKind, string>> = {
      distinguishing: 'def adversary(oracle) -> int:',
      forgery: 'def forge(oracle) -> tuple[bytes, bytes]:',
      'ciphertext-forgery': 'def forge(oracle) -> dict[str, bytes]:',
      collision: 'def attack(oracle) -> dict[str, bytes]:',
      recovery: 'def recover(oracle) -> bytes:',
      prediction: 'def predict(scenario) -> int:',
      build: 'def build_input() -> bytes:',
    };
    for (const [kind, signature] of Object.entries(signatures)) {
      const source = pythonStarterFor(exercise(kind as StudentMetricKind));
      expect(source.split('\n')[0]).toBe(signature);
      const executable = source.split('\n').filter((line) => !line.trimStart().startsWith('#')).join('\n');
      expect(executable).not.toMatch(/\basync\b|\bawait\b|oracle\.|scenario\./);
    }
    expect(pythonApiHint('async function attack(oracle) returns { message, tag }.', 'forgery'))
      .toBe('def forge(oracle) -> tuple[bytes, bytes] returns (message, tag).');
  });

  it('names the actual metric instead of substituting collision or forgery language', () => {
    for (const [kind, label, phrase] of [
      ['recovery', 'Recover', 'Recovery success'],
      ['prediction', 'Predict', 'Prediction accuracy'],
      ['build', 'Build', 'Construction success'],
    ] as const) {
      expect(metricKind({ kind })).toBe(label);
      expect(metricExplanation({ kind })).toContain(phrase);
      expect(metricExplanation({ kind })).not.toMatch(/Forgery|Collision/);
    }
    expect(metricKind({ kind: 'distinguishing' })).toBe('Distinguish');
    expect(metricKind({ kind: 'forgery' })).toBe('Forge');
    expect(metricKind({ kind: 'collision' })).toBe('Build');
  });

  it('distinguishes exact checking from sampled assumptions and preserves authored contracts', () => {
    expect(metricExplanation({ kind: 'build', mode: 'exact' })).toContain('one exact check');
    expect(metricExplanation({ kind: 'build', mode: 'exact' })).not.toContain('Wilson');
    expect(metricExplanation({ kind: 'distinguishing' })).toContain('2 × success rate − 1');
    expect(metricExplanation({ kind: 'forgery' })).toContain('Wilson interval');
    expect(metricExplanation({ kind: 'prediction', explanation: 'Each scenario is sampled independently from the stated finite set.' }))
      .toBe('Each scenario is sampled independently from the stated finite set.');
    const authored = { ...exercise('prediction'), python: { starter: 'def predict(scenario) -> bool:\n    return False\n' } };
    expect(pythonStarterFor(authored)).toBe(authored.python.starter);
  });
});

import type { StudentExercise, StudentMetricKind } from './types';

const SIGNATURE: Readonly<Record<StudentMetricKind, string>> = {
  distinguishing: 'def adversary(oracle) -> int',
  forgery: 'def forge(oracle) -> tuple[bytes, bytes]',
  'ciphertext-forgery': 'def forge(oracle) -> dict[str, bytes]',
  collision: 'def attack(oracle) -> dict[str, bytes]',
  recovery: 'def recover(oracle) -> bytes',
  prediction: 'def predict(scenario) -> int',
  build: 'def build_input() -> bytes',
};

/**
 * Python wording for an exercise's JavaScript API hint, used when the exercise
 * does not write its own. The oracle methods and arguments are the same in both
 * languages; only the syntax around them differs.
 */
export function pythonApiHint(hint: string, kind: StudentMetricKind = 'distinguishing'): string {
  return hint
    .replace(/async function attack\(oracle\)/g, SIGNATURE[kind])
    .replace(/\{ message, tag \}/g, kind === 'forgery' ? '(message, tag)' : "{'message': m, 'tag': t}")
    .replace(/\{ ciphertext \}/g, "{'ciphertext': c}")
    .replace(/\{ seq, ciphertext \}/g, "{'seq': s, 'ciphertext': c}")
    .replace(/\{ x1, x2 \}/g, "{'x1': a, 'x2': b}")
    .replace(/\bawait /g, '')
    .replace(/\bUint8Array\b/g, 'bytes')
    .replace(/an array or bytes/g, 'bytes');
}

/** The exercise's own Python starter, or a shape-only starter written from its metric. */
export function pythonStarterFor(exercise: StudentExercise<unknown>): string {
  if (exercise.python?.starter) return exercise.python.starter;
  const hint = `    # ${pythonApiHint(exercise.apiHint, exercise.metric.kind)}`;
  const helpers = '    # Helpers in scope: hex, bytes, xor, blocks, concat, equal, complement, fill.';
  const header = `${SIGNATURE[exercise.metric.kind]}:\n${hint}\n${helpers}`;
  switch (exercise.metric.kind) {
    case 'distinguishing':
      return `${header}\n    # TODO: query the oracle and test a property the real world has.\n    return 0  # use the bit convention stated by this exercise\n`;
    case 'forgery':
      return `${header}\n    # TODO: choose a fresh message and tag in the formats stated above.\n    message, tag = b"", b""\n    return message, tag\n`;
    case 'ciphertext-forgery':
      return `${header}\n    # TODO: a ciphertext in the stated format that was not returned by the oracle.\n    ciphertext = b""\n    return {'ciphertext': ciphertext}\n`;
    case 'collision':
      return `${header}\n    # TODO: two different inputs of the documented widths with the same hash.\n    x1, x2 = b"", b""\n    return {'x1': x1, 'x2': x2}\n`;
    case 'recovery':
      return `${header}\n    # TODO: recover the target using its documented width, encoding and byte order.\n    return b""\n`;
    case 'prediction':
      return `${header}\n    # scenario exposes only the public methods described above.\n    # TODO: predict the specified answer from that public information.\n    return 0\n`;
    case 'build':
      return `${header}\n    # TODO: build one input in the exact serialized format described above.\n    return b""\n`;
  }
}

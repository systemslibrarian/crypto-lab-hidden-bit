import type { StudentExercise } from './types';

/**
 * Python wording for an exercise's JavaScript API hint, used when the exercise
 * does not write its own. The oracle methods and arguments are the same in both
 * languages; only the syntax around them differs.
 */
export function pythonApiHint(hint: string): string {
  return hint
    .replace(/async function attack\(oracle\)/g, 'async def attack(oracle)')
    .replace(/\{ message, tag \}/g, "{'message': m, 'tag': t}")
    .replace(/\{ ciphertext \}/g, "{'ciphertext': c}")
    .replace(/\{ seq, ciphertext \}/g, "{'seq': s, 'ciphertext': c}")
    .replace(/\{ x1, x2 \}/g, "{'x1': a, 'x2': b}")
    .replace(/\bUint8Array\b/g, 'bytes')
    .replace(/an array or bytes/g, 'bytes');
}

/** The exercise's own Python starter, or a shape-only starter written from its metric. */
export function pythonStarterFor(exercise: StudentExercise<unknown>): string {
  if (exercise.python?.starter) return exercise.python.starter;
  const hint = `    # ${pythonApiHint(exercise.apiHint)}`;
  const helpers = '    # Helpers in scope: xor, blocks, concat, equal, complement, fill.';
  switch (exercise.metric.kind) {
    case 'distinguishing':
      return `async def attack(oracle):\n${hint}\n${helpers}\n    # TODO: query the oracle and test a property the real world has.\n    return 0  # 1 = real, 0 = random\n`;
    case 'forgery':
      return `async def attack(oracle):\n${hint}\n${helpers}\n    message = fill(32, 1)  # must never have been sent to the tag oracle\n    tag = bytes(16)        # TODO: a tag the verifier accepts\n    return {'message': message, 'tag': tag}\n`;
    case 'ciphertext-forgery':
      return `async def attack(oracle):\n${hint}\n${helpers}\n    ciphertext = bytes(48)  # TODO: a ciphertext the oracle never returned that still decrypts\n    return {'ciphertext': ciphertext}\n`;
    case 'collision':
      return `async def attack(oracle):\n${hint}\n${helpers}\n    x1 = bytes(16)\n    x2 = fill(16, 1)  # TODO: a different input with the same hash\n    return {'x1': x1, 'x2': x2}\n`;
  }
}

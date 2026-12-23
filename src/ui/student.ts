import { mountStudentWorkspace, type StudentExercise, type StudentOutcome } from '../experiments';
import {
  createRealRandomGame,
  MAX_STUDENT_QUERIES,
  MAX_STUDENT_TRIALS,
  REAL_RANDOM_EXERCISES,
  STUDENT_STARTER,
  workedAttack,
  type RealRandomTrace,
} from '../game/real-random';
import { lectureExercises, type LectureAnswer } from '../game/lecture/exercises';
import { readingSectionMarkup } from '../game/lecture/reading';
import { EXPOSED_BIT_EXTENSION_PYTHON, ORIGINAL_PYTHON_STARTER, ORIGINAL_PYTHON_WORKED } from '../game/lecture/solutions';
import { query } from './dom';
import { hydrateIcons } from './icons';

const EXPLANATIONS: Readonly<Record<string, string>> = {
  'aes-ecb': 'The worked attack submits two identical blocks and compares the two returned blocks. They match in every real ECB response; two independent random 128-bit blocks match with probability 2⁻¹²⁸. With a fair hidden bit, success is 1 − 2⁻¹²⁹. Ordinary classroom samples cannot reveal that tiny shortfall from certainty.',
  'toy-ecb': 'The worked attack submits two equal four-bit blocks. A permutation maps them to equal outputs. In the random world, the second output matches the first with probability 1/16. Success is therefore (1 + 15/16)/2 = 31/32; normalized advantage is 15/16. This small permutation is a toy block cipher, not a smaller AES.',
  'leaked-bit': 'The worked attack submits zero and tests the low output bit. The real construction preserves that plaintext bit, so it is always zero. A random byte has low bit zero with probability 1/2. Success is therefore (1 + 1/2)/2 = 3/4; normalized advantage is 1/2. These predictions describe this one-query attack; another strategy can perform differently.',
};


const EXPOSED_BIT_EXTENSION = {
  title: 'EIGHT-QUERY EXPOSED-BIT ATTACK',
  prediction: 'Theoretical success: 1 − 2⁻⁹ = 511/512. Normalized advantage: 1 − 2⁻⁸ = 255/256.',
  explanation: 'The one-query prediction is not an upper bound for this game. Query zero eight times and return real only if every low output bit is zero. This always returns real in the real world. Eight independent random low bits are all zero with probability 2⁻⁸, so fair-bit success is 1 − 2⁻⁹. A different two-query attack tests C₁ XOR C₂ = M₁ XOR M₂: the fixed real mask cancels, while two random bytes satisfy that full-byte relation with probability 1/256. That two-query test also has success 511/512 and advantage 255/256. These describe two specified strategies, not an upper bound. The key is fixed within the real game; random responses are fresh on every call.',
  pythonSource: EXPOSED_BIT_EXTENSION_PYTHON,
  source: `async function attack(oracle) {
  // Eight queries, within this game's public query limit.
  let allLowBitsZero = true;
  for (let i = 0; i < 8; i += 1) {
    const ciphertext = await oracle.encrypt([0]);
    if ((ciphertext[0] & 1) !== 0) allLowBitsZero = false;
  }
  return allLowBitsZero ? 1 : 0;
}`,
};

function outcome(trace: RealRandomTrace): StudentOutcome {
  const encode = (values: readonly number[]): string => trace.exercise === 'toy-ecb'
    ? `[${values.map((value) => value.toString(16)).join(', ')}] (four-bit blocks)`
    : values.map((value) => value.toString(16).padStart(2, '0')).join(' ');
  return {
    won: trace.won,
    title: trace.won ? 'GUESS MATCHED THE WORLD' : 'GUESS DID NOT MATCH',
    detail: `The program returned ${trace.guess}; the hidden bit was ${trace.bit} (${trace.bit === 1 ? 'real construction' : 'uniform random strings'}).`,
    distinguishing: { bit: trace.bit, guess: trace.guess },
    queries: trace.queries.map((entry) => ({ input: encode(entry.input), output: encode(entry.output) })),
    record: { bit: trace.bit, guess: trace.guess, won: trace.won, exercise: trace.exercise, queries: trace.queries.map((entry) => ({ input: entry.input, output: entry.output })) },
  };
}

/** The two toy-parameter exercises sit in their own section, after the lecture-note games. */
const WARM_UP_GROUP = 'Warm-up · toy parameters';
const WARM_UP_IDS: ReadonlySet<string> = new Set(['toy-ecb', 'leaked-bit']);
export const WARM_UP_SCOPE_NOTE = 'Warm-up with toy parameters, for practising oracle queries. The lecture-note exercises use full-size primitives and test how they are composed.';

const exercises: readonly StudentExercise<0 | 1>[] = REAL_RANDOM_EXERCISES.map((exercise) => ({
  id: exercise.id,
  label: exercise.label,
  ...(WARM_UP_IDS.has(exercise.id) ? { group: WARM_UP_GROUP } : {}),
  description: WARM_UP_IDS.has(exercise.id) ? `${exercise.description} ${WARM_UP_SCOPE_NOTE}` : exercise.description,
  inputHint: exercise.inputHint,
  apiHint: 'async function attack(oracle) returns a bit. Call await oracle.encrypt(message) with an array or Uint8Array; the response is a Uint8Array. The starter only guesses.',
  metric: { kind: 'distinguishing' },
  starter: STUDENT_STARTER,
  python: { starter: ORIGINAL_PYTHON_STARTER, apiHint: 'def adversary(oracle) -> int returns a bit. Call oracle.encrypt(message) with bytes or a list of numbers; the response is bytes. The starter only guesses.' },
  worked: {
    source: workedAttack(exercise.id),
    pythonSource: ORIGINAL_PYTHON_WORKED[exercise.id],
    title: 'ONE-QUERY WORKED ATTACK',
    prediction: `Theoretical success: ${exercise.referenceSuccess}. Normalized advantage: ${exercise.referenceAdvantage}.`,
    explanation: EXPLANATIONS[exercise.id] ?? 'Compare the same submitted strategy in both worlds; its prediction is specific to this named exercise.',
    ...(exercise.id === 'leaked-bit' ? { extension: EXPOSED_BIT_EXTENSION } : {}),
  },
  createGame: () => {
    const game = createRealRandomGame(exercise.id);
    return {
      oracles: { encrypt: (message) => game.encrypt(message) },
      parseResult: (raw) => {
        if (raw !== 0 && raw !== 1) throw new Error('attack(oracle) must return the number 0 or 1.');
        return raw;
      },
      finish: (guess) => outcome(game.finish(guess)),
    };
  },
}));

export function initStudent(): void {
  query<HTMLElement>('#lecture-reading').innerHTML = readingSectionMarkup();
  mountStudentWorkspace(query<HTMLElement>('#challenge'), {
    // The lecture-note exercises come first, so the page opens on H1. Every one
    // ships a card, a starter and (since Dec 2026) a worked solution in both
    // languages. Then AES-ECB in its own section, and the two toys as a warm-up.
    exercises: [...lectureExercises('weak'), ...exercises] as StudentExercise<LectureAnswer>[],
    defaultGroup: 'Real vs random strings (original exercises)',
    kind: 'Distinguish',
    level: 'Advanced',
    goal: 'Write a program that tells the real construction from its comparison world, then measure how often it succeeds.',
    languages: ['python'],
    kicker: 'STUDENT-WRITTEN ADVERSARIES',
    badge: 'EXHIBIT 09',
    intro: 'Write a program that tests a weakness in the selected construction. Comparing its predicted and measured results shows how a construction can fail even when its underlying primitive works correctly.',
    worldsLabel: 'The two worlds in this game',
    worlds: [
      { label: 'WORLD 1 · REAL', title: 'The construction answers', description: 'Your queries go to the construction under one secret key. That key stays fixed throughout this game.' },
      { label: 'WORLD 0', title: 'The comparison world answers', description: 'In the PRF games, a random function answers: a repeated input gets the same answer. In the real-vs-random-string games, each response is a fresh uniform string. In the left-or-right game, the oracle really encrypts your first submitted message. Each card states its game.' },
    ],
    rules: `Distinguishing games: each game starts with a fresh key and a fair hidden bit. Return 1 for real or 0 for random; in the left-or-right game H7, return 1 if M1 was encrypted and 0 if M0 was. Collision games H10–H13 have no secret and no hidden bit: return {"x1": x1, "x2": x2}. The three original exercises allow at most ${MAX_STUDENT_QUERIES} queries per game. Each lecture-note exercise states its own game, query budget and target on its card. Every game runs your program again from the start, with fresh variables. The three original exercises compare real ciphertexts with random strings (real-vs-random-string, IND$-CPA). Exhibit 01 uses a left-or-right game instead: one bit chooses between two plaintexts, and the ciphertext is real in both worlds. These are different security definitions.`,
    runtimeHint: 'Code runs in an isolated frame and worker, with a fresh Python namespace for each game. Your program receives oracle responses, never the key or hidden bit. A game that runs longer than 4 seconds is stopped. Code errors and interrupted games are reported separately.',
    traceHint: 'The world is revealed only after your program has committed its guess. A new game starts from scratch.',
    classroom: {
      steps: [
        'State the observable property your attack tests, and calculate its probability in each world.',
        "Use the fair challenge bit to derive the success rate and the lab's normalized advantage.",
        'Implement the adversary. Step through one game, then run a batch and compare it with your prediction.',
        'Explain any disagreement. Distinguish a coding error, sample variation, and an incorrect mathematical assumption.',
        'Compare the AES example with the small toy permutation. Explain why their rare random-world collisions are very different to observe.',
        'For the exposed-bit exercise, compare the one-query and eight-query attacks. Explain why a worked prediction is not an upper bound for every allowed adversary.',
      ],
      handIn: 'Hand in your code, construction, trial counts, prediction, measured result, batch history, and a short explanation. Report every attempted batch, including failures and stops; choosing only a favorable rerun changes what the evidence means.',
      link: { href: 'https://github.com/systemslibrarian/crypto-lab-hidden-bit/blob/main/docs/student-adversaries.md', label: 'Open the complete worksheet and instructor notes' },
    },
    maxTrials: MAX_STUDENT_TRIALS,
    pythonKit: { href: 'hidden-bit-python-kit.zip', label: 'Download the Python kit (H1–H15)' },
    worksheets: { student: 'worksheets/', instructor: 'worksheets/instructor.html' },
    onMount: hydrateIcons,
  });
}

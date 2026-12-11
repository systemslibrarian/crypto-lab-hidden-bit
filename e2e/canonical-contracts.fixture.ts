/** Test-only public bridge/checker fixtures, never an installed lab or crypto claim. */
import { createBudgetedGame, hexString, mountStudentWorkspace, readBytes, readGuess, readRecord, type StudentExercise, type StudentMetricKind, type WireValue } from '../src/experiments';
import '../src/experiments/style.css';

type CaseId = 'recover-fixed' | 'predict-fixed' | 'build-fixed' | 'forge-fixed' | 'build-sampled-controls';
const definitions: readonly { id: CaseId; kind: StudentMetricKind; hint: string; starter: string }[] = [
  { id: 'recover-fixed', kind: 'recovery', hint: 'oracle.sample() returns exactly two public bytes. Return those two bytes unchanged.',
    starter: 'def recover(oracle) -> bytes:\n    # oracle.sample() returns exactly two public bytes.\n    # TODO: return the required two bytes, unchanged.\n    return bytes(2)\n' },
  { id: 'predict-fixed', kind: 'prediction', hint: 'scenario.values() returns {value: int, limit: int}. Return int 1 exactly when value exceeds limit, else 0.',
    starter: 'def predict(scenario) -> int:\n    # scenario.values() returns public integer fields value and limit.\n    # TODO: predict whether value exceeds limit; return 0 or 1.\n    return 0\n' },
  { id: 'build-fixed', kind: 'build', hint: 'No oracle. Return exactly three bytes: 0x00, 0xff, then 0x01.',
    starter: 'def build_input() -> bytes:\n    # No oracle; the serialized input has exactly three bytes.\n    # TODO: construct the byte sequence stated by the public condition.\n    return bytes(3)\n' },
  { id: 'forge-fixed', kind: 'forgery', hint: 'oracle.tag(m) accepts the single byte 0x00 and returns a public two-byte tag. Return (message, tag), each exactly two bytes; message must be 0x0102 and tag must be the returned public bytes.',
    starter: 'def forge(oracle) -> tuple[bytes, bytes]:\n    # oracle.tag accepts bytes([0]) and returns two public bytes.\n    # TODO: submit the specified fresh two-byte message and two-byte tag.\n    return bytes(2), bytes(2)\n' },
  { id: 'build-sampled-controls', kind: 'build', hint: 'Control-only fixture for restoring sampled-mode settings; no statistical claim is tested here.',
    starter: 'def build_input() -> bytes:\n    return bytes(3)\n' },
];

const bytesMatch = (answer: WireValue, expected: string): boolean => answer instanceof Uint8Array && hexString(answer) === expected;

function parse(id: CaseId, raw: unknown): WireValue {
  if (id === 'predict-fixed') return readGuess(raw);
  if (id === 'forge-fixed') {
    const pair = readRecord(raw, ['message', 'tag']);
    return { message: readBytes(pair.message, 'forge message', { exact: 2 }), tag: readBytes(pair.tag, 'forge tag', { exact: 2 }) };
  }
  return readBytes(raw, id === 'recover-fixed' ? 'recover result' : 'build result', { exact: id === 'recover-fixed' ? 2 : 3 });
}

const exercises: StudentExercise<WireValue>[] = definitions.map((definition) => ({
  id: definition.id, label: definition.id, description: 'A fixed, public interface fixture; the card states its execution mode.',
  inputHint: definition.hint, apiHint: definition.hint,
  metric: { kind: definition.kind, mode: definition.id === 'build-sampled-controls' ? 'sampled' : 'exact' },
  starter: 'async function attack(oracle) { return 0; }',
  python: { starter: definition.starter, apiHint: definition.hint },
  createGame: () => createBudgetedGame<WireValue>({
    budget: 1, publicLimit: 1,
    methods: definition.id === 'recover-fixed' ? {
      sample: { counted: true, run: () => new Uint8Array([0xa5, 0xc3]) },
    } : definition.id === 'predict-fixed' ? {
      values: { counted: false, run: () => ({ value: 3, limit: 2 }) },
    } : definition.id === 'forge-fixed' ? {
      tag: { counted: true, run: (raw) => {
        const message = readBytes(raw, 'public fixture tag input', { exact: 1 });
        if (message[0] !== 0) throw new Error('The public fixture accepts only byte zero.');
        return new Uint8Array([3, 4]);
      } },
    } : {},
    parseResult: (raw) => parse(definition.id, raw),
    judge: (answer) => {
      let won: boolean;
      if (definition.id === 'predict-fixed') won = answer === 1;
      else if (definition.id === 'forge-fixed') {
        const record = answer as Readonly<Record<string, WireValue>>;
        won = bytesMatch(record.message!, '0102') && bytesMatch(record.tag!, '0304');
      } else won = bytesMatch(answer, definition.id === 'recover-fixed' ? 'a5c3' : '00ff01');
      return { won, title: won ? 'FIXED CONDITION MET' : 'FIXED CONDITION NOT MET', detail: 'The checker compared the committed answer with the documented public fixture.', record: answer };
    },
  }),
}));

export function mountCanonicalContracts(): void {
  const panel = document.createElement('section');
  panel.id = 'challenge';
  document.body.append(panel);
  mountStudentWorkspace(panel, {
    kind: 'Recover', level: 'Beginner', goal: 'Submit the answer required by each fixed public contract.',
    exercises, languages: ['python'], primer: false,
    intro: 'These public fixtures check the shared component interface. Each Run checks one submitted answer.',
    rules: 'The four canonical cases use one exact check per Run. The sampled-mode item checks control restoration only. These public fixtures make no cryptographic security claim.',
    pyodideUrl: new URL('pyodide/', window.location.href).href,
  });
}

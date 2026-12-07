import { createNullControlGame } from '../src/game/real-random';
import { createStudentRuntime } from '../src/student/runtime';

/** Test-only module, never imported by the installed app or selected by a URL. */
export async function runTimingNullControl(tapes: number[][]) {
  const seed = 'hidden-bit-browser-timing-null-2026-12-07-v1';
  const trials = 1_000;
  const thresholdMs = 1;
  const source = `async function attack(oracle) {
    const started = performance.now();
    const reply = await oracle.encrypt(new Uint8Array(32));
    const elapsedMs = performance.now() - started;
    if (!(reply instanceof Uint8Array) || reply.constructor !== Uint8Array || reply.length !== 32 || Reflect.ownKeys(reply).length !== 32) throw new Error('Unexpected response structure');
    return { guess: elapsedMs >= 1 ? 1 : 0, elapsedMs };
  }`;
  const runtime = await createStudentRuntime(source);
  const rows: { bit: 0 | 1; guess: 0 | 1; won: boolean; elapsedMs: number }[] = [];
  try {
    for (let trial = 0; trial < trials; trial++) {
      // The complete entropy tape is prepared before the worker starts. Its
      // first byte selects the world; all key/output bytes are separate bytes.
      const tape = Uint8Array.from(tapes[trial]!);
      let cursor = 0;
      const game = createNullControlGame('aes-ecb', { randomBytes(length) {
        if (cursor + length > tape.length) throw new Error('Test entropy tape exhausted');
        const bytes = tape.slice(cursor, cursor + length);
        cursor += length;
        return bytes;
      } });
      const answer = await runtime.runAttack({
        oracles: { encrypt: (message) => game.encrypt(message) },
        parseResult(raw) {
          if (!raw || typeof raw !== 'object') throw new Error('Expected timing record');
          const value = raw as Record<string, unknown>;
          if (Object.keys(value).length !== 2 || (value.guess !== 0 && value.guess !== 1) || typeof value.elapsedMs !== 'number' || !Number.isFinite(value.elapsedMs) || value.elapsedMs < 0) throw new Error('Invalid timing record');
          return { guess: value.guess, elapsedMs: value.elapsedMs };
        },
      });
      const trace = game.finish(answer.guess);
      rows.push({ bit: trace.bit, guess: trace.guess, won: trace.won, elapsedMs: answer.elapsedMs });
    }
  } finally { runtime.dispose(); }
  return { seed, trials, thresholdMs, source, rows, survivingFrames: document.querySelectorAll('iframe').length };
}

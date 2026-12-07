import { estimateAdvantage } from '../game/advantage';
import {
  createRealRandomGame,
  MAX_STUDENT_QUERIES,
  MAX_STUDENT_TRIALS,
  REAL_RANDOM_EXERCISES,
  STUDENT_STARTER,
  workedAttack,
  type RealRandomExercise,
  type RealRandomTrace,
} from '../game/real-random';
import { createStudentRuntime } from '../student/runtime';
import { escapeHtml, formatNumber, nextFrame, query } from './dom';
import { hydrateIcons } from './icons';

type RunState = 'ready' | 'running' | 'complete' | 'step' | 'stopped' | 'error' | 'retired';

interface StudentResult {
  attempted: number;
  completed: number;
  wins: number;
  errors: number;
  interrupted: number;
  trace?: RealRandomTrace;
}

const emptyResult = (): StudentResult => ({
  attempted: 0, completed: 0, wins: 0, errors: 0, interrupted: 0,
});

const EXPLANATIONS: Record<RealRandomExercise, string> = {
  'aes-ecb': 'The worked attack submits two identical blocks and compares the two returned blocks. They match in every real ECB response; two independent random 128-bit blocks match with probability 2⁻¹²⁸. With a fair hidden bit, success is 1 − 2⁻¹²⁹. Ordinary classroom samples cannot reveal that tiny shortfall from certainty.',
  'toy-ecb': 'The worked attack submits two equal four-bit blocks. A permutation maps them to equal outputs. In the random world, the second output matches the first with probability 1/16. Success is therefore (1 + 15/16)/2 = 31/32; normalized advantage is 15/16. This small permutation is a toy block cipher, not a smaller AES.',
  'leaked-bit': 'The worked attack submits zero and tests the low output bit. The real construction preserves that plaintext bit, so it is always zero. A random byte has low bit zero with probability 1/2. Success is therefore (1 + 1/2)/2 = 3/4; normalized advantage is 1/2. These predictions describe this one-query attack; another strategy can perform differently.',
};

function markup(): string {
  return `
    <div class="experiment-header">
      <div>
        <p class="section-index">REAL ENCRYPTION OR UNIFORM RANDOM STRINGS</p>
        <h2>Write your own adversary</h2>
        <p>Choose the queries, write the test, and commit a guess. The lab supplies the hidden game and runs your program again from a fresh start for every trial.</p>
      </div>
      <span class="experiment-number">EXHIBIT 09</span>
    </div>

    <div class="student-worlds" role="group" aria-label="The two worlds in this game">
      <section><p class="section-index">WORLD 1 · REAL</p><h3>The construction answers</h3><p>Your queries are encrypted using one secret key. That key stays fixed throughout this game.</p></section>
      <section><p class="section-index">WORLD 0 · RANDOM</p><h3>Fresh random strings answer</h3><p>Every query receives an independent, uniformly random string of exactly the same bit length as its real response.</p></section>
    </div>
    <p class="student-game-rule">A fresh key and fair hidden bit start each independent game. Use <code>return 1</code> for real or <code>return 0</code> for random. The oracle accepts at most ${MAX_STUDENT_QUERIES} queries in a game; a new game resets the key, bit, query count, and your program's state. This is a separate game from Exhibit 01's choice between two plaintexts.</p>

    <div class="control-deck student-controls">
      <div class="field">
        <label for="student-exercise">Construction to investigate</label>
        <select id="student-exercise">${REAL_RANDOM_EXERCISES.map((exercise) => `<option value="${exercise.id}">${escapeHtml(exercise.label)}</option>`).join('')}</select>
      </div>
      <div class="field">
        <label for="student-trials">Independent trials</label>
        <input id="student-trials" type="number" value="200" min="10" max="${MAX_STUDENT_TRIALS}" step="1" inputmode="numeric" />
        <span class="field-hint">10–${MAX_STUDENT_TRIALS.toLocaleString('en-US')} for a batch. Step one runs a single game.</span>
      </div>
      <div class="field">
        <label for="student-prediction">My predicted success rate (%)</label>
        <input id="student-prediction" type="number" min="0" max="100" step="any" inputmode="decimal" />
        <span class="field-hint">Optional: predict before running your attack.</span>
      </div>
    </div>
    <section id="student-contract" class="student-contract" data-claim="student-contract" aria-labelledby="student-construction-title">
      <h3 id="student-construction-title"></h3>
      <p id="student-description"></p>
      <p id="student-input-hint"></p>
    </section>

    <section class="student-editor" aria-labelledby="student-code-label">
      <div class="student-editor-heading">
        <div class="field">
          <label id="student-code-label" for="student-code">Your JavaScript adversary</label>
          <span id="student-code-help" class="field-hint"><code>async function attack(oracle)</code> returns a bit. Call <code>await oracle.encrypt(message)</code> with an array or <code>Uint8Array</code>; the response is a <code>Uint8Array</code>. The starter only guesses.</span>
        </div>
        <button id="student-reset" class="action-btn" type="button">Restore starter</button>
      </div>
      <textarea id="student-code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" maxlength="16000" aria-describedby="student-code-help student-runtime-help"></textarea>
      <p id="student-runtime-help" class="field-hint">Code runs in a separate, fresh worker for each game. Your program receives oracle responses, never the key or hidden bit. A time limit stops an unfinished game. Code errors and interrupted games are reported separately.</p>
      <div class="button-row student-run-buttons">
        <button id="student-step" class="action-btn" type="button"><i data-lucide="step-forward"></i>Step one</button>
        <button id="student-run" class="action-btn primary" type="button"><i data-lucide="play"></i>Run experiment</button>
        <button id="student-stop" class="action-btn" type="button" disabled><i data-lucide="square"></i>Stop</button>
      </div>
    </section>

    <div id="student-state" class="verdict" data-verdict="student-state" data-tone="neutral" data-state="ready" role="status" aria-live="polite">
      <div><strong>READY TO WRITE</strong><p>Start with a prediction, then replace the blind guess with your own test.</p></div>
    </div>

    <div class="metrics-grid student-results">
      <section class="advantage-panel" aria-labelledby="student-results-title">
        <div class="metric-label"><span id="student-results-title">YOUR EXPERIMENT</span></div>
        <div id="student-estimate" data-claim="student-estimate">
          <div class="student-stat-pair"><div><span>Success rate</span><strong id="student-success">—</strong></div><div><span>Signed advantage</span><strong id="student-advantage">—</strong></div></div>
          <p id="student-interval" class="student-interval">Wilson 95% interval for advantage: —</p>
          <p id="student-comparison" class="student-comparison">An estimate appears after a complete batch.</p>
        </div>
        <p class="student-stat-explanation">Success rate is wins / completed games. This lab reports <code>2 × success rate − 1</code>, retaining negative sample estimates. An advantage near zero describes this program's performance; it does not prove the construction secure.</p>
      </section>
      <section class="ledger-panel" aria-labelledby="student-ledger-title">
        <div class="metric-label"><span id="student-ledger-title">TRIAL ACCOUNTING</span></div>
        <div id="student-ledger" class="ledger student-ledger" data-claim="student-ledger">
          <div><span>Completed</span><strong id="student-completed">0</strong></div>
          <div><span>Wins</span><strong id="student-wins">0</strong></div>
          <div><span>Losses</span><strong id="student-losses">0</strong></div>
          <div><span>Errors</span><strong id="student-errors">0</strong></div>
          <div><span>Interrupted</span><strong id="student-interrupted">0</strong></div>
          <div><span>Attempted</span><strong id="student-attempted">0</strong></div>
        </div>
        <p class="field-hint">When the run ends, attempted = completed + errors + interrupted. During a run, one attempted game may still be in progress. A failed or interrupted game is never silently counted as a loss or removed from the ledger.</p>
      </section>
    </div>

    <section class="student-trace-section" aria-labelledby="student-trace-title">
      <h3 id="student-trace-title">Last completed game</h3>
      <p class="field-hint">The world is revealed only after your program has committed its guess. A new game starts from scratch.</p>
      <div id="student-trial" class="verdict" data-verdict="student-trial" data-tone="neutral"><div><strong>NO COMPLETED GAME</strong><p>Step one to inspect a query and response.</p></div></div>
      <div id="student-trace" class="student-transcript" data-claim="student-trace"><p>No oracle transcript yet.</p></div>
    </section>

    <details id="student-worked" class="guard-rails student-worked">
      <summary>Public worked attack and its prediction</summary>
      <p>Try writing your own test first. These are public teaching notes, including a solution. The prediction below belongs to this named worked attack, not to every program you might write.</p>
      <section id="student-reference" class="formula-note" data-claim="student-reference" aria-label="Worked attack theoretical prediction"><div><strong>ONE-QUERY WORKED ATTACK</strong><p id="student-reference-values"></p><p id="student-reference-explanation"></p></div></section>
      <pre class="student-reference-code" role="region" tabindex="0" aria-label="Worked JavaScript attack"><code id="student-worked-code"></code></pre>
      <button id="student-load-worked" class="action-btn" type="button">Load this worked attack</button>
      <p class="field-hint">Loading replaces the editor contents and retires any earlier result. It does not run the code.</p>
    </details>

    <details class="guard-rails student-classroom">
      <summary>Classroom exercise: predict, implement, explain</summary>
      <ol>
        <li>State the observable property your attack tests, and calculate its probability in each world.</li>
        <li>Use the fair challenge bit to derive the success rate and the lab's normalized advantage.</li>
        <li>Implement the adversary. Step through one game, then run a batch and compare it with your prediction.</li>
        <li>Explain any disagreement. Distinguish a coding error, sample variation, and an incorrect mathematical assumption.</li>
        <li>Compare the AES example with the small toy permutation. Explain why their rare random-world collisions are very different to observe.</li>
      </ol>
      <p>Hand in your code, construction, trial counts, prediction, measured result, and a short explanation. <a href="https://github.com/systemslibrarian/crypto-lab-hidden-bit/blob/main/docs/student-adversaries.md">Open the complete worksheet and instructor notes</a>.</p>
    </details>
  `;
}

function transcriptMarkup(trace: RealRandomTrace): string {
  if (trace.queries.length === 0) return '<p>Your program made no oracle queries before guessing.</p>';
  return trace.queries.map((entry, index) => {
    const encode = (values: readonly number[]): string => trace.exercise === 'toy-ecb'
      ? `[${values.map((value) => value.toString(16)).join(', ')}] (four-bit blocks)`
      : values.map((value) => value.toString(16).padStart(2, '0')).join(' ');
    return `<article class="student-query"><h4>Query ${index + 1}</h4><dl><dt>Input</dt><dd><code>${escapeHtml(encode(entry.input))}</code></dd><dt>Response</dt><dd><code>${escapeHtml(encode(entry.output))}</code></dd></dl></article>`;
  }).join('');
}

export function initStudent(): void {
  const panel = query<HTMLElement>('#student-adversary');
  panel.innerHTML = markup();
  hydrateIcons(panel);

  const exerciseInput = query<HTMLSelectElement>('#student-exercise', panel);
  const trialsInput = query<HTMLInputElement>('#student-trials', panel);
  const predictionInput = query<HTMLInputElement>('#student-prediction', panel);
  const codeInput = query<HTMLTextAreaElement>('#student-code', panel);
  const runButton = query<HTMLButtonElement>('#student-run', panel);
  const stepButton = query<HTMLButtonElement>('#student-step', panel);
  const stopButton = query<HTMLButtonElement>('#student-stop', panel);
  const resetButton = query<HTMLButtonElement>('#student-reset', panel);
  const workedButton = query<HTMLButtonElement>('#student-load-worked', panel);
  const stateElement = query<HTMLElement>('#student-state', panel);
  const trialElement = query<HTMLElement>('#student-trial', panel);
  let result = emptyResult();
  let state: RunState = 'ready';
  let controller: AbortController | undefined;
  let runtime: Awaited<ReturnType<typeof createStudentRuntime>> | undefined;
  codeInput.value = STUDENT_STARTER;

  const selectedExercise = (): RealRandomExercise => exerciseInput.value as RealRandomExercise;

  const setState = (next: RunState, title: string, detail: string): void => {
    state = next;
    stateElement.dataset.state = next;
    stateElement.dataset.tone = next === 'error' ? 'alarm' : next === 'stopped' || next === 'retired' ? 'warning' : 'neutral';
    stateElement.querySelector('strong')!.textContent = title;
    stateElement.querySelector('p')!.textContent = detail;
  };

  const setBusy = (busy: boolean): void => {
    for (const control of [exerciseInput, trialsInput, predictionInput, codeInput, runButton, stepButton, resetButton, workedButton]) control.disabled = busy;
    stopButton.disabled = !busy;
    panel.setAttribute('aria-busy', String(busy));
  };

  const updateExercise = (): void => {
    const exercise = REAL_RANDOM_EXERCISES.find((entry) => entry.id === selectedExercise())!;
    query<HTMLElement>('#student-construction-title', panel).textContent = exercise.label;
    query<HTMLElement>('#student-description', panel).textContent = exercise.description;
    query<HTMLElement>('#student-input-hint', panel).textContent = exercise.inputHint;
    query<HTMLElement>('#student-reference-values', panel).textContent = `Theoretical success: ${exercise.referenceSuccess}. Normalized advantage: ${exercise.referenceAdvantage}.`;
    query<HTMLElement>('#student-reference-explanation', panel).textContent = EXPLANATIONS[exercise.id];
    query<HTMLElement>('#student-worked-code', panel).textContent = workedAttack(exercise.id);
  };

  const render = (): void => {
    const counts: Record<string, number> = {
      completed: result.completed,
      wins: result.wins,
      losses: result.completed - result.wins,
      errors: result.errors,
      interrupted: result.interrupted,
      attempted: result.attempted,
    };
    for (const [id, value] of Object.entries(counts)) query<HTMLElement>(`#student-${id}`, panel).textContent = String(value);
    const success = query<HTMLElement>('#student-success', panel);
    const advantage = query<HTMLElement>('#student-advantage', panel);
    const interval = query<HTMLElement>('#student-interval', panel);
    const comparison = query<HTMLElement>('#student-comparison', panel);
    const hasEstimate = state === 'complete' && result.completed >= 10 && result.errors === 0 && result.interrupted === 0;
    if (hasEstimate) {
      const estimate = estimateAdvantage(result.wins, result.completed);
      const rate = result.wins / result.completed;
      success.textContent = `${formatNumber(100 * rate, 2)}%`;
      success.dataset.value = String(rate);
      advantage.textContent = formatNumber(estimate.estimate, 4);
      advantage.dataset.value = String(estimate.estimate);
      interval.textContent = `Wilson 95% interval for advantage: ${formatNumber(estimate.low, 4)} to ${formatNumber(estimate.high, 4)}`;
      interval.dataset.low = String(estimate.low);
      interval.dataset.high = String(estimate.high);
      const prediction = predictionInput.value.trim();
      comparison.textContent = prediction === ''
        ? 'Compare this estimate and interval with your own calculation. A sample is not a proof.'
        : `Your predicted success: ${formatNumber(Number(prediction), 2)}%. Measured minus predicted: ${formatNumber(100 * rate - Number(prediction), 2)} percentage points. A sample is not a proof.`;
    } else {
      success.textContent = '—';
      advantage.textContent = '—';
      delete success.dataset.value;
      delete advantage.dataset.value;
      delete interval.dataset.low;
      delete interval.dataset.high;
      interval.textContent = 'Wilson 95% interval for advantage: —';
      comparison.textContent = state === 'step'
        ? 'One game shows the mechanism. Run at least ten independent games for a batch estimate.'
        : state === 'error' || state === 'stopped'
          ? 'No batch estimate: this run did not complete. Its attempted games remain in the ledger.'
          : state === 'running'
            ? 'Experiment in progress. Statistics appear after the complete batch.'
            : 'An estimate appears after a complete batch.';
    }
    if (result.trace) {
      const trace = result.trace;
      trialElement.dataset.tone = 'neutral';
      trialElement.querySelector('strong')!.textContent = trace.won ? 'GUESS MATCHED THE WORLD' : 'GUESS DID NOT MATCH';
      trialElement.querySelector('p')!.textContent = `The program returned ${trace.guess}; the hidden bit was ${trace.bit} (${trace.bit === 1 ? 'real construction' : 'uniform random strings'}).`;
      query<HTMLElement>('#student-trace', panel).innerHTML = transcriptMarkup(trace);
    } else {
      trialElement.dataset.tone = 'neutral';
      trialElement.querySelector('strong')!.textContent = 'NO COMPLETED GAME';
      trialElement.querySelector('p')!.textContent = 'Step one to inspect a query and response.';
      query<HTMLElement>('#student-trace', panel).textContent = 'No oracle transcript yet.';
    }
  };

  const retire = (): void => {
    if (controller) return;
    const hadRun = state !== 'ready';
    result = emptyResult();
    if (hadRun) setState('retired', 'RESULT RETIRED', 'The construction, code, or experiment settings changed. Run again to measure this version.');
    render();
  };

  const execute = async (single: boolean): Promise<void> => {
    if (controller) return;
    const trials = single ? 1 : Number(trialsInput.value);
    const predicted = predictionInput.value.trim();
    const refuse = (message: string): void => {
      result = emptyResult();
      setState('error', 'INPUT REFUSED', message);
      render();
    };
    if (!single && (!Number.isInteger(trials) || trials < 10 || trials > MAX_STUDENT_TRIALS)) {
      refuse(`Choose an integer from 10 through ${MAX_STUDENT_TRIALS.toLocaleString('en-US')} trials, or use Step one.`);
      return;
    }
    if (predicted !== '' && (!Number.isFinite(Number(predicted)) || Number(predicted) < 0 || Number(predicted) > 100)) {
      refuse('The optional predicted success rate must be between 0 and 100 percent.');
      return;
    }
    if (!codeInput.value.trim()) {
      refuse('Write an async function attack(oracle) that returns 0 or 1, or restore the starter.');
      return;
    }
    result = emptyResult();
    controller = new AbortController();
    const signal = controller.signal;
    const exercise = selectedExercise();
    setBusy(true);
    setState('running', 'EXPERIMENT RUNNING', 'Preparing an isolated code runtime. The key and hidden bit stay outside your program.');
    render();
    let inTrial = false;
    try {
      runtime = await createStudentRuntime(codeInput.value);
      for (let index = 0; index < trials; index += 1) {
        if (signal.aborted) break;
        inTrial = true;
        result.attempted += 1;
        render();
        const game = createRealRandomGame(exercise);
        const guess = await runtime.runTrial((message) => game.encrypt(message), { signal });
        const trace = game.finish(guess);
        result.trace = trace;
        result.completed += 1;
        result.wins += Number(trace.won);
        inTrial = false;
        setState('running', 'EXPERIMENT RUNNING', `${result.completed} of ${trials} independent games completed. Each game uses a fresh key, bit, and program state.`);
        render();
        await nextFrame();
      }
      if (signal.aborted) {
        setState('stopped', 'EXPERIMENT STOPPED', 'You stopped this run. The ledger retains the completed and interrupted games.');
      } else if (single) {
        setState('step', 'ONE GAME COMPLETED', 'Read the committed guess and oracle transcript below, then run a batch to estimate the attack’s performance.');
      } else {
        setState('complete', 'BATCH COMPLETE', `${result.completed} independent games completed with this construction and this version of your code.`);
      }
    } catch (cause) {
      if (signal.aborted) {
        if (inTrial) result.interrupted += 1;
        setState('stopped', 'EXPERIMENT STOPPED', 'You stopped this run. The unfinished game is recorded as interrupted.');
      } else {
        if (inTrial) result.errors += 1;
        const message = cause instanceof Error ? cause.message : 'An unknown runtime error occurred.';
        setState('error', 'RUN DID NOT COMPLETE', `${message} ${inTrial ? 'The failed game is recorded as an error.' : 'No game was sampled.'} Correct the code or settings and run a fresh experiment.`);
      }
    } finally {
      runtime?.dispose();
      runtime = undefined;
      controller = undefined;
      setBusy(false);
      render();
    }
  };

  exerciseInput.addEventListener('change', () => {
    updateExercise();
    retire();
  });
  for (const control of [trialsInput, predictionInput, codeInput]) control.addEventListener('input', retire);
  resetButton.addEventListener('click', () => { codeInput.value = STUDENT_STARTER; retire(); });
  workedButton.addEventListener('click', () => {
    codeInput.value = workedAttack(selectedExercise());
    retire();
    codeInput.focus();
  });
  runButton.addEventListener('click', () => { void execute(false); });
  stepButton.addEventListener('click', () => { void execute(true); });
  stopButton.addEventListener('click', () => { controller?.abort(); });
  window.addEventListener('pagehide', () => { controller?.abort(); runtime?.dispose(); });
  updateExercise();
  render();
}

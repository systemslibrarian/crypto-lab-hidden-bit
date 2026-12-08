import { estimateAdvantage } from '../game/advantage';
import { lintStudentSource, STUDENT_HELPER_NAMES } from '../student/helpers';
import { createStudentRuntime } from '../student/runtime';
import { escapeHtml, formatNumber, nextFrame, query } from '../ui/dom';
import type { StudentExercise, StudentExerciseCard, StudentGame, StudentMetricKind, StudentOutcome, StudentWorkspace, StudentWorkspaceOptions } from './types';

/** The hub page that teaches enough JavaScript to write an adversary. */
export const STUDENT_PRIMER_URL = 'https://crypto-lab.systemslibrarian.dev/learn/write-an-adversary/';

const METRIC_EXPLANATION: Readonly<Record<StudentMetricKind, string>> = {
  distinguishing: "Success rate is wins / completed games. This lab reports 2 × success rate − 1, retaining negative sample estimates. An advantage near zero describes this program's performance; it does not prove the construction secure.",
  forgery: 'Forgery success is wins / completed games: the fraction of independent games in which a fresh submitted message and tag pass the verifier. The Wilson interval describes sampling uncertainty for this program. A sample does not prove that the construction is unforgeable.',
  'ciphertext-forgery': 'Forgery success is wins / completed games: the fraction of independent games in which a submitted ciphertext that the encryption oracle never returned is accepted by decryption. The Wilson interval describes sampling uncertainty for this program. A sample does not prove that the scheme resists forgery.',
  collision: 'Collision success is wins / completed games: the fraction of independent games in which two different submitted inputs have the same hash value. The Wilson interval describes sampling uncertainty for this program. A sample does not prove that the hash is collision resistant.',
};

function exerciseOptions<T>(options: StudentWorkspaceOptions<T>): string {
  const option = (exercise: StudentExercise<T>): string => `<option value="${escapeHtml(exercise.id)}">${escapeHtml(exercise.label)}</option>`;
  if (!options.exercises.some((exercise) => exercise.group)) return options.exercises.map(option).join('');
  const groups = new Map<string, StudentExercise<T>[]>();
  for (const exercise of options.exercises) {
    const label = exercise.group ?? options.defaultGroup ?? 'Exercises';
    groups.set(label, [...(groups.get(label) ?? []), exercise]);
  }
  return [...groups].map(([label, members]) => `<optgroup label="${escapeHtml(label)}">${members.map(option).join('')}</optgroup>`).join('');
}

function cardMarkup(card: StudentExerciseCard): string {
  const row = (term: string, value: string): string => `<div><dt>${escapeHtml(term)}</dt><dd>${escapeHtml(value)}</dd></div>`;
  return `${card.diagram ? `<figure class="student-card-diagram">${card.diagram}${card.diagramCaption ? `<figcaption>${escapeHtml(card.diagramCaption)}</figcaption>` : ''}</figure>` : ''}
    <dl class="student-card-facts">
      ${row('Construction', card.construction)}
      ${row('Game', card.game)}
      ${row('Query budget', card.budget)}
      ${row('Predict before you run', card.predict)}
    </dl>
    ${(card.notes ?? []).map((note) => `<p class="field-hint">${escapeHtml(note)}</p>`).join('')}
    ${card.links?.length ? `<p class="student-card-links">${card.links.map((link) => `<a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>`).join(' · ')}</p>` : ''}
    ${card.credit ? `<p class="student-card-credit">${escapeHtml(card.credit)}</p>` : ''}`;
}

type RunState = 'ready' | 'running' | 'complete' | 'step' | 'stopped' | 'error' | 'retired';

interface StudentResult {
  attempted: number;
  completed: number;
  wins: number;
  errors: number;
  interrupted: number;
  worlds: [[number, number], [number, number]];
  trace?: StudentOutcome;
}

interface BatchHistory {
  attempted: number;
  completed: number;
  failed: number;
  stopped: number;
}

const emptyHistory = (): BatchHistory => ({ attempted: 0, completed: 0, failed: 0, stopped: 0 });

const emptyResult = (): StudentResult => ({
  attempted: 0, completed: 0, wins: 0, errors: 0, interrupted: 0,
  worlds: [[0, 0], [0, 0]],
});

function markup<T>(options: StudentWorkspaceOptions<T>, maxTrials: number, defaultTrials: number): string {

  return `
    <div class="experiment-header">
      <div>
        <p class="section-index">${escapeHtml(options.kicker ?? "STUDENT ATTACK CHALLENGE")}</p>
        <h2>${escapeHtml(options.heading ?? "Write your own adversary")}</h2>
        <p>${escapeHtml(options.intro ?? "Choose the queries, write the test, and commit an answer. The lab supplies the private game and runs your program again from a fresh start for every trial.")}</p>
      </div>
      ${options.badge ? `<span class="experiment-number">${escapeHtml(options.badge)}</span>` : ""}
    </div>

    ${options.worlds?.length ? `<div class="student-worlds" role="group" aria-label="${escapeHtml(options.worldsLabel ?? 'The worlds in this game')}">
      ${options.worlds.map((world) => `<section><p class="section-index">${escapeHtml(world.label)}</p><h3>${escapeHtml(world.title)}</h3><p>${escapeHtml(world.description)}</p></section>`).join('')}
    </div>` : ''}
    <p class="student-game-rule">${escapeHtml(options.rules)}</p>
    <p class="student-practice-note">Practice workspace: worked attacks and post-game outcomes are public teaching aids. This page does not provide private assessment or verify that a submission was written independently.</p>

    <div class="control-deck student-controls">
      <div class="field">
        <label for="student-exercise">Construction to investigate</label>
        <select id="student-exercise">${exerciseOptions(options)}</select>
      </div>
      <div class="field">
        <label for="student-trials">Independent trials</label>
        <input id="student-trials" type="number" value="${defaultTrials}" min="10" max="${maxTrials}" step="1" inputmode="numeric" />
        <span class="field-hint">10–${maxTrials.toLocaleString('en-US')} for a batch. Step one runs a single game.</span>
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
      <div id="student-card" class="student-card" hidden></div>
    </section>

    <section class="student-editor" aria-labelledby="student-code-label">
      <div class="student-editor-heading">
        <div class="field">
          <label id="student-code-label" for="student-code">Your JavaScript adversary</label>
          <span id="student-code-help" class="field-hint"></span>
        </div>
        <button id="student-reset" class="action-btn" type="button">Restore starter</button>
      </div>
      <textarea id="student-code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" maxlength="16000" aria-describedby="student-code-help student-runtime-help"></textarea>
      <p id="student-helpers-help" class="field-hint">Helpers already in scope: ${STUDENT_HELPER_NAMES.map((name) => `<code>${name}</code>`).join(', ')}. Compare byte arrays with <code>equal(a, b)</code>, never with <code>===</code>.</p>
      ${options.primer === false ? '' : `<p id="student-primer" class="field-hint student-primer">New to JavaScript? <a href="${escapeHtml((options.primer ?? { href: STUDENT_PRIMER_URL }).href)}">${escapeHtml(options.primer ? options.primer.label : 'Read the primer: write an adversary in JavaScript')}</a>. It covers values, loops, byte arrays, these helpers and the oracle.</p>`}
      <div id="student-lint" class="student-lint" role="status" aria-live="polite"></div>
      <p id="student-runtime-help" class="field-hint">${escapeHtml(options.runtimeHint ?? "Code runs in a separate, fresh worker for each game. Your program receives the named oracle responses, while the challenger keeps its private state. A time limit stops an unfinished game. Code errors and interrupted games are reported separately.")}</p>
      <div class="button-row student-run-buttons">
        <button id="student-step" class="action-btn" type="button"><i data-lucide="step-forward"></i>Step one</button>
        <button id="student-run" class="action-btn primary" type="button"><i data-lucide="play"></i>Run experiment</button>
        <button id="student-stop" class="action-btn" type="button" disabled><i data-lucide="square"></i>Stop</button>
        <button id="student-export" class="action-btn" type="button" disabled>Export experiment JSON</button>
      </div>
    </section>

    <div id="student-state" class="verdict" data-verdict="student-state" data-tone="neutral" data-state="ready" role="status" aria-live="polite">
      <div><strong>READY TO WRITE</strong><p>Start with a prediction, then replace the starter with your own test.</p></div>
    </div>

    <section id="student-batches" class="student-batches" data-claim="student-batches" aria-labelledby="student-batches-title">
      <h3 id="student-batches-title">Batches with this exact code and construction</h3>
      <div class="ledger student-batch-ledger">
        <div><span>Attempted batches</span><strong id="student-batches-attempted">0</strong></div>
        <div><span>Completed batches</span><strong id="student-batches-completed">0</strong></div>
        <div><span>Failed batches</span><strong id="student-batches-failed">0</strong></div>
        <div><span>Stopped batches</span><strong id="student-batches-stopped">0</strong></div>
      </div>
      <p id="student-batch-warning" class="field-hint">This session records every batch started with the same exact code and construction, including failed or stopped batches. Step one is not a batch. Changing settings does not erase earlier attempts.</p>
    </section>

    <div class="metrics-grid student-results">
      <section class="advantage-panel" aria-labelledby="student-results-title">
        <div class="metric-label"><span id="student-results-title">YOUR EXPERIMENT</span></div>
        <div id="student-estimate" data-claim="student-estimate">
          <div id="student-stat-pair" class="student-stat-pair"></div>
          <p id="student-interval" class="student-interval"></p>
          <p id="student-comparison" class="student-comparison">An estimate appears after a complete batch.</p>
        </div>
        <p id="student-stat-explanation" class="student-stat-explanation"></p>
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

    <section id="student-world-counts" class="student-world-counts" data-claim="student-world-counts" aria-labelledby="student-world-counts-title">
      <h3 id="student-world-counts-title">Guesses in each world</h3>
      <div class="student-table-scroll" role="region" aria-label="Completed guesses by actual world" tabindex="0">
        <table>
          <caption>Completed games in this run, grouped by the hidden bit and the committed guess</caption>
          <thead><tr><th scope="col">Actual world</th><th scope="col">Guess 0</th><th scope="col">Guess 1</th><th scope="col">Denominator</th></tr></thead>
          <tbody>
            <tr><th scope="row">Bit 1 · Real</th><td id="student-bit1-guess0">0</td><td id="student-bit1-guess1">0</td><td id="student-bit1-total">0</td></tr>
            <tr><th scope="row">Bit 0 · Random strings</th><td id="student-bit0-guess0">0</td><td id="student-bit0-guess1">0</td><td id="student-bit0-total">0</td></tr>
          </tbody>
        </table>
      </div>
      <p>P(guess 1 | bit 1): <strong id="student-guess1-given-bit1">—</strong></p>
      <p>P(guess 1 | bit 0): <strong id="student-guess1-given-bit0">—</strong></p>
      <p>Signed conditional gap, P(guess 1 | bit 1) − P(guess 1 | bit 0): <strong id="student-conditional-gap">—</strong></p>
      <p id="student-worlds-note" class="field-hint">Counts describe completed games. Conditional estimates require a complete batch and at least one sampled game from each world.</p>
    </section>

    <section class="student-trace-section" aria-labelledby="student-trace-title">
      <h3 id="student-trace-title">Last completed game</h3>
      <p class="field-hint">${escapeHtml(options.traceHint ?? "The result is revealed only after your program has committed its answer. A new game starts from scratch.")}</p>
      <div id="student-trial" class="verdict" data-verdict="student-trial" data-tone="neutral"><div><strong>NO COMPLETED GAME</strong><p>Step one to inspect a query and response.</p></div></div>
      <div id="student-trace" class="student-transcript" data-claim="student-trace"><p>No oracle transcript yet.</p></div>
    </section>

    <details id="student-worked" class="guard-rails student-worked">
      <summary>Public worked attack and its prediction</summary>
      <p>Try writing your own test first. These are public teaching notes, including a solution. The prediction below belongs to this named worked attack, not to every program you might write.</p>
      <section id="student-reference" class="formula-note" data-claim="student-reference" aria-label="Worked attack theoretical prediction"><div><strong id="student-reference-title"></strong><p id="student-reference-values"></p><p id="student-reference-explanation"></p><div id="student-extension" hidden><h4 id="student-extension-title"></h4><p id="student-extension-values"></p><p id="student-extension-explanation"></p><pre class="student-reference-code" role="region" tabindex="0" aria-label="Extended JavaScript attack"><code id="student-extension-code"></code></pre><button id="student-load-extension" class="action-btn" type="button">Load the extended attack</button></div></div></section>
      <pre class="student-reference-code" role="region" tabindex="0" aria-label="Worked JavaScript attack"><code id="student-worked-code"></code></pre>
      <button id="student-load-worked" class="action-btn" type="button">Load this worked attack</button>
      <p class="field-hint">Loading replaces the editor contents and retires any earlier result. It does not run the code.</p>
    </details>

    ${options.classroom ? `<details class="guard-rails student-classroom">
      <summary>${escapeHtml(options.classroom.title ?? 'Classroom exercise: predict, implement, explain')}</summary>
      <ol>${options.classroom.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
      ${options.classroom.handIn ? `<p>${escapeHtml(options.classroom.handIn)}</p>` : ''}
      ${options.classroom.link ? `<p><a href="${escapeHtml(options.classroom.link.href)}">${escapeHtml(options.classroom.link.label)}</a></p>` : ''}
    </details>` : ''}
  `;
}

function transcriptMarkup(trace: StudentOutcome): string {
  if (trace.queries.length === 0) return '<p>Your program made no oracle queries before submitting its answer.</p>';
  return trace.queries.map((entry, index) => `<article class="student-query"><h4>Query ${index + 1}${entry.method ? ` · ${escapeHtml(entry.method)}` : ''}</h4><dl><dt>Input</dt><dd><code>${escapeHtml(entry.input)}</code></dd><dt>Response</dt><dd><code>${escapeHtml(entry.output)}</code></dd></dl></article>`).join('');
}

/** Mount one student workspace per page; stable student-* IDs support classroom tests. */
export function mountStudentWorkspace<T>(panel: HTMLElement, options: StudentWorkspaceOptions<T>): StudentWorkspace {
  if (options.exercises.length === 0) throw new Error('A student workspace needs at least one exercise.');
  if (new Set(options.exercises.map((exercise) => exercise.id)).size !== options.exercises.length) throw new Error('Exercise IDs must be unique.');
  const maxTrials = options.maxTrials ?? 1_000;
  const defaultTrials = options.defaultTrials ?? Math.min(200, maxTrials);
  if (!Number.isInteger(maxTrials) || maxTrials < 10 || maxTrials > 1_000) throw new Error('A workspace supports at most 1,000 trials.');
  if (!Number.isInteger(defaultTrials) || defaultTrials < 10 || defaultTrials > maxTrials) throw new Error('The default trial count must fit the batch limits.');
  panel.classList.add('student-workspace');
  panel.innerHTML = markup(options, maxTrials, defaultTrials);
  options.onMount?.(panel);
  const lifetime = new AbortController();
  let disposed = false;
  let finishedAt: string | undefined;
  let requestedTrials = defaultTrials;
  const batches = new Map<string, BatchHistory>();

  const exerciseInput = query<HTMLSelectElement>('#student-exercise', panel);
  const trialsInput = query<HTMLInputElement>('#student-trials', panel);
  const predictionInput = query<HTMLInputElement>('#student-prediction', panel);
  const codeInput = query<HTMLTextAreaElement>('#student-code', panel);
  const runButton = query<HTMLButtonElement>('#student-run', panel);
  const stepButton = query<HTMLButtonElement>('#student-step', panel);
  const stopButton = query<HTMLButtonElement>('#student-stop', panel);
  const resetButton = query<HTMLButtonElement>('#student-reset', panel);
  const workedButton = query<HTMLButtonElement>('#student-load-worked', panel);
  const extensionButton = query<HTMLButtonElement>('#student-load-extension', panel);
  const exportButton = query<HTMLButtonElement>('#student-export', panel);
  const stateElement = query<HTMLElement>('#student-state', panel);
  const trialElement = query<HTMLElement>('#student-trial', panel);
  let result = emptyResult();
  let state: RunState = 'ready';
  let controller: AbortController | undefined;
  let runtime: Awaited<ReturnType<typeof createStudentRuntime>> | undefined;
  codeInput.value = options.exercises[0]!.starter;

  const selectedExercise = (): StudentExercise<T> => options.exercises.find((exercise) => exercise.id === exerciseInput.value)!;
  const versionKey = (): string => JSON.stringify([exerciseInput.value, codeInput.value]);

  const setState = (next: RunState, title: string, detail: string): void => {
    if (disposed) return;
    state = next;
    stateElement.dataset.state = next;
    stateElement.dataset.tone = next === 'error' ? 'alarm' : next === 'stopped' || next === 'retired' ? 'warning' : 'neutral';
    stateElement.querySelector('strong')!.textContent = title;
    stateElement.querySelector('p')!.textContent = detail;
  };

  const setBusy = (busy: boolean): void => {
    for (const control of [exerciseInput, trialsInput, predictionInput, codeInput, runButton, stepButton, resetButton, workedButton, extensionButton]) control.disabled = busy;
    stopButton.disabled = !busy;
    panel.setAttribute('aria-busy', String(busy));
  };

  const updateExercise = (): void => {
    const exercise = selectedExercise();
    const distinguishing = exercise.metric.kind === 'distinguishing';
    panel.dataset.metric = exercise.metric.kind;
    query<HTMLElement>('#student-construction-title', panel).textContent = exercise.label;
    query<HTMLElement>('#student-description', panel).textContent = exercise.description;
    query<HTMLElement>('#student-input-hint', panel).textContent = exercise.inputHint;
    query<HTMLElement>('#student-code-help', panel).textContent = exercise.apiHint;
    const card = query<HTMLElement>('#student-card', panel);
    card.hidden = !exercise.card;
    card.innerHTML = exercise.card ? cardMarkup(exercise.card) : '';
    const worked = exercise.worked;
    query<HTMLElement>('#student-worked', panel).hidden = !worked;
    query<HTMLElement>('#student-reference-title', panel).textContent = worked?.title ?? '';
    query<HTMLElement>('#student-reference-values', panel).textContent = worked?.prediction ?? '';
    query<HTMLElement>('#student-reference-explanation', panel).textContent = worked?.explanation ?? '';
    query<HTMLElement>('#student-worked-code', panel).textContent = worked?.source ?? '';
    query<HTMLElement>('#student-world-counts', panel).hidden = !distinguishing;
    const extension = worked?.extension;
    query<HTMLElement>('#student-extension', panel).hidden = !extension;
    query<HTMLElement>('#student-extension-title', panel).textContent = extension?.title ?? '';
    query<HTMLElement>('#student-extension-values', panel).textContent = extension?.prediction ?? '';
    query<HTMLElement>('#student-extension-explanation', panel).textContent = extension?.explanation ?? '';
    query<HTMLElement>('#student-extension-code', panel).textContent = extension?.source ?? '';
    query<HTMLElement>('#student-stat-pair', panel).innerHTML = `<div><span>Success rate</span><strong id="student-success">—</strong></div>${distinguishing ? '<div><span>Signed advantage</span><strong id="student-advantage">—</strong></div>' : ''}`;
    query<HTMLElement>('#student-stat-explanation', panel).textContent = METRIC_EXPLANATION[exercise.metric.kind];
  };

  const lint = (): void => {
    const warnings = lintStudentSource(codeInput.value);
    query<HTMLElement>('#student-lint', panel).innerHTML = warnings.map((warning) => `<p>${escapeHtml(warning)}</p>`).join('');
  };

  const render = (): void => {
    if (disposed) return;
    const distinguishing = selectedExercise().metric.kind === 'distinguishing';
    const intervalLabel = distinguishing ? 'Wilson 95% interval for advantage' : 'Wilson 95% interval for success';
    exportButton.disabled = !((state === 'complete' || state === 'step') && result.completed > 0);
    const history = batches.get(versionKey()) ?? emptyHistory();
    for (const [name, count] of Object.entries(history)) query<HTMLElement>(`#student-batches-${name}`, panel).textContent = String(count);
    const batchWarning = query<HTMLElement>('#student-batch-warning', panel);
    batchWarning.dataset.repeated = String(history.attempted > 1);
    batchWarning.textContent = history.attempted > 1
      ? `This exact code and construction have been run in ${history.attempted} batches this session. Selecting a favorable rerun changes the evidence: a 95% interval for one preselected batch does not account for choosing among repeated attempts. Report all attempted, failed, and stopped batches. Step one is excluded.`
      : 'This session records every batch started with the same exact code and construction, including failed or stopped batches. Step one is not a batch. Changing settings does not erase earlier attempts.';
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
    const advantage = panel.querySelector<HTMLElement>('#student-advantage');
    const interval = query<HTMLElement>('#student-interval', panel);
    const comparison = query<HTMLElement>('#student-comparison', panel);
    const hasEstimate = state === 'complete' && result.completed >= 10 && result.errors === 0 && result.interrupted === 0;
    if (distinguishing) {
      const totals = [result.worlds[0][0] + result.worlds[0][1], result.worlds[1][0] + result.worlds[1][1]] as const;
      for (const bit of [0, 1] as const) {
        for (const guess of [0, 1] as const) query<HTMLElement>(`#student-bit${bit}-guess${guess}`, panel).textContent = String(result.worlds[bit][guess]);
        query<HTMLElement>(`#student-bit${bit}-total`, panel).textContent = String(totals[bit]);
        const rate = query<HTMLElement>(`#student-guess1-given-bit${bit}`, panel);
        if (hasEstimate && totals[bit] > 0) {
          const value = result.worlds[bit][1] / totals[bit];
          rate.textContent = `${result.worlds[bit][1]} / ${totals[bit]} = ${formatNumber(value, 4)}`;
          rate.dataset.value = String(value);
        } else {
          rate.textContent = totals[bit] === 0 ? '— (denominator 0)' : '— (batch incomplete)';
          delete rate.dataset.value;
        }
      }
      const gap = query<HTMLElement>('#student-conditional-gap', panel);
      if (hasEstimate && totals[0] > 0 && totals[1] > 0) {
        const value = result.worlds[1][1] / totals[1] - result.worlds[0][1] / totals[0];
        gap.textContent = `${value > 0 ? '+' : ''}${formatNumber(value, 4)}`;
        gap.dataset.value = String(value);
      } else {
        gap.textContent = '—';
        delete gap.dataset.value;
      }
      query<HTMLElement>('#student-worlds-note', panel).textContent = hasEstimate
        ? 'Both conditional rates use their own displayed denominator. The signed conditional gap can differ from 2 × measured success − 1 because a finite batch need not contain equal numbers from each world. Neither quantity is made absolute.'
        : 'Counts describe completed games only. No conditional estimate is reported for an incomplete batch; a failed or stopped run cannot discard its missing games. A complete batch also needs a sampled game from each world to define the gap.';
    }
    if (hasEstimate) {
      const estimate = estimateAdvantage(result.wins, result.completed);
      const rate = result.wins / result.completed;
      success.textContent = `${formatNumber(100 * rate, 2)}%`;
      success.dataset.value = String(rate);
      if (advantage) {
        advantage.textContent = formatNumber(estimate.estimate, 4);
        advantage.dataset.value = String(estimate.estimate);
      }
      const low = distinguishing ? estimate.low : (estimate.low + 1) / 2;
      const high = distinguishing ? estimate.high : (estimate.high + 1) / 2;
      interval.textContent = distinguishing
        ? `${intervalLabel}: ${formatNumber(low, 4)} to ${formatNumber(high, 4)}`
        : `${intervalLabel}: ${formatNumber(100 * low, 2)}% to ${formatNumber(100 * high, 2)}%`;
      interval.dataset.low = String(low);
      interval.dataset.high = String(high);
      const prediction = predictionInput.value.trim();
      comparison.textContent = prediction === ''
        ? 'Compare this estimate and interval with your own calculation. A sample is not a proof.'
        : `Your predicted success: ${formatNumber(Number(prediction), 2)}%. Measured minus predicted: ${formatNumber(100 * rate - Number(prediction), 2)} percentage points. A sample is not a proof.`;
    } else {
      success.textContent = '—';
      if (advantage) advantage.textContent = '—';
      delete success.dataset.value;
      if (advantage) delete advantage.dataset.value;
      delete interval.dataset.low;
      delete interval.dataset.high;
      interval.textContent = `${intervalLabel}: —`;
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
      trialElement.querySelector('strong')!.textContent = trace.title;
      trialElement.querySelector('p')!.textContent = trace.detail;
      query<HTMLElement>('#student-trace', panel).innerHTML = transcriptMarkup(trace);
    } else {
      trialElement.dataset.tone = 'neutral';
      trialElement.querySelector('strong')!.textContent = 'NO COMPLETED GAME';
      trialElement.querySelector('p')!.textContent = 'Step one to inspect a query and response.';
      query<HTMLElement>('#student-trace', panel).textContent = 'No oracle transcript yet.';
    }
  };

  const retire = (): void => {
    if (controller || disposed) return;
    const hadRun = state !== 'ready';
    result = emptyResult();
    finishedAt = undefined;
    if (hadRun) setState('retired', 'RESULT RETIRED', 'The construction, code, or experiment settings changed. Run again to measure this version.');
    render();
  };

  const execute = async (single: boolean): Promise<void> => {
    if (controller || disposed) return;
    const trials = single ? 1 : Number(trialsInput.value);
    const predicted = predictionInput.value.trim();
    const refuse = (message: string): void => {
      result = emptyResult();
      setState('error', 'INPUT REFUSED', message);
      render();
    };
    if (!single && (!Number.isInteger(trials) || trials < 10 || trials > maxTrials)) {
      refuse(`Choose an integer from 10 through ${maxTrials.toLocaleString('en-US')} trials, or use Step one.`);
      return;
    }
    if (predicted !== '' && (!Number.isFinite(Number(predicted)) || Number(predicted) < 0 || Number(predicted) > 100)) {
      refuse('The optional predicted success rate must be between 0 and 100 percent.');
      return;
    }
    if (!codeInput.value.trim()) {
      refuse('Write an async function attack(oracle) using the documented return value, or restore the starter.');
      return;
    }
    result = emptyResult();
    controller = new AbortController();
    const signal = controller.signal;
    const exercise = selectedExercise();
    const batchKey = versionKey();
    const batch = single ? undefined : (batches.get(batchKey) ?? emptyHistory());
    if (batch) {
      batch.attempted += 1;
      batches.set(batchKey, batch);
    }
    requestedTrials = trials;
    finishedAt = undefined;
    setBusy(true);
    setState('running', 'EXPERIMENT RUNNING', 'Preparing an isolated code runtime. Private challenger state stays outside your program.');
    render();
    let inTrial = false;
    try {
      runtime = await createStudentRuntime(codeInput.value);
      for (let index = 0; index < trials; index += 1) {
        if (signal.aborted) break;
        inTrial = true;
        result.attempted += 1;
        render();
        let game: StudentGame<T> | undefined;
        let trace: StudentOutcome;
        try {
          game = await exercise.createGame();
          if (signal.aborted) throw new DOMException('Student trial cancelled.', 'AbortError');
          const answer = await runtime.runAttack({ oracles: game.oracles, parseResult: game.parseResult }, { signal });
          if (signal.aborted) throw new DOMException('Student trial cancelled.', 'AbortError');
          trace = await game.finish(answer);
          if (signal.aborted) throw new DOMException('Student trial cancelled.', 'AbortError');
          if (typeof trace.won !== 'boolean') throw new Error('The classroom challenger returned an invalid outcome.');
        } finally {
          game?.dispose?.();
        }
        result.trace = trace;
        result.completed += 1;
        result.wins += Number(trace.won);
        if (trace.distinguishing) result.worlds[trace.distinguishing.bit][trace.distinguishing.guess] += 1;
        inTrial = false;
        setState('running', 'EXPERIMENT RUNNING', `${result.completed} of ${trials} independent games completed. Each game uses a fresh challenger and program state.`);
        render();
        await nextFrame();
      }
      if (signal.aborted) {
        if (batch) batch.stopped += 1;
        setState('stopped', 'EXPERIMENT STOPPED', 'You stopped this run. The ledger retains the completed and interrupted games.');
      } else if (single) {
        finishedAt = new Date().toISOString();
        setState('step', 'ONE GAME COMPLETED', 'Read the committed answer and oracle transcript below, then run a batch to estimate the attack’s performance.');
      } else {
        if (batch) batch.completed += 1;
        finishedAt = new Date().toISOString();
        setState('complete', 'BATCH COMPLETE', `${result.completed} independent games completed with this construction and this version of your code.`);
      }
    } catch (cause) {
      if (signal.aborted) {
        if (batch) batch.stopped += 1;
        if (inTrial) result.interrupted += 1;
        setState('stopped', 'EXPERIMENT STOPPED', 'You stopped this run. The unfinished game is recorded as interrupted.');
      } else {
        if (batch) batch.failed += 1;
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

  const exportResult = (): void => {
    if (disposed || !finishedAt || (state !== 'complete' && state !== 'step') || !result.trace) return;
    const exercise = selectedExercise();
    const estimate = state === 'complete' ? estimateAdvantage(result.wins, result.completed) : undefined;
    const distinguishing = exercise.metric.kind === 'distinguishing';
    const record = {
      schema: 'crypto-lab-student-experiment/v1',
      completedAt: finishedAt,
      state,
      exercise: { id: exercise.id, label: exercise.label, metric: exercise.metric.kind },
      configuration: {
        requestedTrials,
        predictedSuccessRate: predictionInput.value.trim() === '' ? null : Number(predictionInput.value) / 100,
      },
      code: codeInput.value,
      counts: { attempted: result.attempted, completed: result.completed, wins: result.wins, losses: result.completed - result.wins, errors: result.errors, interrupted: result.interrupted },
      batchesWithSameCode: batches.get(versionKey()) ?? emptyHistory(),
      ...(distinguishing ? { perWorldCounts: result.worlds } : {}),
      statistics: estimate ? {
        successRate: result.wins / result.completed,
        ...(distinguishing ? { signedAdvantage: estimate.estimate } : {}),
        wilson95: { metric: distinguishing ? 'signedAdvantage' : 'successRate', low: distinguishing ? estimate.low : (estimate.low + 1) / 2, high: distinguishing ? estimate.high : (estimate.high + 1) / 2 },
      } : null,
      lastGame: result.trace,
      interpretation: 'A sample is not a proof. These results describe the submitted program and the stated game.',
    };
    const blob = new Blob([JSON.stringify(record, (_key, value: unknown) => value instanceof Uint8Array ? Array.from(value) : value, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (options.exportFilename ?? `${exercise.id}-experiment.json`).replace(/[^a-zA-Z0-9._-]/g, '-');
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const events = { signal: lifetime.signal };
  exerciseInput.addEventListener('change', () => {
    // An unedited starter follows the selected exercise; edited code is kept.
    if (options.exercises.some((exercise) => exercise.starter === codeInput.value)) codeInput.value = selectedExercise().starter;
    updateExercise();
    lint();
    retire();
  }, events);
  for (const control of [trialsInput, predictionInput, codeInput]) control.addEventListener('input', retire, events);
  codeInput.addEventListener('input', lint, events);
  resetButton.addEventListener('click', () => { codeInput.value = selectedExercise().starter; retire(); lint(); }, events);
  workedButton.addEventListener('click', () => {
    const worked = selectedExercise().worked;
    if (!worked) return;
    codeInput.value = worked.source;
    lint();
    retire();
    codeInput.focus();
  }, events);
  extensionButton.addEventListener('click', () => {
    const extension = selectedExercise().worked?.extension;
    if (!extension) return;
    codeInput.value = extension.source;
    lint();
    retire();
    codeInput.focus();
  }, events);
  runButton.addEventListener('click', () => { void execute(false); }, events);
  stepButton.addEventListener('click', () => { void execute(true); }, events);
  stopButton.addEventListener('click', () => { controller?.abort(); }, events);
  exportButton.addEventListener('click', exportResult, events);
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    lifetime.abort();
    controller?.abort();
    runtime?.dispose();
  };
  window.addEventListener('pagehide', dispose, events);
  updateExercise();
  lint();
  render();
  return { dispose };
}

import { estimateAdvantage } from '../game/advantage';
import { lintStudentSource, STUDENT_HELPER_NAMES } from '../student/helpers';
import type { PythonRuntime } from '../student/python/runtime';
import { CHALLENGE_RELEASE, PYODIDE_VERSION } from './release';
import { lintPythonSource, PYTHON_HELPER_NAMES } from '../student/python/lint';
import { createStudentRuntime, type StudentRuntime } from '../student/runtime';
import { decodeShare, encodeShare, isShareLink, type SharedProgram, type StudentLanguage } from './share';
import { escapeHtml, formatNumber, nextFrame, query } from '../ui/dom';
import { pythonApiHint, pythonStarterFor } from './python-text';
import { metricExplanation, metricKind } from './metrics';
import { explainFailure, PYTHON_UNAVAILABLE } from './failure';
import { explainGuessing } from './nudge';
import type { StudentExercise, StudentExerciseCard, StudentGame, StudentHints, StudentOutcome, StudentWorkspace, StudentWorkspaceOptions } from './types';

/** The hub page that teaches enough JavaScript to write an adversary. */
export const STUDENT_PRIMER_URL = 'https://crypto-lab.systemslibrarian.dev/learn/write-an-adversary/';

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

const LANGUAGE_LABEL: Readonly<Record<StudentLanguage, string>> = { python: 'Python', javascript: 'JavaScript' };

/** The three hints in the order they open. */
const HINT_STEPS: readonly { readonly key: keyof StudentHints; readonly title: string }[] = [
  { key: 'look', title: 'Where to look' },
  { key: 'idea', title: 'The key idea' },
  { key: 'outline', title: 'The method in words' },
];

/** One-screen Python reference, shown in Python mode next to the editor. */
const PYTHON_REFERENCE = `<details id="student-python-reference" class="guard-rails student-python-reference" data-language="python">
  <summary>Python quick reference for the oracle</summary>
  <ul>
    <li>Follow the starter's entry point and return annotation: <code>adversary</code> returns a bit, <code>forge</code> returns the stated forgery, <code>recover</code> returns bytes, <code>predict</code> returns the stated answer, and <code>build_input()</code> returns serialized bytes. Collision exercises use <code>attack</code>, which returns two named byte strings.</li>
    <li>Synchronous functions receive the actual answer: <code>c = oracle.encrypt(m)</code>. Two arguments: <code>oracle.lr(m0, m1)</code>. An <code>async def</code> program also works, but it must <code>await</code> every oracle call.</li>
    <li>Return shapes: a guess <code>return 1</code> or <code>return 0</code> with the selected game's bit meanings; a normal <code>forge</code> returns <code>return m, t</code>; a ciphertext forgery may use <code>return {'ciphertext': c}</code>; a collision uses <code>return {'x1': a, 'x2': b}</code>. Recovery and construction use the exact byte format on the card.</li>
    <li>Bytes: <code>bytes(16)</code> is sixteen zero bytes and <code>fill(16, 0xff)</code> repeats 0xff sixteen times; <code>hex('00ff')</code> (or <code>bytes.fromhex('00ff')</code>) and <code>c.hex()</code> convert hex, <code>c[16:32]</code> slices, <code>a + b</code> joins.</li>
    <li>Helpers: <code>xor(a, b)</code>, <code>blocks(c)</code> (split into blocks), <code>concat(a, b)</code>, <code>equal(a, b)</code>, <code>complement(a)</code>, <code>fill(n, v)</code>.</li>
    <li>Compare bytes with <code>==</code>, never <code>is</code>. Integers: <code>int.from_bytes(b, 'big')</code> and <code>x.to_bytes(16, 'big')</code>.</li>
    <li><code>print(...)</code> works: what the last game printed appears below the results.</li>
  </ul>
</details>`;

function markup<T>(options: StudentWorkspaceOptions<T>, maxTrials: number, defaultTrials: number, languages: readonly StudentLanguage[]): string {

  return `
    <div class="experiment-header">
      <div>
        <p class="section-index">${escapeHtml(options.kicker ?? "CHALLENGE")}</p>
        <div class="challenge-title-row" data-challenge-part="title"><h2>Challenge</h2><span class="challenge-kind">${escapeHtml(options.kind)}</span><span class="challenge-level">${escapeHtml(options.level)}</span></div>
        <p class="challenge-goal" data-challenge-part="goal">${escapeHtml(options.goal)}</p>
        <p data-challenge-part="intro">${escapeHtml(options.intro ?? "Choose the queries, write the test, and commit an answer. The lab supplies the private game and runs your program again from a fresh start for every trial.")}</p>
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
      ${languages.length > 1 ? `<fieldset id="student-language" class="student-language">
        <legend>Language for your adversary</legend>
        ${languages.map((language, index) => `<label><input type="radio" name="student-language" value="${language}"${index === 0 ? ' checked' : ''} /> ${LANGUAGE_LABEL[language]}</label>`).join('')}
      </fieldset>` : ''}
      <div class="student-editor-heading">
        <div class="field">
          <label id="student-code-label" for="student-code">Your ${LANGUAGE_LABEL[languages[0]!]} adversary</label>
          <span id="student-code-help" class="field-hint"></span>
        </div>
        <button id="student-reset" class="action-btn" type="button">Restore starter</button>
      </div>
      <textarea id="student-code" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" maxlength="16000" aria-describedby="student-code-help student-runtime-help"></textarea>
      <p id="student-helpers-help" class="field-hint" data-language="javascript">Helpers already in scope: ${STUDENT_HELPER_NAMES.map((name) => `<code>${name}</code>`).join(', ')}. Compare byte arrays with <code>equal(a, b)</code>, never with <code>===</code>.</p>
      <p id="student-python-helpers-help" class="field-hint" data-language="python">Helpers already in scope: ${PYTHON_HELPER_NAMES.map((name) => `<code>${name}</code>`).join(', ')}. Python's own <code>bytes(16)</code>, <code>bytes.fromhex(…)</code> and <code>.hex()</code> work too. Compare bytes with <code>==</code>.</p>
      ${languages.includes('python') ? `<div data-language="python">${PYTHON_REFERENCE}${options.pythonKit ? `<p id="student-python-kit" class="field-hint">Prefer your own editor? <a href="${escapeHtml(options.pythonKit.href)}">${escapeHtml(options.pythonKit.label)}</a>: the same games, run with <code>python run_game.py</code> on your computer.</p>` : ''}</div>` : ''}
      ${options.worksheets ? `<p id="student-worksheets" class="field-hint">Pencil-and-paper first? Printable worksheets: <a href="${escapeHtml(options.worksheets.student)}">student version</a> · <a href="${escapeHtml(options.worksheets.instructor)}">instructor version with solutions</a>.</p>` : ''}
      ${options.primer === false ? '' : `<p id="student-primer" class="field-hint student-primer" data-language="javascript">New to JavaScript? <a href="${escapeHtml((options.primer ?? { href: STUDENT_PRIMER_URL }).href)}">${escapeHtml(options.primer ? options.primer.label : 'Read the primer: write an adversary in JavaScript')}</a>. It covers values, loops, byte arrays, these helpers and the oracle.</p>`}
      <div id="student-lint" class="student-lint" role="status" aria-live="polite"></div>
      <p id="student-runtime-help" class="field-hint">${escapeHtml(options.runtimeHint ?? "Code runs in an isolated worker with a fresh program namespace for each game. Your program receives the named oracle responses, while the challenger keeps its private state. A time limit stops an unfinished game. Code errors and interrupted games are reported separately.")}</p>
      <div class="button-row student-run-buttons">
        <button id="student-step" class="action-btn" type="button"><i data-lucide="step-forward"></i>Step one</button>
        <button id="student-run" class="action-btn primary" type="button"><i data-lucide="play"></i>Run experiment</button>
        <button id="student-stop" class="action-btn" type="button" disabled><i data-lucide="square"></i>Stop</button>
        <button id="student-export" class="action-btn" type="button" disabled>Export experiment JSON</button>
        ${options.share === false ? '' : '<button id="student-share" class="action-btn" type="button">Share my solution</button>'}
      </div>
      ${options.share === false ? '' : `<div id="student-share-panel" class="student-share" hidden>
        <p id="student-share-status" role="status" aria-live="polite"></p>
        <label for="student-share-link" class="field-hint">Link to this program (the code is in the part after #, which is never sent to a server)</label>
        <input id="student-share-link" type="text" readonly />
        <button id="student-share-load" class="action-btn" type="button" hidden>Replace my program with the shared one</button>
      </div>`}
      <p id="student-python-fallback" class="student-python-fallback" role="alert" hidden>Python could not start in this browser. ${options.pythonKit ? `Use the <a href="${escapeHtml(options.pythonKit.href)}">take-home Python kit</a> on your own computer, or retry Run after checking your connection and browser.` : 'Reload the page and try again, or use the Python kit.'}</p>
    </section>

    <div id="student-state" class="verdict" data-verdict="student-state" data-tone="neutral" data-state="ready" role="status" aria-live="polite">
      <span id="student-state-icon" class="student-result-icon" aria-hidden="true">○</span>
      <div><strong>READY TO WRITE</strong><p>Start with a prediction, then replace the starter with your own test.</p><p id="student-nudge" class="student-nudge" hidden></p></div>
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
            <tr><th scope="row">Bit 1</th><td id="student-bit1-guess0">0</td><td id="student-bit1-guess1">0</td><td id="student-bit1-total">0</td></tr>
            <tr><th scope="row">Bit 0</th><td id="student-bit0-guess0">0</td><td id="student-bit0-guess1">0</td><td id="student-bit0-total">0</td></tr>
          </tbody>
        </table>
      </div>
      <p>P(guess 1 | bit 1): <strong id="student-guess1-given-bit1">—</strong></p>
      <p>P(guess 1 | bit 0): <strong id="student-guess1-given-bit0">—</strong></p>
      <p>Signed conditional gap, P(guess 1 | bit 1) − P(guess 1 | bit 0): <strong id="student-conditional-gap">—</strong></p>
      <p id="student-worlds-note" class="field-hint">Counts describe completed games. Conditional estimates require a complete batch and at least one sampled game from each world.</p>
    </section>

    <section id="student-output-section" class="student-output-section" aria-labelledby="student-output-title" hidden>
      <h3 id="student-output-title">What your program printed (last game)</h3>
      <pre id="student-output" class="student-reference-code" role="region" tabindex="0" aria-labelledby="student-output-title"></pre>
    </section>

    <section class="student-trace-section" aria-labelledby="student-trace-title">
      <h3 id="student-trace-title">Last completed game</h3>
      <p class="field-hint">${escapeHtml(options.traceHint ?? "The result is revealed only after your program has committed its answer. A new game starts from scratch.")}</p>
      <div id="student-trial" class="verdict" data-verdict="student-trial" data-tone="neutral"><span id="student-trial-icon" class="student-result-icon" aria-hidden="true">○</span><div><strong>NO COMPLETED GAME</strong><p>Step one to inspect a query and response.</p></div></div>
      <details id="student-transcript" class="guard-rails student-transcript-box">
        <summary id="student-transcript-summary">Oracle transcript</summary>
        <div id="student-trace" class="student-transcript" data-claim="student-trace"><p>No oracle transcript yet.</p></div>
      </details>
    </section>

    <section id="student-hints" class="student-hints" aria-labelledby="student-hints-title" hidden>
      <h3 id="student-hints-title">Hints</h3>
      <p>Try your own idea first. Each hint says more than the one before it.</p>
      <ol id="student-hint-list" aria-live="polite"></ol>
      <button id="student-hint-next" class="action-btn" type="button"></button>
    </section>

    <details id="student-worked" class="guard-rails student-worked">
      <summary>Show solution: worked attack and its prediction</summary>
      <p>Try writing your own test first. These are public teaching notes, including a solution. The prediction below belongs to this named worked attack, not to every program you might write.</p>
      <section id="student-reference" class="formula-note" data-claim="student-reference" aria-label="Worked attack theoretical prediction"><div><strong id="student-reference-title"></strong><p id="student-reference-values"></p><p id="student-reference-explanation"></p><div id="student-extension" hidden><h4 id="student-extension-title"></h4><p id="student-extension-values"></p><p id="student-extension-explanation"></p><pre class="student-reference-code" role="region" tabindex="0" aria-label="Extended attack code"><code id="student-extension-code"></code></pre><button id="student-load-extension" class="action-btn" type="button">Load the extended attack</button></div></div></section>
      <pre class="student-reference-code" role="region" tabindex="0" aria-label="Worked attack code"><code id="student-worked-code"></code></pre>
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

/** Arrange the retained classroom controls into the one shared panel order. */
function standardLayout(panel: HTMLElement): void {
  const editor = query<HTMLElement>('.student-editor', panel);
  const reference = panel.querySelector<HTMLElement>('#student-python-reference');
  if (reference) reference.dataset.challengePart = 'reference';
  editor.dataset.challengePart = 'editor';
  if (reference) panel.insertBefore(reference, editor);
  const execution = document.createElement('div');
  execution.className = 'control-deck challenge-execution';
  execution.dataset.challengePart = 'execution';
  for (const id of ['student-trials', 'student-prediction']) execution.append(query<HTMLElement>(`#${id}`, panel).closest('.field')!);
  const buttons = query<HTMLElement>('.student-run-buttons', panel);
  const share = panel.querySelector<HTMLElement>('#student-share');
  const sharePanel = panel.querySelector<HTMLElement>('#student-share-panel');
  execution.append(buttons);
  editor.after(execution);
  query<HTMLElement>('#student-state', panel).dataset.challengePart = 'results';
  const worked = query<HTMLElement>('#student-worked', panel);
  worked.dataset.challengePart = 'solution';
  if (share) { share.dataset.challengePart = 'share'; worked.after(share); }
  if (sharePanel && share) share.after(sharePanel);
  const kit = panel.querySelector<HTMLElement>('#student-python-kit');
  if (kit) { kit.dataset.challengePart = 'kit'; (sharePanel ?? share ?? worked).after(kit); }
  const worksheets = panel.querySelector<HTMLElement>('#student-worksheets');
  if (worksheets && kit) kit.after(worksheets);
  const classroom = panel.querySelector<HTMLElement>('.student-classroom');
  if (classroom) (reference ?? editor).before(classroom);
}

/** Longer transcripts start folded, so the solution and the buttons below stay within reach. */
const OPEN_TRANSCRIPT_LIMIT = 8;

function transcriptMarkup(trace: StudentOutcome): string {
  if (trace.queries.length === 0) return '<p>Your program made no oracle queries before submitting its answer.</p>';
  return trace.queries.map((entry, index) => `<article class="student-query"><h4>Query ${index + 1}${entry.method ? ` · ${escapeHtml(entry.method)}` : ''}</h4><dl><dt>Input</dt><dd><code>${escapeHtml(entry.input)}</code></dd><dt>Response</dt><dd><code>${escapeHtml(entry.output)}</code></dd></dl></article>`).join('');
}

/** Mount one student workspace per page; stable student-* IDs support classroom tests. */
export function mountStudentWorkspace<T>(panel: HTMLElement, options: StudentWorkspaceOptions<T>): StudentWorkspace {
  if (options.exercises.length === 0) throw new Error('A student workspace needs at least one exercise.');
  if (new Set(options.exercises.map((exercise) => exercise.id)).size !== options.exercises.length) throw new Error('Exercise IDs must be unique.');
  if (options.exercises.some((exercise) => exercise.metric.kind === 'distinguishing' && exercise.metric.mode === 'exact')) throw new Error('A distinguishing game requires sampled mode; an exact checker must use its corresponding metric kind.');
  const maxTrials = options.maxTrials ?? 1_000;
  const defaultTrials = options.defaultTrials ?? Math.min(200, maxTrials);
  if (!Number.isInteger(maxTrials) || maxTrials < 10 || maxTrials > 1_000) throw new Error('A workspace supports at most 1,000 trials.');
  if (!Number.isInteger(defaultTrials) || defaultTrials < 10 || defaultTrials > maxTrials) throw new Error('The default trial count must fit the batch limits.');
  const languages: readonly StudentLanguage[] = options.languages?.length ? options.languages : ['python'];
  panel.classList.add('student-workspace');
  panel.innerHTML = markup(options, maxTrials, defaultTrials, languages);
  standardLayout(panel);
  panel.dataset.runnerRelease = CHALLENGE_RELEASE;
  panel.dataset.pyodideVersion = PYODIDE_VERSION;
  options.onMount?.(panel);
  const lifetime = new AbortController();
  let disposed = false;
  let finishedAt: string | undefined;
  let requestedTrials = defaultTrials;
  const batches = new Map<string, BatchHistory>();

  const exerciseInput = query<HTMLSelectElement>('#student-exercise', panel);
  const trialsInput = query<HTMLInputElement>('#student-trials', panel);
  let sampledTrials = trialsInput.value;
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
  const transcript = query<HTMLDetailsElement>('#student-transcript', panel);
  /** Set once the reader folds or opens the transcript; their choice then holds for every later game. */
  let transcriptChoice: boolean | undefined;
  let result = emptyResult();
  let state: RunState = 'ready';
  let controller: AbortController | undefined;
  let runtime: StudentRuntime | PythonRuntime | undefined;
  let activeRunId: string | undefined;
  let completedRunId: string | undefined;
  const requested = new URLSearchParams(window.location.search).get('language');
  let language: StudentLanguage = requested === 'python' || requested === 'javascript' ? (languages.includes(requested) ? requested : languages[0]!) : languages[0]!;
  const starterFor = (exercise: StudentExercise<T>, lang: StudentLanguage): string => (lang === 'python' ? pythonStarterFor(exercise as StudentExercise<unknown>) : exercise.starter);
  const isStarter = (code: string, lang: StudentLanguage): boolean => options.exercises.some((exercise) => starterFor(exercise, lang) === code);
  /** Each language keeps its own editor text, so switching never mixes two languages in one buffer. */
  const buffers: Record<StudentLanguage, string> = { python: starterFor(options.exercises[0]!, 'python'), javascript: options.exercises[0]!.starter };
  codeInput.value = buffers[language];

  const selectedExercise = (): StudentExercise<T> => options.exercises.find((exercise) => exercise.id === exerciseInput.value)!;
  const versionKey = (): string => JSON.stringify([exerciseInput.value, language, codeInput.value]);

  const inputSnapshot = (): string => JSON.stringify([exerciseInput.value, language, codeInput.value, Number(trialsInput.value), predictionInput.value.trim() === '' ? null : Number(predictionInput.value)]);
  let observedSnapshot = inputSnapshot();

  const nudgeElement = query<HTMLElement>('#student-nudge', panel);
  const setNudge = (text: string): void => {
    nudgeElement.textContent = text;
    nudgeElement.hidden = text === '';
  };

  const hintButton = query<HTMLButtonElement>('#student-hint-next', panel);
  const hintList = query<HTMLElement>('#student-hint-list', panel);
  /** How many hints are open, per exercise, so that switching back keeps them open. */
  const openHints = new Map<string, number>();
  const hintMarkup = (hints: StudentHints, index: number): string => {
    const step = HINT_STEPS[index]!;
    return `<li tabindex="-1"><strong>${step.title}</strong><p>${escapeHtml(hints[step.key])}</p></li>`;
  };
  const renderHints = (): void => {
    const { id, hints } = selectedExercise();
    query<HTMLElement>('#student-hints', panel).hidden = !hints;
    const open = hints ? openHints.get(id) ?? 0 : 0;
    hintList.innerHTML = hints ? HINT_STEPS.slice(0, open).map((_step, index) => hintMarkup(hints, index)).join('') : '';
    hintButton.hidden = open >= HINT_STEPS.length;
    const next = HINT_STEPS[open];
    hintButton.textContent = next ? `Show hint ${open + 1} of ${HINT_STEPS.length}: ${next.title.toLowerCase()}` : '';
  };

  const setState = (next: RunState, title: string, detail: string): void => {
    if (disposed) return;
    state = next;
    setNudge('');
    stateElement.dataset.state = next;
    stateElement.dataset.tone = next === 'error' ? 'alarm' : next === 'stopped' || next === 'retired' ? 'warning' : 'neutral';
    query<HTMLElement>('#student-state-icon', panel).textContent = next === 'error' ? '!' : next === 'stopped' ? '■' : next === 'retired' ? '↻' : next === 'running' ? '…' : next === 'complete' || next === 'step' ? '✓' : '○';
    stateElement.querySelector('strong')!.textContent = title;
    stateElement.querySelector('p')!.textContent = detail;
  };

  const setBusy = (busy: boolean): void => {
    for (const control of [exerciseInput, trialsInput, predictionInput, codeInput, runButton, stepButton, resetButton, workedButton, extensionButton, ...panel.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input[name="student-language"], #student-share-load')]) control.disabled = busy;
    stopButton.disabled = !busy;
    panel.setAttribute('aria-busy', String(busy));
  };

  const updateExercise = (): void => {
    const exercise = selectedExercise();
    const distinguishing = exercise.metric.kind === 'distinguishing';
    const exact = exercise.metric.mode === 'exact';
    panel.dataset.metric = exercise.metric.kind;
    panel.dataset.metricMode = exact ? 'exact' : 'sampled';
    const kind = metricKind(exercise.metric);
    query<HTMLElement>('.challenge-kind', panel).textContent = kind;
    query<HTMLElement>('.challenge-goal', panel).textContent = exercise.metric.kind === 'collision'
      ? 'Build two different inputs that give the same output under the stated public function.'
      : options.goal;
    const worlds = panel.querySelector<HTMLElement>('.student-worlds');
    if (worlds) worlds.hidden = !distinguishing;
    if (exact && !trialsInput.readOnly) sampledTrials = trialsInput.value;
    if (!exact && trialsInput.readOnly) trialsInput.value = sampledTrials;
    trialsInput.readOnly = exact;
    trialsInput.min = exact ? '1' : '10';
    trialsInput.max = exact ? '1' : String(maxTrials);
    if (exact) trialsInput.value = '1';
    query<HTMLElement>('label[for="student-trials"]', panel).textContent = exact ? 'Checks' : 'Independent trials';
    query<HTMLElement>('.field-hint', trialsInput.closest<HTMLElement>('.field')!).textContent = exact
      ? 'One answer is checked against the stated condition. No sampling is performed.'
      : `10–${maxTrials.toLocaleString('en-US')} for a batch. Step one runs a single game.`;
    predictionInput.closest<HTMLElement>('.field')!.hidden = exact;
    query<HTMLElement>('#student-batches', panel).hidden = exact;
    stepButton.hidden = exact;
    panel.dataset.challengeKind = kind;
    query<HTMLElement>('#student-construction-title', panel).textContent = exercise.label;
    query<HTMLElement>('#student-description', panel).textContent = exercise.description;
    query<HTMLElement>('#student-input-hint', panel).textContent = exercise.inputHint;
    query<HTMLElement>('#student-code-help', panel).textContent = language === 'python' ? (exercise.python?.apiHint ?? pythonApiHint(exercise.apiHint, exercise.metric.kind)) : exercise.apiHint;
    const card = query<HTMLElement>('#student-card', panel);
    card.hidden = !exercise.card;
    card.innerHTML = exercise.card ? cardMarkup(exercise.card) : '';
    const worked = exercise.worked;
    query<HTMLElement>('#student-worked', panel).hidden = !worked;
    query<HTMLElement>('#student-reference-title', panel).textContent = worked?.title ?? '';
    query<HTMLElement>('#student-reference-values', panel).textContent = worked?.prediction ?? '';
    query<HTMLElement>('#student-reference-explanation', panel).textContent = worked?.explanation ?? '';
    query<HTMLElement>('#student-worked-code', panel).textContent = (language === 'python' ? worked?.pythonSource : undefined) ?? worked?.source ?? '';
    query<HTMLElement>('#student-worked-code', panel).dataset.language = language === 'python' && worked?.pythonSource ? 'python' : 'javascript';
    query<HTMLElement>('#student-world-counts', panel).hidden = !distinguishing;
    const extension = worked?.extension;
    query<HTMLElement>('#student-extension', panel).hidden = !extension;
    query<HTMLElement>('#student-extension-title', panel).textContent = extension?.title ?? '';
    query<HTMLElement>('#student-extension-values', panel).textContent = extension?.prediction ?? '';
    query<HTMLElement>('#student-extension-explanation', panel).textContent = extension?.explanation ?? '';
    query<HTMLElement>('#student-extension-code', panel).textContent = (language === 'python' ? extension?.pythonSource : undefined) ?? extension?.source ?? '';
    query<HTMLElement>('#student-stat-pair', panel).innerHTML = `<div><span>${exact ? 'Check result' : 'Success rate'}</span><strong id="student-success">—</strong></div>${distinguishing ? '<div><span>Signed advantage</span><strong id="student-advantage">—</strong></div>' : ''}`;
    query<HTMLElement>('#student-stat-explanation', panel).textContent = metricExplanation(exercise.metric);
    renderHints();
  };

  const applyLanguage = (): void => {
    panel.dataset.language = language;
    for (const element of panel.querySelectorAll<HTMLElement>('[data-language]')) {
      if (element.id === 'student-worked-code') continue;
      element.hidden = element.dataset.language !== language;
    }
    query<HTMLElement>('#student-code-label', panel).textContent = `Your ${LANGUAGE_LABEL[language]} adversary`;
    for (const radio of panel.querySelectorAll<HTMLInputElement>('input[name="student-language"]')) radio.checked = radio.value === language;
    const worked = selectedExercise().worked;
    const pythonMissing = language === 'python' && !!worked && !worked.pythonSource;
    workedButton.textContent = pythonMissing ? 'Load this worked attack (JavaScript)' : 'Load this worked attack';
  };

  const lint = (): void => {
    const warnings = language === 'python' ? lintPythonSource(codeInput.value) : lintStudentSource(codeInput.value);
    query<HTMLElement>('#student-lint', panel).innerHTML = warnings.map((warning) => `<p>${escapeHtml(warning)}</p>`).join('');
  };

  const render = (): void => {
    if (disposed) return;
    const distinguishing = selectedExercise().metric.kind === 'distinguishing';
    const exact = selectedExercise().metric.mode === 'exact';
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
    interval.hidden = exact;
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
    if (exact) {
      success.textContent = state === 'step' && result.trace ? (result.trace.won ? 'Requirement met' : 'Requirement not met') : '—';
      delete success.dataset.value;
      delete interval.dataset.low;
      delete interval.dataset.high;
      interval.textContent = '';
      comparison.textContent = state === 'step'
        ? 'One answer was checked against the stated condition. No sampling estimate is reported.'
        : state === 'error' || state === 'stopped'
          ? 'No completed check: this execution failed or stopped.'
          : 'Run your program to check one answer against the stated condition.';
    } else if (hasEstimate) {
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
      const icon = query<HTMLElement>('#student-trial-icon', panel);
      icon.textContent = trace.won ? '✓' : '×';
      icon.dataset.result = trace.won ? 'met' : 'missed';
      trialElement.querySelector('strong')!.textContent = trace.title;
      trialElement.querySelector('p')!.textContent = trace.detail;
      query<HTMLElement>('#student-trace', panel).innerHTML = transcriptMarkup(trace);
      const count = trace.queries.length;
      query<HTMLElement>('#student-transcript-summary', panel).textContent = `Oracle transcript (${count.toLocaleString('en-US')} ${count === 1 ? 'query' : 'queries'})`;
      transcript.open = transcriptChoice ?? count <= OPEN_TRANSCRIPT_LIMIT;
    } else {
      trialElement.dataset.tone = 'neutral';
      const icon = query<HTMLElement>('#student-trial-icon', panel);
      icon.textContent = '○';
      delete icon.dataset.result;
      trialElement.querySelector('strong')!.textContent = 'NO COMPLETED GAME';
      trialElement.querySelector('p')!.textContent = 'Step one to inspect a query and response.';
      query<HTMLElement>('#student-trace', panel).textContent = 'No oracle transcript yet.';
      query<HTMLElement>('#student-transcript-summary', panel).textContent = 'Oracle transcript';
    }
  };

  const retire = (): void => {
    if (disposed || inputSnapshot() === observedSnapshot) return;
    observedSnapshot = inputSnapshot();
    query<HTMLElement>('#student-output', panel).textContent = '';
    query<HTMLElement>('#student-output-section', panel).hidden = true;
    activeRunId = undefined;
    completedRunId = undefined;
    controller?.abort();
    controller = undefined;
    setBusy(false);
    const hadRun = state !== 'ready';
    result = emptyResult();
    finishedAt = undefined;
    if (hadRun) setState('retired', 'RESULT RETIRED', 'The construction, code, or experiment settings changed. Run again to measure this version.');
    render();
  };

  const execute = async (single: boolean): Promise<void> => {
    if (controller || disposed) return;
    const exact = selectedExercise().metric.mode === 'exact';
    single = single || exact;
    if (exact) trialsInput.value = '1';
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
    if (!exact && predicted !== '' && (!Number.isFinite(Number(predicted)) || Number(predicted) < 0 || Number(predicted) > 100)) {
      refuse('The optional predicted success rate must be between 0 and 100 percent.');
      return;
    }
    if (!codeInput.value.trim()) {
      refuse(language === 'python'
        ? 'Define the entry point and return type shown in the starter, or restore the starter.'
        : 'Write an async function attack(oracle) using the documented return value, or restore the starter.');
      return;
    }
    result = emptyResult();
    controller = new AbortController();
    const signal = controller.signal;
    const runId = crypto.randomUUID();
    activeRunId = runId;
    completedRunId = undefined;
    stateElement.dataset.runId = runId;
    const snapshot = Object.freeze({ inputs: inputSnapshot(), source: codeInput.value, language });
    observedSnapshot = snapshot.inputs;
    const isCurrent = (): boolean => !disposed && activeRunId === runId && inputSnapshot() === snapshot.inputs;
    let runRuntime: StudentRuntime | PythonRuntime | undefined;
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
    const runLanguage = snapshot.language;
    query<HTMLElement>('#student-python-fallback', panel).hidden = true;
    query<HTMLElement>('#student-output-section', panel).hidden = true;
    try {
      if (runLanguage === 'python') {
        try {
          const { createPythonRuntime } = await import('../student/python/runtime').catch((cause: unknown) => {
            throw new Error('Python could not be loaded: the page’s Python runner did not download (are you offline?).', { cause });
          });
          signal.throwIfAborted();
          runRuntime = await createPythonRuntime(snapshot.source, {
            signal,
            ...(options.pyodideUrl ? { pyodideUrl: options.pyodideUrl } : {}),
            onBoot: () => { if (isCurrent()) setState('running', 'STARTING PYTHON', 'Downloading and starting Python in an isolated worker (about 13 MB before transfer compression, first Run only).'); },
          });
        } catch (cause) {
          if (isCurrent() && cause instanceof Error && PYTHON_UNAVAILABLE.test(cause.message)) query<HTMLElement>('#student-python-fallback', panel).hidden = false;
          throw cause;
        }
        if (isCurrent()) setState('running', 'EXPERIMENT RUNNING', 'Python is ready. Private challenger state stays outside your program.');
      } else {
        runRuntime = await createStudentRuntime(snapshot.source);
      }
      if (!isCurrent() || signal.aborted) return;
      runtime = runRuntime;
      for (let index = 0; index < trials; index += 1) {
        if (signal.aborted || !isCurrent()) break;
        inTrial = true;
        result.attempted += 1;
        render();
        let game: StudentGame<T> | undefined;
        let trace: StudentOutcome;
        try {
          game = await exercise.createGame();
          if (signal.aborted || !isCurrent()) throw new DOMException('Student trial cancelled.', 'AbortError');
          const answer = await runRuntime.runAttack({ oracles: game.oracles, parseResult: game.parseResult }, { signal, resultFormat: exercise.metric.kind === 'distinguishing' ? 'bit' : 'wire' });
          if (signal.aborted || !isCurrent()) throw new DOMException('Student trial cancelled.', 'AbortError');
          trace = await game.finish(answer);
          if (signal.aborted || !isCurrent()) throw new DOMException('Student trial cancelled.', 'AbortError');
          if (typeof trace.won !== 'boolean') throw new Error('The classroom challenger returned an invalid outcome.');
        } finally {
          game?.dispose?.();
        }
        result.trace = trace;
        result.completed += 1;
        result.wins += Number(trace.won);
        if (trace.distinguishing) result.worlds[trace.distinguishing.bit][trace.distinguishing.guess] += 1;
        inTrial = false;
        setState('running', 'EXPERIMENT RUNNING', exact ? 'The submitted answer has been checked.' : `${result.completed} of ${trials} independent games completed. Each game uses a fresh challenger and program state.`);
        render();
        await nextFrame();
      }
      if (!isCurrent()) { if (batch) batch.stopped += 1; return; }
      if (signal.aborted) {
        if (batch) batch.stopped += 1;
        setState('stopped', 'EXPERIMENT STOPPED', 'You stopped this run. The ledger retains the completed and interrupted games.');
      } else if (single) {
        finishedAt = new Date().toISOString();
        completedRunId = runId;
        setState('step', exact ? 'ANSWER CHECKED' : 'ONE GAME COMPLETED', exact ? 'Read the submitted answer and checker decision below. This exact check does not estimate a probability.' : 'Read the committed answer and oracle transcript below, then run a batch to estimate the attack’s performance.');
      } else {
        if (batch) batch.completed += 1;
        finishedAt = new Date().toISOString();
        completedRunId = runId;
        setState('complete', 'BATCH COMPLETE', `${result.completed} independent games completed with this construction and this version of your code.`);
        if (exercise.metric.kind === 'distinguishing' && !exercise.control) {
          setNudge(explainGuessing({
            wins: result.wins, completed: result.completed, worlds: result.worlds,
            lastQueries: result.trace?.queries.length ?? 0, hints: !!exercise.hints,
          }));
        }
      }
    } catch (cause) {
      if (!isCurrent()) { if (batch) batch.stopped += 1; return; }
      if (signal.aborted) {
        if (batch) batch.stopped += 1;
        if (inTrial) result.interrupted += 1;
        setState('stopped', 'EXPERIMENT STOPPED', 'You stopped this run. The unfinished game is recorded as interrupted.');
      } else {
        if (batch) batch.failed += 1;
        if (inTrial) result.errors += 1;
        const message = cause instanceof Error ? cause.message : 'An unknown runtime error occurred.';
        setState('error', 'RUN DID NOT COMPLETE', explainFailure(message, {
          source: snapshot.source,
          game: inTrial ? result.attempted : 0,
          games: trials,
          pythonUnavailable: runLanguage === 'python' && PYTHON_UNAVAILABLE.test(message),
        }));
      }
    } finally {
      if (isCurrent() && runRuntime && 'lastOutput' in runRuntime) {
        const printed = runRuntime.lastOutput();
        query<HTMLElement>('#student-output', panel).textContent = printed;
        query<HTMLElement>('#student-output-section', panel).hidden = printed === '';
      }
      runRuntime?.dispose();
      if (isCurrent()) {
        runtime = undefined;
        controller = undefined;
        setBusy(false);
        render();
      }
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
      runId: completedRunId,
      runnerRelease: CHALLENGE_RELEASE,
      state,
      exercise: { id: exercise.id, label: exercise.label, metric: exercise.metric.kind, mode: exercise.metric.mode ?? 'sampled' },
      language,
      configuration: {
        requestedTrials,
        predictedSuccessRate: exercise.metric.mode === 'exact' || predictionInput.value.trim() === '' ? null : Number(predictionInput.value) / 100,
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
      interpretation: exercise.metric.mode === 'exact' ? 'One submitted answer was checked against the stated condition; this record contains no probability estimate.' : 'A sample is not a proof. These results describe the submitted program and the stated game.',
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
    if (inputSnapshot() === observedSnapshot) return;
    // An unedited starter follows the selected exercise; edited code is kept.
    if (isStarter(codeInput.value, language)) codeInput.value = starterFor(selectedExercise(), language);
    for (const other of languages) if (other !== language && isStarter(buffers[other], other)) buffers[other] = starterFor(selectedExercise(), other);
    updateExercise();
    applyLanguage();
    lint();
    retire();
  }, events);
  for (const radio of panel.querySelectorAll<HTMLInputElement>('input[name="student-language"]')) {
    radio.addEventListener('change', () => {
      if (!radio.checked || radio.value === language) return;
      buffers[language] = codeInput.value;
      language = radio.value as StudentLanguage;
      codeInput.value = isStarter(buffers[language], language) ? starterFor(selectedExercise(), language) : buffers[language];
      updateExercise();
      applyLanguage();
      lint();
      retire();
    }, events);
  }
  for (const control of [trialsInput, predictionInput, codeInput]) control.addEventListener('input', retire, events);
  codeInput.addEventListener('input', lint, events);
  resetButton.addEventListener('click', () => { codeInput.value = starterFor(selectedExercise(), language); retire(); lint(); }, events);
  workedButton.addEventListener('click', () => {
    const worked = selectedExercise().worked;
    if (!worked) return;
    if (language === 'python' && !worked.pythonSource) {
      // Only a JavaScript version exists for this one: load it in JavaScript mode.
      buffers[language] = codeInput.value;
      language = 'javascript';
      updateExercise();
      applyLanguage();
    }
    codeInput.value = language === 'python' ? worked.pythonSource! : worked.source;
    lint();
    retire();
    codeInput.focus();
  }, events);
  extensionButton.addEventListener('click', () => {
    const extension = selectedExercise().worked?.extension;
    if (!extension) return;
    if (language === 'python' && !extension.pythonSource) {
      buffers[language] = codeInput.value;
      language = 'javascript';
      updateExercise();
      applyLanguage();
    }
    codeInput.value = language === 'python' ? extension.pythonSource! : extension.source;
    lint();
    retire();
    codeInput.focus();
  }, events);
  hintButton.addEventListener('click', () => {
    const { id, hints } = selectedExercise();
    const open = openHints.get(id) ?? 0;
    if (!hints || open >= HINT_STEPS.length) return;
    openHints.set(id, open + 1);
    renderHints();
    // The button goes away with the last hint, so the keyboard focus moves to that hint.
    if (hintButton.hidden) hintList.querySelector<HTMLElement>('li:last-child')?.focus();
  }, events);
  runButton.addEventListener('click', () => { void execute(false); }, events);
  stepButton.addEventListener('click', () => { void execute(true); }, events);
  stopButton.addEventListener('click', () => { controller?.abort(); }, events);
  exportButton.addEventListener('click', exportResult, events);
  // The click comes before the browser changes `open`; Enter and Space on the summary click it too.
  query<HTMLElement>('#student-transcript-summary', panel).addEventListener('click', () => { transcriptChoice = !transcript.open; }, events);
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    activeRunId = undefined;
    lifetime.abort();
    controller?.abort();
    runtime?.dispose();
  };
  window.addEventListener('pagehide', dispose, events);

  // ─── Share my solution: the program travels in the URL fragment only ───
  const shareButton = panel.querySelector<HTMLButtonElement>('#student-share');
  const sharePanel = panel.querySelector<HTMLElement>('#student-share-panel');
  const shareStatus = panel.querySelector<HTMLElement>('#student-share-status');
  const shareLink = panel.querySelector<HTMLInputElement>('#student-share-link');
  const shareLoad = panel.querySelector<HTMLButtonElement>('#student-share-load');
  /** A program from a link that waits for the reader's word, because loading it would replace their own. */
  let offered: SharedProgram | undefined;
  /** The program that a link last put into the editor. Unchanged, it is still safe in that link. */
  let loaded: SharedProgram | undefined;
  const showShare = (status: string, link: string, tone: 'ok' | 'alarm', offer?: SharedProgram): void => {
    offered = offer;
    if (!sharePanel || !shareStatus || !shareLink || !shareLoad) return;
    shareLoad.hidden = !offer;
    sharePanel.hidden = false;
    sharePanel.dataset.tone = tone;
    shareStatus.textContent = status;
    shareLink.value = link;
    shareLink.hidden = link === '';
    if (link) shareLink.labels?.forEach((label) => { label.hidden = false; });
    else shareLink.labels?.forEach((label) => { label.hidden = true; });
  };
  /** News about a link belongs at the top of the panel, where the link lands; the reader's own link stays by its button. */
  const placeShare = (place: 'top' | 'button'): void => {
    if (!sharePanel || !shareButton) return;
    if (place === 'top' && panel.firstElementChild !== sharePanel) panel.prepend(sharePanel);
    if (place === 'button' && shareButton.nextElementSibling !== sharePanel) shareButton.after(sharePanel);
  };
  shareButton?.addEventListener('click', () => {
    placeShare('button');
    const encoded = encodeShare({ exercise: exerciseInput.value, language, code: codeInput.value });
    // A program that a link offered stays on offer: sharing one's own first is what the offer suggests.
    if ('error' in encoded) { showShare(encoded.error, '', 'alarm', offered); return; }
    const link = `${window.location.origin}${window.location.pathname}${window.location.search}${encoded.fragment}`;
    showShare('Link ready. Open it on the classroom computer: it loads this exercise and program without running it.', link, 'ok', offered);
    shareLink?.select();
    void navigator.clipboard?.writeText(link).then(
      () => showShare('Link copied to the clipboard. Opening it loads this exercise and program without running it.', link, 'ok', offered),
      () => undefined,
    );
  }, events);
  /** True when the text is the reader's own work: not blank, not a starter, not a worked attack, not an unchanged shared program. */
  const isOwnWork = (code: string, lang: StudentLanguage): boolean => {
    if (code.trim() === '' || isStarter(code, lang)) return false;
    if (loaded?.language === lang && loaded.code === code) return false;
    return !options.exercises.some(({ worked }) => [worked, worked?.extension].some((entry) => code === (lang === 'python' ? entry?.pythonSource : entry?.source)));
  };
  const showProgram = (shared: SharedProgram): void => {
    buffers[language] = codeInput.value;
    exerciseInput.value = shared.exercise;
    language = shared.language;
    codeInput.value = shared.code;
    buffers[language] = shared.code;
    loaded = shared;
    showShare('Loaded a shared program from this link. It has not been run: read it, predict, then run it.', '', 'ok');
  };
  const refresh = (): void => {
    updateExercise();
    applyLanguage();
    lint();
    retire();
  };
  /**
   * Reads a #share= address: once while the panel is mounted, and again whenever the address
   * changes, because opening a link to a page that is already open does not load the page again.
   * It only ever fills the editor. Nothing runs until the reader presses a button.
   */
  const loadShared = (mounting: boolean): void => {
    if (!isShareLink(window.location.hash)) return;
    placeShare('top');
    window.requestAnimationFrame(() => panel.scrollIntoView({ block: 'start' }));
    let shared;
    try { shared = decodeShare(window.location.hash); }
    catch (cause) { showShare(cause instanceof Error ? cause.message : 'This shared link could not be loaded.', '', 'alarm'); return; }
    if (!shared) return;
    if (!options.exercises.some((exercise) => exercise.id === shared.exercise)) {
      showShare(`This shared link is for an exercise this page does not have (${shared.exercise}), so it was not loaded.`, '', 'alarm');
      return;
    }
    if (!languages.includes(shared.language)) { showShare(`This page does not offer ${LANGUAGE_LABEL[shared.language]}, so the shared program was not loaded.`, '', 'alarm'); return; }
    const program = shared;
    const replaced = program.language === language ? codeInput.value : buffers[program.language];
    const same = exerciseInput.value === program.exercise && language === program.language && codeInput.value === program.code;
    if (!mounting && same) {
      showShare('This link holds the program that is already in the editor, so nothing changed.', '', 'ok');
      return;
    }
    if (!mounting && (controller || isOwnWork(replaced, program.language))) {
      showShare(controller
        ? 'This link holds a shared program. A run was still going when you opened it, so nothing was replaced. When the run has ended, the button below loads the shared program.'
        : 'This link holds a shared program. Your own program is still in the editor, so nothing was replaced. To keep yours, copy it or use Share my solution before you load the shared one.', '', 'ok', program);
      return;
    }
    showProgram(program);
    if (!mounting) refresh();
  };
  shareLoad?.addEventListener('click', () => {
    if (!offered) return;
    showProgram(offered);
    refresh();
    codeInput.focus();
  }, events);
  if (sharePanel) window.addEventListener('hashchange', () => loadShared(false), events);
  loadShared(true);
  observedSnapshot = inputSnapshot();

  updateExercise();
  applyLanguage();
  lint();
  render();
  return { dispose };
}

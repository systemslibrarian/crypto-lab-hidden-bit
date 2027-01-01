import {
  BM_G,
  BM_HALF,
  BM_P,
  PRG_OUTPUT_BITS,
  RFC3526_GENERATOR,
  bitString,
  bytesRandomness,
  generate,
  modPow,
  paritySample,
  runHybridLedger,
  runPrgGame,
  type ParitySample,
  type PrgAdversaryId,
  type PrgConstruction,
} from '../proofs/blumMicali';
import {
  TOY_G,
  TOY_P,
  bruteForceIndex,
  indexTable,
  lemma1,
  noisyOracle,
  powMod,
  theorem3,
  type Lemma1Result,
  type Theorem3Result,
} from '../proofs/blumMicaliReduction';
import { FIXED_CHAIN_BITS, FIXED_SEED_HEX, FIXED_X1_HEX } from '../proofs/blumMicaliVectors';
import { estimateAdvantage } from '../game/advantage';
import { escapeHtml, formatNumber, query } from './dom';
import { hydrateIcons } from './icons';

const PARITY_SAMPLES = 24;
const MIN_TRIALS = 10;
const MAX_TRIALS = 200;
const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const random = bytesRandomness((bytes) => crypto.getRandomValues(bytes));
const randomBelow = (bound: number): number => Number(random.below(BigInt(bound)));

/** Hex with the middle elided, for tables; the raw data keeps every digit. */
function shortHex(value: bigint): string {
  const hex = value.toString(16);
  return hex.length <= 20 ? hex : `${hex.slice(0, 10)}…${hex.slice(-6)}`;
}

function rawData(id: string, label: string, data: unknown): string {
  const text = JSON.stringify(data, (_key, value) => (typeof value === 'bigint' ? value.toString(16) : value), 2);
  return `<details class="bm-raw"><summary>Raw data</summary><pre id="${id}" class="bm-listing" role="region" aria-label="${escapeHtml(label)}" tabindex="0">${escapeHtml(text)}</pre></details>`;
}

const CONSTRUCTIONS: readonly { readonly id: PrgConstruction; readonly label: string }[] = [
  { id: 'bm', label: 'Blum–Micali: x ↦ 11^x mod p' },
  { id: 'counter', label: 'Counter x ↦ x + 1, same predicate (BROKEN, the paper’s own warning)' },
];
const ADVERSARIES: readonly { readonly id: PrgAdversaryId; readonly label: string }[] = [
  { id: 'random', label: 'Random guess (null control)' },
  { id: 'monobit', label: 'Monobit test: generator iff two ones' },
  { id: 'all-equal', label: 'Run test: generator iff all bits equal' },
];
const ORACLES = [
  { id: 'perfect', label: 'Perfect oracle, ε = 1/2 (Lemma 1)', epsilon: 1 / 2 },
  { id: 'quarter', label: 'Right on 3/4 of the group, ε = 1/4 (Theorem 3)', epsilon: 1 / 4 },
  { id: 'eighth', label: 'Right on 5/8 of the group, ε = 1/8 (Theorem 3)', epsilon: 1 / 8 },
] as const;

function markup(): string {
  return `
    <div class="experiment-header">
      <div>
        <p class="section-index">ONE-WAY PERMUTATION · HARD-CORE BIT · PSEUDORANDOM GENERATOR</p>
        <h2>Stretch a seed with a hard-core bit</h2>
        <p>A pseudorandom generator turns a short random seed into a longer string that no efficient test can tell from coin flips. Blum and Micali (1984) built one from the discrete logarithm: raise a fixed g to the current state, and print one bit about the exponent that is as hard to predict as the discrete logarithm itself.</p>
      </div>
      <span class="experiment-number">EXHIBIT 10 <span class="level-tag">Advanced</span></span>
    </div>

    <section class="proof-act" aria-labelledby="bm-act-a-title">
      <div class="proof-act-heading">
        <div><p class="section-index">ACT A · THE GENERATOR</p><h3 id="bm-act-a-title">Iterate g to the x and print one bit</h3></div>
        <p>Start from a secret seed x₀ in [1, p − 1]. Each step computes x<sub>i+1</sub> = g<sup>x<sub>i</sub></sup> mod p and keeps the bit B = [x<sub>i</sub> ≤ (p − 1)/2]. The generator prints those bits last-first, so every bit already printed can be recomputed from a later state. The states stay secret.</p>
      </div>
      <div class="proof-grid">
        <div id="bm-group" class="result-block" data-claim="bm-group"><h3>Group check</h3><p>Opens with the exhibit.</p></div>
        <div id="bm-vector-verdict" class="verdict" data-verdict="bm-vector" data-tone="neutral" role="status" aria-live="polite">
          <i data-lucide="circle-dot"></i><div><strong>READY WHEN OPENED</strong><p>The fixed-seed check runs when this exhibit is first shown.</p></div>
        </div>
      </div>
      <div class="control-deck proof-controls">
        <div class="field">
          <label for="bm-length">Output length</label>
          <select id="bm-length"><option value="8" selected>8-bit output</option><option value="16">16-bit output</option><option value="32">32-bit output</option></select>
          <span class="field-hint">Each bit after the first costs one 2048-bit exponentiation.</span>
        </div>
        <div class="button-row">
          <button id="bm-generate" class="action-btn primary" type="button" disabled><i data-lucide="dices"></i>Draw a seed and generate</button>
        </div>
      </div>
      <p id="bm-status" class="retirement-note" role="status" aria-live="polite">Draw a fresh seed from the browser's random source.</p>
      <div id="bm-stream" class="result-block" data-claim="bm-stream"><h3>Generator output</h3><p>No seed drawn yet.</p></div>
    </section>

    <section class="proof-act" aria-labelledby="bm-act-b-title">
      <div class="proof-act-heading">
        <div><p class="section-index">ACT B · WHY B IS HARD-CORE</p><h3 id="bm-act-b-title">Turn a bit predictor into a discrete-log solver</h3></div>
        <p>Whether y = g<sup>x</sup> is a square gives the last bit of x. Divide out that bit, take a square root, and the exponent halves. The only hard step is choosing which of the two roots is the principal one, and that is exactly B. Run it on a toy safe prime, where brute force can check the answer.</p>
      </div>
      <div class="control-deck proof-controls">
        <div class="field">
          <label for="bm-oracle">Predictor for B</label>
          <select id="bm-oracle">${ORACLES.map((oracle) => `<option value="${oracle.id}">${oracle.label}</option>`).join('')}</select>
          <span class="field-hint">A weaker predictor needs majority votes over randomized queries.</span>
        </div>
        <div class="button-row">
          <button id="bm-invert" class="action-btn primary" type="button"><i data-lucide="key-round"></i>Draw x and invert g^x</button>
        </div>
      </div>
      <p id="bm-invert-status" class="retirement-note" role="status" aria-live="polite">The inverter sees y, p, g and the predictor. It never sees x.</p>
      <div id="bm-reduction" class="result-block" data-claim="bm-reduction"><h3>Reduction run</h3><p>Draw an exponent to start.</p></div>
      <div id="bm-reduction-verdict" class="verdict" data-verdict="bm-inversion" data-tone="neutral" role="status" aria-live="polite">
        <i data-lucide="circle-dot"></i><div><strong>READY TO INVERT</strong><p>A recovered exponent is reported only after g to that exponent reproduces y.</p></div>
      </div>
    </section>

    <section class="proof-act" aria-labelledby="bm-act-c-title">
      <div class="proof-act-heading">
        <div><p class="section-index">ACT C · THE GAME AND YAO'S HYBRIDS</p><h3 id="bm-act-c-title">Real output or coin flips?</h3></div>
        <p>The challenger hides b. With b = 1 the adversary gets ${PRG_OUTPUT_BITS} generator bits from a fresh seed; with b = 0 it gets ${PRG_OUTPUT_BITS} coin flips. Yao showed that any test that tells them apart also predicts some next bit from the bits before it. The hybrid ledger finds that bit.</p>
      </div>
      <div class="control-deck proof-controls">
        <div class="field">
          <label for="bm-construction">Generator</label>
          <select id="bm-construction">${CONSTRUCTIONS.map((item) => `<option value="${item.id}">${item.label}</option>`).join('')}</select>
          <span class="field-hint">The counter keeps B but replaces the one-way step.</span>
        </div>
        <div class="field">
          <label for="bm-adversary">Adversary</label>
          <select id="bm-adversary">${ADVERSARIES.map((item) => `<option value="${item.id}">${item.label}</option>`).join('')}</select>
          <span class="field-hint">Each sees the output bits only.</span>
        </div>
        <div class="field">
          <label for="bm-trials">Trials</label>
          <input id="bm-trials" type="number" min="${MIN_TRIALS}" max="${MAX_TRIALS}" step="1" value="40" inputmode="numeric" />
          <span class="field-hint">From ${MIN_TRIALS} to ${MAX_TRIALS}; the ledger uses the same count per hybrid.</span>
        </div>
        <div class="button-row">
          <button id="bm-game-run" class="action-btn primary" type="button"><i data-lucide="play"></i>Run the game</button>
          <button id="bm-hybrid-run" class="action-btn" type="button"><i data-lucide="step-forward"></i>Run the hybrid ledger</button>
        </div>
      </div>
      <p id="bm-game-status" class="retirement-note" role="status" aria-live="polite">Choose a generator and an adversary.</p>
      <div class="bm-stack">
        <div id="bm-game" class="result-block" data-claim="bm-game"><h3>Game ledger</h3><p>No game run yet.</p></div>
        <div id="bm-hybrids" class="result-block" data-claim="bm-hybrids"><h3>Hybrid ledger</h3><p>H<sub>j</sub> prints the first j generator bits, then coin flips. H<sub>0</sub> is uniform and H<sub>${PRG_OUTPUT_BITS}</sub> is the generator.</p></div>
      </div>
      <div id="bm-game-verdict" class="verdict" data-verdict="bm-prg" data-tone="neutral" role="status" aria-live="polite">
        <i data-lucide="circle-dot"></i><div><strong>READY FOR AN ADVERSARY</strong><p>A measured edge near zero names failed adversaries, not a property of the generator.</p></div>
      </div>
    </section>

    <section class="proof-act" aria-labelledby="bm-act-d-title">
      <div class="proof-act-heading">
        <div><p class="section-index">ACT D · A BALANCED BIT THAT IS NOT HARD-CORE</p><h3 id="bm-act-d-title">Swap B for the last bit of x</h3></div>
        <p>The parity of x is exactly balanced over [1, p − 1] and looks fine to a frequency test. Yet anyone holding g<sup>x</sup> learns it: g<sup>x</sup> is a square exactly when x is even, and Euler's criterion tests squares with one exponentiation. No discrete logarithm is needed.</p>
      </div>
      <div class="proof-actions">
        <button id="bm-parity-run" class="action-btn primary" type="button"><i data-lucide="flask-conical"></i>Draw ${PARITY_SAMPLES} exponents and predict their parity</button>
        <p id="bm-parity-status" role="status" aria-live="polite">Each x is fresh from the browser's random source; the predictor receives only g^x.</p>
      </div>
      <div id="bm-parity" class="result-block" data-claim="bm-parity"><h3>Parity from the image</h3><p>No samples drawn yet.</p></div>
      <div id="bm-parity-verdict" class="verdict" data-verdict="bm-parity-check" data-tone="neutral" role="status" aria-live="polite">
        <i data-lucide="circle-dot"></i><div><strong>READY FOR SAMPLES</strong><p>The predictor is Euler's criterion, y<sup>(p−1)/2</sup> mod p.</p></div>
      </div>
      <p class="bm-limitation"><strong>Scope of this claim.</strong> It is about one predicate, the parity of x, for f(x) = g<sup>x</sup> mod p with a primitive root g. A balanced bit that passes a frequency test is not thereby hard-core. The claim says nothing about B, about other predicates, or about other one-way functions.</p>
    </section>

    <details class="guard-rails">
      <summary>Proof and teaching boundaries</summary>
      <div class="guard-grid">
        <p><strong>Assumption, not measurement:</strong> no run here shows that discrete logarithms are hard in the 2048-bit group. Blum–Micali's theorem says a B-predictor yields a discrete-log solver; hardness is assumed.</p>
        <p><strong>Toy reduction:</strong> the Act B prime has twenty-bit exponents so that brute force can check every answer. The predictor there is stipulated, built from a lookup table the inverter never sees.</p>
        <p><strong>Finite samples:</strong> the game and the ledger report estimates with Wilson 95% intervals. A flat result names adversaries that failed.</p>
        <p><strong>Parameters:</strong> the prime is RFC 3526's 2048-bit MODP prime. RFC 3526 pairs it with g = 2, which is a square here and so cannot serve; the page uses the smallest primitive root, 11.</p>
        <p><strong>Not a production generator:</strong> one bit per 2048-bit exponentiation is very slow, and states live in page memory.</p>
        <p><strong>Vectors:</strong> Blum and Micali publish no test vectors. The fixed-seed vector comes from an independent Python derivation, not from a standard.</p>
      </div>
    </details>
    <details class="sources">
      <summary>Primary sources for this exhibit</summary>
      <p>Blum and Micali, <a href="https://doi.org/10.1137/0213053">How to Generate Cryptographically Strong Sequences of Pseudorandom Bits</a>, SIAM J. Comput. 13(4), 1984: the predicate (Section 3, principal square roots), Lemmas 1–3 and Theorem 3, the generator (Theorems 2 and 4) and the counter warning (Section 2, problems in building generators). Yao, <a href="https://doi.org/10.1109/SFCS.1982.45">Theory and Application of Trapdoor Functions</a>, FOCS 1982: next-bit unpredictability and pseudorandomness. Goldreich and Levin, <a href="https://doi.org/10.1145/73007.73010">A Hard-Core Predicate for all One-Way Functions</a>, STOC 1989: the general construction, run in Exhibit 07. Kivinen and Kojo, <a href="https://www.rfc-editor.org/rfc/rfc3526">RFC 3526</a>, section 3: the prime.</p>
    </details>`;
}

function readTrials(input: HTMLInputElement): number {
  const value = Number(input.value);
  if (!Number.isSafeInteger(value) || value < MIN_TRIALS || value > MAX_TRIALS) {
    throw new Error(`Trials must be an integer from ${MIN_TRIALS} to ${MAX_TRIALS}.`);
  }
  return value;
}

function setVerdict(element: HTMLElement, tone: string, icon: string, headline: string, body: string): void {
  element.dataset.tone = tone;
  element.innerHTML = `<i data-lucide="${icon}"></i><div><strong>${headline}</strong><p>${body}</p></div>`;
  hydrateIcons(element);
}

function traceTable(result: Lemma1Result): string {
  const rows = result.steps.map((step, index) => `<tr>
      <td>${index + 1}</td><td>${step.element}</td><td>${step.residue ? 'square' : 'non-square'}</td><td>${step.bit}</td>
      <td>${step.roots ? `${step.roots[0]}, ${step.roots[1]}` : 'reached 1'}</td>
      <td>${step.answers ? `${step.answers[0]}, ${step.answers[1]}` : '—'}</td><td>${step.chosen ?? '—'}</td></tr>`).join('');
  return `<div class="table-scroll" role="region" aria-label="Lemma 1 trace" tabindex="0"><table class="bm-table">
    <thead><tr><th>Step</th><th>Element</th><th>Euler test</th><th>Bit</th><th>Roots of the square</th><th>Predictor on each root</th><th>Principal root kept</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

export function initBlumMicali(): void {
  const panel = query<HTMLElement>('#panel-blum-micali');
  panel.innerHTML = markup();
  hydrateIcons(panel);

  const groupBlock = query<HTMLElement>('#bm-group', panel);
  const vectorVerdict = query<HTMLElement>('#bm-vector-verdict', panel);
  const lengthSelect = query<HTMLSelectElement>('#bm-length', panel);
  const generateButton = query<HTMLButtonElement>('#bm-generate', panel);
  const status = query<HTMLElement>('#bm-status', panel);
  const stream = query<HTMLElement>('#bm-stream', panel);
  const oracleSelect = query<HTMLSelectElement>('#bm-oracle', panel);
  const invertButton = query<HTMLButtonElement>('#bm-invert', panel);
  const invertStatus = query<HTMLElement>('#bm-invert-status', panel);
  const reductionBlock = query<HTMLElement>('#bm-reduction', panel);
  const reductionVerdict = query<HTMLElement>('#bm-reduction-verdict', panel);
  const constructionSelect = query<HTMLSelectElement>('#bm-construction', panel);
  const adversarySelect = query<HTMLSelectElement>('#bm-adversary', panel);
  const trialsInput = query<HTMLInputElement>('#bm-trials', panel);
  const gameButton = query<HTMLButtonElement>('#bm-game-run', panel);
  const hybridButton = query<HTMLButtonElement>('#bm-hybrid-run', panel);
  const gameStatus = query<HTMLElement>('#bm-game-status', panel);
  const gameBlock = query<HTMLElement>('#bm-game', panel);
  const hybridBlock = query<HTMLElement>('#bm-hybrids', panel);
  const gameVerdict = query<HTMLElement>('#bm-game-verdict', panel);
  const parityButton = query<HTMLButtonElement>('#bm-parity-run', panel);
  const parityStatus = query<HTMLElement>('#bm-parity-status', panel);
  const parityBlock = query<HTMLElement>('#bm-parity', panel);
  const parityVerdict = query<HTMLElement>('#bm-parity-verdict', panel);

  let opened = false;
  let gameRun = 0;
  let toyTable: Uint32Array | null = null;

  const openExhibit = async (): Promise<void> => {
    if (opened) return;
    opened = true;
    const twoToQ = modPow(RFC3526_GENERATOR, BM_HALF, BM_P);
    await pause();
    const gToQ = modPow(BM_G, BM_HALF, BM_P);
    const gSquared = modPow(BM_G, 2n, BM_P);
    const primitive = gToQ === BM_P - 1n && gSquared !== 1n;
    groupBlock.dataset.value = String(primitive);
    groupBlock.innerHTML = `<h3>Group check</h3>
      <dl class="value-list">
        <div class="value-row"><dt>Prime p (RFC 3526, 2048-bit MODP)</dt><dd data-field="bm-p">${shortHex(BM_P)}</dd></div>
        <div class="value-row"><dt>Bit length of p</dt><dd data-field="bm-p-bits">${BM_P.toString(2).length}</dd></div>
        <div class="value-row"><dt>Published g = 2: 2^q mod p</dt><dd data-field="bm-two-q">${twoToQ === 1n ? '1 (a square: generates only the squares)' : shortHex(twoToQ)}</dd></div>
        <div class="value-row"><dt>Used g = 11: 11^q mod p</dt><dd data-field="bm-g-q">${gToQ === BM_P - 1n ? 'p − 1 (a non-square)' : shortHex(gToQ)}</dd></div>
        <div class="value-row"><dt>11^2 mod p</dt><dd data-field="bm-g-2">${gSquared}</dd></div>
        <div class="value-row"><dt>Primitive root</dt><dd data-field="bm-primitive">${primitive ? 'yes: g^2 ≠ 1 and g^q ≠ 1, with q = (p − 1)/2 prime' : 'no'}</dd></div>
      </dl>`;
    await pause();
    const fixed = generate('bm', BigInt(`0x${FIXED_SEED_HEX}`), 32);
    const chainBits = bitString(fixed.chainBits);
    const x1 = fixed.states[1]!.toString(16);
    const match = chainBits === FIXED_CHAIN_BITS && x1 === FIXED_X1_HEX;
    vectorVerdict.dataset.value = chainBits;
    if (match) {
      setVerdict(vectorVerdict, 'pass', 'check-circle-2', 'FIXED-SEED VECTOR REPRODUCED',
        'x₁ and all 32 chain bits from the fixed seed match an independent Python derivation. Blum and Micali publish no test vectors.');
    } else {
      setVerdict(vectorVerdict, 'alarm', 'x-circle', 'VECTOR MISMATCH',
        'This browser computed a different chain from the fixed seed than the independent derivation.');
    }
    generateButton.disabled = false;
  };

  const observer = new MutationObserver(() => {
    if (!panel.hidden) void openExhibit();
  });
  observer.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  if (!panel.hidden) void openExhibit();

  // ── Act A ────────────────────────────────────────────────────────────────
  generateButton.addEventListener('click', async () => {
    generateButton.disabled = true;
    status.textContent = 'Generating...';
    await pause();
    const bits = Number(lengthSelect.value);
    const seed = random.below(BM_P - 1n) + 1n;
    const run = generate('bm', seed, bits);
    const rows = run.states.map((state, index) => `<tr><td>${index}</td><td>${shortHex(state)}</td><td>${run.chainBits[index]}</td></tr>`).join('');
    stream.dataset.value = bitString(run.emitted);
    stream.innerHTML = `<h3>Generator output</h3>
      <dl class="value-list">
        <div class="value-row"><dt>Seed x₀</dt><dd data-field="bm-seed">${shortHex(seed)}</dd></div>
        <div class="value-row"><dt>Output, last state first</dt><dd data-field="bm-emitted">${bitString(run.emitted)}</dd></div>
        <div class="value-row"><dt>Exponentiations</dt><dd data-field="bm-exps">${bits - 1}</dd></div>
      </dl>
      <div class="table-scroll" role="region" aria-label="Generator states" tabindex="0"><table class="bm-table">
        <thead><tr><th>i</th><th>State x<sub>i</sub></th><th>B = [x<sub>i</sub> ≤ (p − 1)/2]</th></tr></thead><tbody>${rows}</tbody>
      </table></div>
      ${rawData('bm-stream-raw', 'Generator raw data', { p: BM_P, g: BM_G, seed, states: run.states, chainBits: bitString(run.chainBits), emitted: bitString(run.emitted) })}`;
    status.textContent = `Fresh ${bits}-bit output from a new seed.`;
    generateButton.disabled = false;
  });
  lengthSelect.addEventListener('change', () => {
    if (stream.dataset.value) status.textContent = 'The length changed; the output below is from the previous length until you generate again.';
  });

  // ── Act B ────────────────────────────────────────────────────────────────
  invertButton.addEventListener('click', async () => {
    invertButton.disabled = true;
    invertStatus.textContent = 'Building the predictor and inverting...';
    await pause();
    try {
      toyTable ??= indexTable();
      const choice = ORACLES.find((oracle) => oracle.id === oracleSelect.value) ?? ORACLES[0];
      const total = TOY_P - 1;
      const errors = Math.floor((1 / 2 - choice.epsilon) * total);
      const noisy = noisyOracle(toyTable, errors, randomBelow);
      const x = 1 + randomBelow(total);
      const y = powMod(TOY_G, x, TOY_P);
      let recovered: number;
      let status: 'recovered' | 'missed';
      let detail = '';
      let trace: Lemma1Result | null = null;
      let theorem: Theorem3Result | null = null;
      if (choice.id === 'perfect') {
        trace = lemma1(y, noisy.oracle);
        recovered = trace.status === 'recovered' && powMod(TOY_G, trace.index, TOY_P) === y ? trace.index : -1;
        status = recovered >= 0 ? 'recovered' : 'missed';
        detail = traceTable(trace);
      } else {
        theorem = theorem3(y, noisy.oracle, choice.epsilon, randomBelow);
        recovered = theorem.index;
        status = theorem.status;
      }
      const brute = bruteForceIndex(y);
      const agrees = status === 'recovered' && recovered % total === brute % total;
      const advantageCount = `${noisy.correct} / ${noisy.total}`;
      reductionBlock.dataset.value = String(recovered);
      reductionBlock.innerHTML = `<h3>Reduction run</h3>
        <dl class="value-list">
          <div class="value-row"><dt>Toy safe prime p, generator g</dt><dd data-field="bm-toy">${TOY_P}, ${TOY_G}</dd></div>
          <div class="value-row"><dt>Public y = g^x mod p</dt><dd data-field="bm-y">${y}</dd></div>
          <div class="value-row"><dt>Predictor right on (exact count)</dt><dd data-field="bm-oracle-correct">${advantageCount}</dd></div>
          <div class="value-row"><dt>Method</dt><dd data-field="bm-method">${choice.id === 'perfect' ? 'Lemma 1: one predictor call per root' : 'Theorem 3: segment guesses, Lemma 2 majority votes'}</dd></div>
          ${theorem ? `<div class="value-row"><dt>Segments t = ⌈2/ε⌉</dt><dd data-field="bm-segments">${theorem.segments}</dd></div>
          <div class="value-row"><dt>Votes per root, trials(ε/2, 1/40)</dt><dd data-field="bm-votes">${theorem.votes}</dd></div>
          <div class="value-row"><dt>Segment guesses used</dt><dd data-field="bm-guesses">${theorem.guesses}</dd></div>` : ''}
          <div class="value-row"><dt>Predictor calls</dt><dd data-field="bm-calls">${noisy.calls()}</dd></div>
          <div class="value-row"><dt>Recovered exponent</dt><dd data-field="bm-recovered">${status === 'recovered' ? recovered : 'none verified'}</dd></div>
          <div class="value-row"><dt>Brute-force index of y</dt><dd data-field="bm-brute">${brute}</dd></div>
        </dl>
        ${detail}
        <p>Exponents are recovered in [0, p − 2]; the brute-force walk reports [1, p − 1], so p − 1 and 0 name the same exponent.</p>
        ${rawData('bm-reduction-raw', 'Reduction raw data', { p: TOY_P, g: TOY_G, y, epsilon: choice.epsilon, oracleCorrect: noisy.correct, oracleTotal: noisy.total, recovered: status === 'recovered' ? recovered : null, bruteForce: brute, bits: trace?.bits ?? theorem?.bits ?? '', segments: theorem?.segments ?? null, votes: theorem?.votes ?? null })}`;
      if (agrees) {
        setVerdict(reductionVerdict, 'pass', 'check-circle-2', 'DISCRETE LOG RECOVERED',
          'g to the recovered exponent reproduces y, and brute force finds the same exponent. The inverter used only the predictor, never x.');
      } else if (status === 'recovered') {
        setVerdict(reductionVerdict, 'alarm', 'x-circle', 'WRONG INDEX', 'The reduction reported an exponent that brute force does not confirm.');
      } else {
        setVerdict(reductionVerdict, 'warning', 'shield-alert', 'THIS SAMPLE MISSED',
          'No candidate verified in this pass. The reduction is probabilistic; a miss is not evidence against the theorem.');
      }
      invertStatus.textContent = 'Fresh inversion complete.';
    } catch (error) {
      setVerdict(reductionVerdict, 'warning', 'shield-alert', 'RUN DID NOT COMPLETE', 'No reduction claim is made for this run.');
      invertStatus.textContent = error instanceof Error ? error.message : 'Inversion failed.';
    } finally {
      invertButton.disabled = false;
    }
  });
  oracleSelect.addEventListener('change', () => {
    if (!reductionBlock.dataset.value) return;
    reductionBlock.dataset.value = '';
    reductionBlock.innerHTML = '<h3>Reduction run</h3><p>Result retired: the predictor changed.</p>';
    setVerdict(reductionVerdict, 'neutral', 'circle-dot', 'RESULT RETIRED', 'Run the inversion again with the new predictor.');
  });

  // ── Act C ────────────────────────────────────────────────────────────────
  const retireGame = (reason: string): void => {
    gameRun += 1;
    gameButton.disabled = false;
    hybridButton.disabled = false;
    if (!gameBlock.dataset.value && !hybridBlock.dataset.value) return;
    gameBlock.dataset.value = '';
    hybridBlock.dataset.value = '';
    gameBlock.innerHTML = `<h3>Game ledger</h3><p>Result retired: ${escapeHtml(reason)}.</p>`;
    hybridBlock.innerHTML = '<h3>Hybrid ledger</h3><p>Result retired with the game.</p>';
    setVerdict(gameVerdict, 'neutral', 'circle-dot', 'RESULT RETIRED', 'The previous measurement belonged to other settings.');
    gameStatus.textContent = `Result retired: ${reason}.`;
  };
  constructionSelect.addEventListener('change', () => retireGame('the generator changed'));
  adversarySelect.addEventListener('change', () => retireGame('the adversary changed'));
  trialsInput.addEventListener('change', () => retireGame('the trial count changed'));

  const refuse = (error: unknown): void => {
    setVerdict(gameVerdict, 'warning', 'shield-alert', 'INPUT REFUSED', 'Nothing was run.');
    gameStatus.textContent = error instanceof Error ? error.message : 'Invalid trial count.';
  };

  gameButton.addEventListener('click', async () => {
    let trials: number;
    try { trials = readTrials(trialsInput); } catch (error) { refuse(error); return; }
    const run = ++gameRun;
    const construction = constructionSelect.value as PrgConstruction;
    const adversary = adversarySelect.value as PrgAdversaryId;
    gameButton.disabled = true;
    hybridButton.disabled = true;
    gameStatus.textContent = 'Running trials...';
    const result = await runPrgGame(construction, adversary, trials, random, pause);
    if (run !== gameRun) return;
    const estimate = estimateAdvantage(result.wins, result.trials);
    gameBlock.dataset.value = estimate.estimate.toString();
    gameBlock.innerHTML = `<h3>Game ledger</h3>
      <dl class="value-list">
        <div class="value-row"><dt>Wins</dt><dd data-field="bm-wins">${result.wins}</dd></div>
        <div class="value-row"><dt>Losses</dt><dd data-field="bm-losses">${result.losses}</dd></div>
        <div class="value-row"><dt>Trials</dt><dd data-field="bm-trials-run">${result.trials}</dd></div>
        <div class="value-row"><dt>Advantage 2·wins/trials − 1</dt><dd data-field="bm-advantage">${formatNumber(estimate.estimate)}</dd></div>
        <div class="value-row"><dt>Wilson 95% interval</dt><dd data-field="bm-interval">[${formatNumber(estimate.low)}, ${formatNumber(estimate.high)}]</dd></div>
        <div class="value-row"><dt>Said "generator" in the generator world</dt><dd data-field="bm-said-real">${result.saidGenerator[1]} / ${result.worlds[1]}</dd></div>
        <div class="value-row"><dt>Said "generator" in the uniform world</dt><dd data-field="bm-said-uniform">${result.saidGenerator[0]} / ${result.worlds[0]}</dd></div>
      </dl>`;
    if (estimate.low > 0 || estimate.high < 0) {
      setVerdict(gameVerdict, 'alarm', 'shield-alert', `BROKEN: ADVANTAGE ${formatNumber(estimate.estimate)} · 95% CI [${formatNumber(estimate.low)}, ${formatNumber(estimate.high)}]`,
        estimate.high < 0 ? 'A negative edge is an edge too: answering the opposite wins.' : 'This named adversary found a repeatable pattern in the output.');
    } else {
      setVerdict(gameVerdict, 'neutral', 'circle-dot', 'NO ADVANTAGE FOUND BY THESE ADVERSARIES',
        'An interval crossing zero says this run found no edge. It does not establish that the generator is pseudorandom.');
    }
    gameStatus.textContent = `Fresh game: ${result.trials} trials.`;
    gameButton.disabled = false;
    hybridButton.disabled = false;
  });

  hybridButton.addEventListener('click', async () => {
    let trials: number;
    try { trials = readTrials(trialsInput); } catch (error) { refuse(error); return; }
    const run = ++gameRun;
    const construction = constructionSelect.value as PrgConstruction;
    const adversary = adversarySelect.value as PrgAdversaryId;
    gameButton.disabled = true;
    hybridButton.disabled = true;
    gameStatus.textContent = 'Sampling every hybrid...';
    const ledger = await runHybridLedger(construction, adversary, trials, random, pause);
    if (run !== gameRun) return;
    const m = PRG_OUTPUT_BITS;
    const share = (count: number): string => formatNumber(count / trials);
    const rows = ledger.ones.map((count, j) => `<tr data-hybrid="${j}"><td>H<sub>${j}</sub></td><td>${j} real, ${m - j} uniform</td><td data-field="count">${count} / ${trials}</td><td>${share(count)}</td><td>${j === 0 ? '—' : formatNumber((count - ledger.ones[j - 1]!) / trials)}</td></tr>`).join('');
    const total = (ledger.ones[m]! - ledger.ones[0]!) / trials;
    const hop = (ledger.ones[ledger.bestHop + 1]! - ledger.ones[ledger.bestHop]!) / trials;
    const predictor = estimateAdvantage(ledger.predictorCorrect, trials);
    hybridBlock.dataset.value = String(ledger.bestHop);
    hybridBlock.innerHTML = `<h3>Hybrid ledger</h3>
      <div class="table-scroll" role="region" aria-label="Hybrid distinguisher rates" tabindex="0"><table class="bm-table">
        <thead><tr><th>Hybrid</th><th>First bits</th><th>Said "generator"</th><th>Rate</th><th>Gap from previous</th></tr></thead><tbody>${rows}</tbody>
      </table></div>
      <dl class="value-list">
        <div class="value-row"><dt>End-to-end gap H${m} − H0</dt><dd data-field="bm-total-gap">${formatNumber(total)}</dd></div>
        <div class="value-row"><dt>Largest hop</dt><dd data-field="bm-best-hop">H${ledger.bestHop} → H${ledger.bestHop + 1}, gap ${formatNumber(hop)}</dd></div>
        <div class="value-row"><dt>Predictor for bit ${ledger.bestHop + 1} from the ${ledger.bestHop} before it</dt><dd data-field="bm-predictor">${ledger.predictorCorrect} / ${trials} right</dd></div>
        <div class="value-row"><dt>Yao's forecast 1/2 + gap</dt><dd data-field="bm-forecast">${formatNumber(0.5 + hop)}</dd></div>
        <div class="value-row"><dt>Predictor success, Wilson 95%</dt><dd data-field="bm-predictor-interval">[${formatNumber((predictor.low + 1) / 2)}, ${formatNumber((predictor.high + 1) / 2)}]</dd></div>
      </dl>
      <p>The gaps add up to the end-to-end gap exactly, so some hop carries at least 1/${m} of it. The predictor picks a bit c, hands the adversary the real prefix, then c, then coin flips, and keeps c only if the adversary answers "generator". Measured on fresh output, it is right with probability 1/2 plus that hop's gap.</p>`;
    gameStatus.textContent = `Fresh hybrid ledger: ${trials} samples per hybrid.`;
    gameButton.disabled = false;
    hybridButton.disabled = false;
  });

  // ── Act D ────────────────────────────────────────────────────────────────
  parityButton.addEventListener('click', async () => {
    parityButton.disabled = true;
    parityStatus.textContent = 'Drawing exponents...';
    const samples: ParitySample[] = [];
    for (let index = 0; index < PARITY_SAMPLES; index += 1) {
      samples.push(paritySample(random));
      if (index % 4 === 3) await pause();
    }
    const ones = samples.filter((sample) => sample.lsb === 1).length;
    const correct = samples.filter((sample) => sample.predictedLsb === sample.lsb).length;
    const jacobiAgree = samples.filter((sample) => sample.jacobi === sample.euler).length;
    const halfGuess = samples.filter((sample) => (sample.euler === 1 ? 1 : 0) === sample.half).length;
    const frequency = estimateAdvantage(ones, PARITY_SAMPLES);
    const rows = samples.map((sample) => `<tr><td>${shortHex(sample.x)}</td><td>${shortHex(sample.y)}</td><td>${sample.euler === 1 ? 'square' : 'non-square'}</td><td>${sample.predictedLsb}</td><td>${sample.lsb}</td></tr>`).join('');
    parityBlock.dataset.value = String(correct);
    parityBlock.innerHTML = `<h3>Parity from the image</h3>
      <dl class="value-list">
        <div class="value-row"><dt>Odd exponents in [1, p − 1]</dt><dd data-field="bm-odd-exact">(p − 1)/2 of p − 1: exactly half</dd></div>
        <div class="value-row"><dt>Frequency test: odd x drawn</dt><dd data-field="bm-odd-count">${ones} / ${PARITY_SAMPLES}</dd></div>
        <div class="value-row"><dt>Share of ones, Wilson 95%</dt><dd data-field="bm-odd-interval">[${formatNumber((frequency.low + 1) / 2)}, ${formatNumber((frequency.high + 1) / 2)}]</dd></div>
        <div class="value-row"><dt>Euler predictor right</dt><dd data-field="bm-parity-correct">${correct} / ${PARITY_SAMPLES}</dd></div>
        <div class="value-row"><dt>Jacobi symbol agrees with Euler</dt><dd data-field="bm-jacobi">${jacobiAgree} / ${PARITY_SAMPLES}</dd></div>
        <div class="value-row"><dt>Same test used to guess B</dt><dd data-field="bm-half-guess">${halfGuess} / ${PARITY_SAMPLES} right</dd></div>
      </dl>
      <div class="table-scroll" role="region" aria-label="Parity samples" tabindex="0"><table class="bm-table">
        <thead><tr><th>x (secret)</th><th>y = 11^x mod p</th><th>Euler on y</th><th>Predicted parity</th><th>Parity of x</th></tr></thead><tbody>${rows}</tbody>
      </table></div>
      ${rawData('bm-parity-raw', 'Parity raw data', samples.map((sample) => ({ x: sample.x, y: sample.y, lsb: sample.lsb, predictedLsb: sample.predictedLsb, euler: sample.euler, jacobi: sample.jacobi, half: sample.half })))}`;
    if (correct === PARITY_SAMPLES) {
      setVerdict(parityVerdict, 'alarm', 'shield-alert', 'PARITY PREDICTED IN EVERY SAMPLE',
        'The last bit of x is not hard-core for g^x: one exponentiation of the public y gives it away, every time.');
    } else {
      setVerdict(parityVerdict, 'warning', 'shield-alert', 'PARITY PREDICTOR MISSED', 'Euler\'s criterion disagreed with the parity of x on at least one sample.');
    }
    parityStatus.textContent = `Fresh parity samples: ${PARITY_SAMPLES} exponents.`;
    parityButton.disabled = false;
  });
}


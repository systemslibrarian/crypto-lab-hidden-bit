import {
  MAX_GAP_HALF_WIDTH,
  MAX_REDUCTION_TRIALS,
  MIN_REDUCTION_TRIALS,
  runDdhReduction,
  type Interval,
  type ReductionAdversary,
  type ReductionResult,
} from '../reduction/ddh';
import { formatNumber, nextFrame, query } from './dom';
import { hydrateIcons } from './icons';

const NULL_CONTROL_NOTE =
  'Null control: this A flips its own coin and never reads the ciphertext, so its true edge is 0, and so is B’s. Any edge in these numbers is sampling noise, not a result.';

function interval(value: Interval): string {
  return `[${formatNumber(value.low)}, ${formatNumber(value.high)}]`;
}

function markup(): string {
  return `
    <div class="experiment-header">
      <div>
        <p class="section-index">REDUCTION · ELGAMAL IND-CPA FROM DDH</p>
        <h2>Put the adversary inside another algorithm</h2>
        <p>A near-zero measurement cannot establish a definition. A reduction makes the security claim: wrapper B embeds a DDH tuple into A's ElGamal challenge, so an edge for A becomes a DDH distinguishing edge for B.</p>
      </div>
      <span class="experiment-number">EXHIBIT 05 <span class="level-tag">Advanced</span></span>
    </div>
    <div class="control-deck">
      <div class="field">
        <label for="reduction-adversary">IND-CPA adversary A</label>
        <select id="reduction-adversary" data-testid="reduction-adversary">
          <option value="random">Random guess (null control)</option>
          <option value="reencrypt">Re-encrypt and compare</option>
        </select>
        <span class="field-hint">The same public-oracle strategies from exhibit 01.</span>
      </div>
      <div class="field">
        <label for="reduction-trials">Balanced trials</label>
        <input id="reduction-trials" data-testid="reduction-trials" type="number" min="${MIN_REDUCTION_TRIALS}" max="${MAX_REDUCTION_TRIALS}" step="20" value="200" inputmode="numeric" />
        <span class="field-hint">Must be even: half DDH tuples, half random tuples. A verdict usually needs about 1,500 or more.</span>
      </div>
      <div class="field">
        <label>Convention</label>
        <div class="actor-readout">Adv(B) = |Pr[B=1|DH] − Pr[B=1|random]| = Adv(A) / 2</div>
      </div>
      <div class="button-row is-vertical">
        <button id="reduction-run" class="action-btn primary" type="button"><i data-lucide="wrap-text"></i>Wrap A in B</button>
      </div>
    </div>
    <p id="reduction-status" class="retirement-note" role="status" aria-live="polite">No reduction run yet.</p>
    <div class="reduction-pipeline" role="group" aria-label="DDH reduction pipeline">
      <section class="reduction-node"><span>INPUT TO B</span><h3>(G, aG, bG, T)</h3><p>T is either abG or an independent group point. B does not know which.</p></section>
      <div class="pipeline-arrow" aria-hidden="true">→</div>
      <section class="reduction-node"><span>WRAPPER B</span><h3>(aG, Mb + T)</h3><p>B makes the tuple look exactly like an ElGamal challenge when T = abG.</p></section>
      <div class="pipeline-arrow" aria-hidden="true">→</div>
      <section class="reduction-node"><span>ADVERSARY A</span><h3>Guess b</h3><p>If A is right, B says “DDH”; otherwise B says “random.”</p></section>
    </div>
    <div class="result-grid">
      <section class="result-block">
        <h3>A inside the IND-CPA game</h3>
        <div id="reduction-a" class="metric-value" data-claim="reduction-a" data-testid="reduction-a" data-value="0">0.000</div>
        <p>Signed IND-CPA edge, 2 · wins / trials − 1, from real ristretto255 ElGamal trials. Below 0 means A was wrong more often than right.</p>
        <p id="reduction-null-note" class="null-note">${NULL_CONTROL_NOTE}</p>
      </section>
      <section class="result-block">
        <h3>B inside the DDH game</h3>
        <div id="reduction-b" class="metric-value" data-claim="reduction-b" data-testid="reduction-b" data-value="0">0.000</div>
        <p>Signed DDH edge: how often B says “DDH” on real DDH tuples, minus how often it says so on random tuples.</p>
      </section>
    </div>
    <section class="result-block reduction-compare" aria-labelledby="reduction-compare-title">
      <h3 id="reduction-compare-title">Compare B with A / 2</h3>
      <p>The identity is about true probabilities; a run only estimates them. Taking absolute values of estimates turns noise into a fake edge, so this table compares signed estimates. Without the bars the identity still holds: Pr[B=1|DH] − Pr[B=1|random] = (2 · Pr[A wins] − 1) / 2.</p>
      <div class="table-scroll" role="region" aria-label="Signed estimates and their 95% intervals" tabindex="0">
        <table class="reduction-table" data-claim="reduction-relation">
          <thead><tr><th scope="col">Quantity</th><th scope="col">Signed estimate</th><th scope="col">95% interval</th></tr></thead>
          <tbody>
            <tr><th scope="row">A · IND-CPA edge<small id="reduction-a-count" data-field="a-count">—</small></th><td id="reduction-a-row" data-field="a-estimate">—</td><td id="reduction-a-interval" data-field="a-interval">—</td></tr>
            <tr><th scope="row">B · DDH edge<small id="reduction-b-count" data-field="b-count">—</small></th><td id="reduction-b-row" data-field="b-estimate">—</td><td id="reduction-b-interval" data-field="b-interval">—</td></tr>
            <tr><th scope="row">A / 2</th><td><span id="reduction-expected" data-testid="reduction-expected" data-field="expected-estimate">—</span></td><td id="reduction-expected-interval" data-field="expected-interval">—</td></tr>
            <tr><th scope="row">Gap B − A / 2</th><td id="reduction-gap" data-field="gap-estimate">—</td><td id="reduction-gap-interval" data-field="gap-interval">—</td></tr>
          </tbody>
        </table>
      </div>
    </section>
    <div id="reduction-verdict" class="verdict" data-verdict="reduction" data-tone="neutral" role="status" aria-live="polite">
      <i data-lucide="circle-dot"></i><div><strong>READY</strong><p>Run B to compare its measured DDH edge with half of A's measured IND-CPA edge.</p></div>
    </div>
    <details class="guard-rails">
      <summary>What the reduction does and does not claim</summary>
      <div class="guard-grid">
        <p title="A DDH tuple becomes an ElGamal-shaped challenge without revealing which distribution it came from."><strong>Black-box use:</strong> B calls A through the same public interface.</p>
        <p title="Each interval is a Wilson 95% interval; the gap interval joins the A and B intervals end to end, so it is cautious."><strong>When a run gives a verdict:</strong> only if the gap interval reaches no more than one tenth on each side of its middle. Wider than that, the page says the run is too small to tell. If the gap interval leaves out 0, the page raises an alarm.</p>
        <p title="The implication is conditional on DDH hardness in the chosen group."><strong>Not absolute safety:</strong> the reduction transfers an attack; it does not measure every adversary.</p>
      </div>
    </details>
  `;
}

function verdictMarkup(result: ReductionResult): { tone: string; html: string } {
  const limit = `±${formatNumber(MAX_GAP_HALF_WIDTH)}`;
  const reach = `±${formatNumber(result.gapHalfWidth)}`;
  const gapText = `The gap B − A / 2 is ${formatNumber(result.gap)}, with interval ${interval(result.gapInterval)}`;
  const nullLine = result.nullControl
    ? '<p class="null-note">Null control: A guesses at random, so its true edge is 0 and so is B’s. These estimates show sampling noise only.</p>'
    : '';
  if (result.verdict === 'outside') {
    return {
      tone: 'alarm',
      html: `<i data-lucide="shield-alert"></i><div><strong>RELATION OUTSIDE THE DISPLAYED INTERVAL</strong><p>${gapText}. That interval leaves out 0, so B’s edge does not match A / 2 in this run. Repeat with more trials; if it keeps happening, the embedding or the accounting has a defect.</p>${nullLine}</div>`,
    };
  }
  if (result.verdict === 'too-small') {
    const advice = result.suggestedTrials <= MAX_REDUCTION_TRIALS
      ? `Try about ${result.suggestedTrials.toLocaleString('en-US')} trials or more.`
      : `Even ${MAX_REDUCTION_TRIALS.toLocaleString('en-US')} trials, the most this page runs, may not be enough here.`;
    return {
      tone: 'neutral',
      html: `<i data-lucide="circle-dot"></i><div><strong>THIS RUN IS TOO SMALL TO TELL</strong><p>${gapText}. It reaches ${reach} around its middle, and a verdict needs ${limit} or less. At this size a match and a mismatch look the same. ${advice}</p>${nullLine}</div>`,
    };
  }
  const aShowedNoEdge = result.aInterval.low <= 0 && result.aInterval.high >= 0;
  const factorLine = aShowedNoEdge
    ? '<p>A showed no edge in this run (its interval contains 0), so this cannot test the factor 1/2 itself. It shows that B added no edge of its own; the factor comes from the proof.</p>'
    : '';
  return {
    tone: 'pass',
    html: `<i data-lucide="check-circle-2"></i><div><strong>B AGREES WITH A / 2 IN THIS RUN</strong><p>${gapText}. It contains 0 and reaches only ${reach} around its middle (a verdict needs ${limit} or less), so a real mismatch of about twice that size would very likely have shown up.</p>${factorLine}${nullLine}</div>`,
  };
}

export function initReduction(): void {
  const panel = query<HTMLElement>('#panel-reduction');
  panel.innerHTML = markup();
  hydrateIcons(panel);
  const adversary = query<HTMLSelectElement>('#reduction-adversary', panel);
  const trials = query<HTMLInputElement>('#reduction-trials', panel);
  const run = query<HTMLButtonElement>('#reduction-run', panel);
  const status = query<HTMLElement>('#reduction-status', panel);
  const nullNote = query<HTMLElement>('#reduction-null-note', panel);
  const tableCells = [
    'reduction-a-count', 'reduction-a-row', 'reduction-a-interval',
    'reduction-b-count', 'reduction-b-row', 'reduction-b-interval',
    'reduction-expected-interval', 'reduction-gap', 'reduction-gap-interval',
  ];
  let resultConfig = '';

  // The null control is labelled as soon as it is chosen, not only after a run.
  const labelNullControl = (): void => { nullNote.hidden = adversary.value !== 'random'; };
  labelNullControl();

  const config = (): string => `${adversary.value}|${trials.value}`;
  const retireIfChanged = (): void => {
    if (!resultConfig || resultConfig === config()) return;
    resultConfig = '';
    for (const id of ['reduction-a', 'reduction-b']) {
      const value = query<HTMLElement>(`#${id}`, panel);
      value.textContent = '0.000';
      value.dataset.value = '0';
    }
    query<HTMLElement>('#reduction-expected', panel).textContent = '—';
    for (const id of tableCells) query<HTMLElement>(`#${id}`, panel).textContent = '—';
    const verdict = query<HTMLElement>('#reduction-verdict', panel);
    verdict.dataset.tone = 'neutral';
    verdict.innerHTML = '<i data-lucide="circle-dot"></i><div><strong>RESULT RETIRED</strong><p>Run B around the new configuration before comparing factors.</p></div>';
    status.dataset.active = 'true';
    status.textContent = 'Previous reduction result retired because an experiment input changed.';
    hydrateIcons(verdict);
  };

  adversary.addEventListener('change', () => { labelNullControl(); retireIfChanged(); });
  trials.addEventListener('change', retireIfChanged);

  run.addEventListener('click', async () => {
    const count = Number(trials.value);
    if (!Number.isInteger(count) || count < MIN_REDUCTION_TRIALS || count > MAX_REDUCTION_TRIALS || count % 2 !== 0) {
      status.dataset.active = 'true';
      status.textContent = 'Refused: trials must be an even integer from 20 through 5,000.';
      return;
    }
    run.disabled = true;
    status.dataset.active = 'false';
    status.textContent = 'Embedding DDH tuples and running A inside B...';
    await nextFrame();
    try {
      const result = await runDdhReduction(count, adversary.value as ReductionAdversary);
      const a = query<HTMLElement>('#reduction-a', panel);
      const b = query<HTMLElement>('#reduction-b', panel);
      a.textContent = formatNumber(result.aAdvantage);
      a.dataset.value = String(result.aAdvantage);
      b.textContent = formatNumber(result.bAdvantage);
      b.dataset.value = String(result.bAdvantage);
      query<HTMLElement>('#reduction-a-count', panel).textContent = `${result.aWins} of ${result.trials} guesses right`;
      query<HTMLElement>('#reduction-a-row', panel).textContent = formatNumber(result.aAdvantage);
      query<HTMLElement>('#reduction-a-interval', panel).textContent = interval(result.aInterval);
      query<HTMLElement>('#reduction-b-count', panel).textContent = `said DDH on ${result.dhSaysDh} of ${result.perWorld} DH tuples and ${result.randomSaysDh} of ${result.perWorld} random tuples`;
      query<HTMLElement>('#reduction-b-row', panel).textContent = formatNumber(result.bAdvantage);
      query<HTMLElement>('#reduction-b-interval', panel).textContent = interval(result.bInterval);
      query<HTMLElement>('#reduction-expected', panel).textContent = formatNumber(result.expectedB);
      query<HTMLElement>('#reduction-expected-interval', panel).textContent = interval(result.expectedBInterval);
      query<HTMLElement>('#reduction-gap', panel).textContent = formatNumber(result.gap);
      query<HTMLElement>('#reduction-gap-interval', panel).textContent = interval(result.gapInterval);
      const verdict = query<HTMLElement>('#reduction-verdict', panel);
      const judged = verdictMarkup(result);
      verdict.dataset.tone = judged.tone;
      verdict.innerHTML = judged.html;
      status.textContent = `Fresh reduction run: ${count.toLocaleString()} IND-CPA trials and ${count.toLocaleString()} balanced DDH samples.`;
      resultConfig = config();
      hydrateIcons(verdict);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unknown reduction failure';
      status.dataset.active = 'true';
      status.textContent = `Reduction aborted: ${message}`;
    } finally {
      run.disabled = false;
    }
  });
}

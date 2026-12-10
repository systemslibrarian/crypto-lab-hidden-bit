import { escapeHtml } from '../ui/dom';
import type { StudentExercise } from './types';

/**
 * Printable pencil-and-paper worksheets, built from the same exercise cards
 * the lab shows (so a worksheet can never describe a different game than the
 * page runs). Two versions from one source: the student version leaves space
 * to work; the instructor version adds each worked solution.
 */
export interface WorksheetOptions<T = unknown> {
  readonly lab: string;
  readonly labHref: string;
  readonly title: string;
  readonly instructor: boolean;
  readonly exercises: readonly StudentExercise<T>[];
  /** Short reference shown before each label, e.g. H1 or A6. */
  readonly refOf: (exercise: StudentExercise<T>) => string;
  readonly credits: readonly { readonly text: string; readonly href?: string }[];
  readonly kitHref: string;
  readonly otherVersionHref: string;
}

const PLAN = [
  'In class, on paper: read the construction, find the property only the real scheme has (or the forgery it allows), and predict the advantage or success probability before any code is written.',
  'At home: write the attack in Python (or JavaScript) in the lab, or with the take-home Python kit, and compare the measured value with your prediction.',
  'Back in class: open your program on the classroom computer with its “Share my solution” link and demonstrate it.',
];

const DOI_PREFIX = 'https://doi.org/';

/** A link as the worksheet prints it: on paper the DOI itself has to be visible. */
function linkItem(link: { readonly href: string; readonly label: string }): string {
  const doi = link.href.startsWith(DOI_PREFIX) ? link.href.slice(DOI_PREFIX.length) : '';
  return `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a>${doi ? ` <span class="ws-doi">doi:${escapeHtml(doi)}</span>` : ''}</li>`;
}

export function renderWorksheet<T>(root: HTMLElement, options: WorksheetOptions<T>): void {
  const block = (exercise: StudentExercise<T>): string => {
    const card = exercise.card;
    const worked = exercise.worked;
    const ref = options.refOf(exercise);
    return `<article class="ws-exercise" id="ws-${escapeHtml(exercise.id)}" aria-labelledby="ws-${escapeHtml(exercise.id)}-title">
      <h2 id="ws-${escapeHtml(exercise.id)}-title">${escapeHtml(exercise.label)}</h2>
      <p class="ws-description">${escapeHtml(exercise.description)}</p>
      ${card?.diagram ? `<figure class="ws-diagram">${card.diagram}</figure>` : ''}
      <dl class="ws-facts">
        ${card ? `<div><dt>Construction</dt><dd>${escapeHtml(card.construction)}</dd></div>
        <div><dt>Game</dt><dd>${escapeHtml(card.game)}</dd></div>
        <div><dt>Query budget</dt><dd>${escapeHtml(card.budget)}</dd></div>` : ''}
        <div><dt>Oracle interface</dt><dd>${escapeHtml(exercise.inputHint)}</dd></div>
      </dl>
      ${(card?.notes ?? []).map((note) => `<p class="ws-note">${escapeHtml(note)}</p>`).join('')}
      ${card?.links?.length ? `<ul class="ws-links" aria-label="Links for ${escapeHtml(ref)}">${card.links.map(linkItem).join('')}</ul>` : ''}
      ${options.instructor && worked ? `<section class="ws-solution" aria-label="Solution to ${escapeHtml(ref)}">
        <h3>Solution: ${escapeHtml(worked.title)}</h3>
        <p><strong>Stated value.</strong> ${escapeHtml(worked.prediction)}</p>
        <p>${escapeHtml(worked.explanation)}</p>
        ${worked.pythonSource ? `<pre class="ws-code" role="region" tabindex="0" aria-label="Python solution to ${escapeHtml(ref)}"><code>${escapeHtml(worked.pythonSource)}</code></pre>` : ''}
        <details class="ws-js"><summary>The same attack in JavaScript</summary><pre class="ws-code" role="region" tabindex="0" aria-label="JavaScript solution to ${escapeHtml(ref)}"><code>${escapeHtml(worked.source)}</code></pre></details>
      </section>` : `<section class="ws-work" aria-label="Your work on ${escapeHtml(ref)}">
        <p><strong>1. The property you will test, or the forgery you will build:</strong></p><div class="ws-lines" aria-hidden="true"></div>
        <p><strong>2. Its probability in each world (or of acceptance):</strong></p><div class="ws-lines short" aria-hidden="true"></div>
        <p><strong>3. Your predicted ${exercise.metric.kind === 'distinguishing' ? 'advantage 2p − 1' : 'success probability'}:</strong> ______________</p>
      </section>`}
      ${card?.credit ? `<p class="ws-credit">${escapeHtml(card.credit)}</p>` : ''}
    </article>`;
  };
  const reading = [...new Map(options.exercises
    .flatMap((exercise) => exercise.card?.links ?? [])
    .filter((link) => link.href.startsWith(DOI_PREFIX))
    .map((link) => [link.href, link] as const)).values()];
  root.innerHTML = `
    <header class="ws-header">
      <p class="ws-kicker">${escapeHtml(options.lab)} · ${options.instructor ? 'INSTRUCTOR VERSION, WITH SOLUTIONS' : 'STUDENT WORKSHEET'}</p>
      <h1>${escapeHtml(options.title)}</h1>
      ${options.credits.map((line) => `<p class="ws-credit-line">${line.href ? `<a href="${escapeHtml(line.href)}">${escapeHtml(line.text)}</a>` : escapeHtml(line.text)}</p>`).join('')}
      <nav class="ws-nav" aria-label="Worksheet links">
        <button type="button" class="ws-print" id="ws-print">Print this worksheet</button>
        <a href="${escapeHtml(options.otherVersionHref)}">${options.instructor ? 'Student version (no solutions)' : 'Instructor version (with solutions)'}</a>
        <a href="${escapeHtml(options.labHref)}">Open the lab</a>
        <a href="${escapeHtml(options.kitHref)}">Take-home Python kit (zip)</a>
      </nav>
      <section class="ws-plan" aria-labelledby="ws-plan-title">
        <h2 id="ws-plan-title">How these exercises are meant to run</h2>
        <ol>${PLAN.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
        ${options.instructor ? '<p>The solutions are public: the exercises are for practice and participation, not graded assessment.</p>' : '<p>Name: ________________________________ &nbsp; Date: ______________</p>'}
      </section>
      <nav class="ws-toc" aria-label="Exercises"><ul>${options.exercises.map((exercise) => `<li><a href="#ws-${escapeHtml(exercise.id)}">${escapeHtml(exercise.label)}</a></li>`).join('')}</ul></nav>
    </header>
    <main>${options.exercises.map(block).join('')}${reading.length ? `
      <section class="ws-reading" aria-labelledby="ws-reading-title">
        <h2 id="ws-reading-title">Further reading</h2>
        <p>The papers the exercises above point to, in the order they first appear.</p>
        <ul class="ws-links">${reading.map(linkItem).join('')}</ul>
      </section>` : ''}</main>`;
  root.querySelector('#ws-print')?.addEventListener('click', () => window.print());
}

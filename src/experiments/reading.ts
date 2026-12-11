import type { StudentExerciseCard } from './types';
import { CHALLENGE_RELEASE } from './release';

export interface ReadingPaper {
  readonly doi?: string;
  readonly url?: string;
  readonly cite: string;
  readonly short: string;
  readonly library: string;
  readonly checkedUtc: string;
}
export interface ReadingData {
  readonly papers: Readonly<Record<string, ReadingPaper>>;
  readonly exhibits: Readonly<Record<string, readonly { readonly paper: string; readonly why: string }[]>>;
  readonly labels: Readonly<Record<string, string>>;
}

const escape = (value: string): string => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const href = (paper: ReadingPaper): string => paper.doi ? `https://doi.org/${paper.doi}` : paper.url!;

/** Card prose omits numeric DOI text in measurement-audited regions. */
export function withReadingNotes(data: ReadingData, id: string, card: StudentExerciseCard): StudentExerciseCard {
  const entries = data.exhibits[id] ?? [];
  return {
    ...card,
    notes: [...(card.notes ?? []), ...entries.map(({ paper, why }) => `Read: ${data.papers[paper]!.cite}. ${why}`)],
    links: [...(card.links ?? []), ...entries.map(({ paper }) => ({ href: href(data.papers[paper]!), label: `${data.papers[paper]!.short}, ${data.papers[paper]!.doi ? 'via its DOI' : 'official source (no DOI)'}` }))],
  };
}

/** The order is explicit and data-owned; worksheets can request first-use order. */
export function readingEntries(data: ReadingData, exhibitOrder?: readonly string[]): { paper: ReadingPaper; exhibits: string[]; notes: string[] }[] {
  const ids = exhibitOrder ?? Object.keys(data.exhibits);
  const keys = exhibitOrder ? [...new Set(ids.flatMap((id) => (data.exhibits[id] ?? []).map((entry) => entry.paper)))] : Object.keys(data.papers);
  return keys.flatMap((key) => {
    const exhibits = ids.filter((id) => data.exhibits[id]?.some((entry) => entry.paper === key));
    if (!exhibits.length) return [];
    return [{ paper: data.papers[key]!, exhibits: exhibits.map((id) => data.labels[id] ?? id), notes: exhibits.flatMap((id) => data.exhibits[id]!.filter((entry) => entry.paper === key).map((entry) => `${data.labels[id] ?? id}: ${entry.why}`)) }];
  });
}

export function renderReadingSection(data: ReadingData, options: { readonly worksheet?: boolean; readonly exhibitOrder?: readonly string[] } = {}): string {
  const worksheet = options.worksheet === true;
  const items = readingEntries(data, options.exhibitOrder).map(({ paper, exhibits, notes }) => `<li data-paper-id="${escape(paper.library)}"><span class="reading-refs">${escape(exhibits.join(', '))}</span> ${escape(paper.cite)}. <a href="${escape(href(paper))}"${worksheet ? ' class="ws-doi"' : ''}>${paper.doi ? `doi:${escape(paper.doi)}` : 'Official source (no DOI)'}</a><p class="reading-why">${escape(notes.join(' '))}</p></li>`).join('');
  return `<h2 id="${worksheet ? 'ws-reading-title' : 'lecture-reading-title'}">Further reading</h2><p>These sources support the named exercises; each note identifies what to look for.</p><ul class="${worksheet ? 'ws-links' : 'reading-list'}" data-component-release="${escape(CHALLENGE_RELEASE)}">${items}</ul>`;
}

export function readingMarkdown(data: ReadingData): string {
  return readingEntries(data).map(({ paper, exhibits, notes }) => `- **${exhibits.join(', ')}.** ${paper.cite}. [${paper.doi ? `doi:${paper.doi}` : 'Official source (no DOI)'}](${href(paper)}) — ${notes.join(' ')} (Catalog ${paper.library}; Crossref checked ${paper.checkedUtc.slice(0, 10)}.)`).join('\n') + '\n';
}

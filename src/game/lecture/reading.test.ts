import { describe, expect, it } from 'vitest';
import { LECTURE_DEFINITIONS, lectureExercises } from './exercises';
import { PAPERS, READING } from './reading';
import { READING_DATA } from './reading';
import { readingMarkdown } from '../../experiments/reading';
import { readFileSync } from 'node:fs';
import records from '../../reading.json';
import verification from '../../../docs/doi-verification.json';

/** The papers that open the list for the exhibits. No Challenge exercise reads them, so no card or worksheet lists them. */
const EXHIBIT_PAPERS = [
  { label: 'Exhibit 01', catalogId: 'CL18657', doi: '10.1016/0022-0000(84)90070-9' },
  { label: 'Exhibit 01, Challenge H9', catalogId: 'CL10588', doi: '10.1145/996943.996945' },
  { label: 'Exhibit 02', catalogId: 'CL13813', doi: '10.1007/bfb0055716' },
  { label: 'Exhibit 07, Exhibit 10', catalogId: 'CL10298', doi: '10.1145/73007.73010' },
  { label: 'Exhibit 10', catalogId: 'CL31212', doi: '10.1137/0213053' },
  // Yao (FOCS 1982) has no copy in the Master Catalog; docs/doi-verification.json says so.
  { label: 'Exhibit 10', catalogId: undefined, doi: '10.1109/SFCS.1982.45' },
] as const;
/** The OpenAlex check date of each exhibit paper: the first three on 24 Dec 2026, the Exhibit 10 additions on 1 Jan 2027. */
const EXHIBIT_CHECKED = ['2026-12-24', '2026-12-24', '2026-12-24', '2027-01-01', '2027-01-01', '2027-01-01'] as const;
/** The rest of the list: the papers the Challenge exercises read. */
const exerciseRecords = records.slice(EXHIBIT_PAPERS.length);

describe('lecture reading list', () => {
  const ids = new Set(LECTURE_DEFINITIONS.map((definition) => definition.id));

  it('names only exercises that exist', () => {
    for (const id of Object.keys(READING)) expect(ids.has(id), id).toBe(true);
  });

  it('pins every DOI that was checked against Crossref on 10 Dec 2026', () => {
    expect(Object.fromEntries(Object.entries(PAPERS).map(([key, paper]) => [key, paper.doi]))).toEqual({
      bdjr: '10.1109/SFCS.1997.646128',
      lubyRackoff: '10.1137/0217022',
      bht: '10.1145/2976749.2978390',
      brs: '10.1007/3-540-45708-9_21',
      jutla: '10.1007/3-540-44987-6_32',
    });
    for (const paper of Object.values(PAPERS)) expect(paper.library).toMatch(/^(CL\d+|EP\d{4}-\d{4})$/);
    for (const paper of Object.values(PAPERS)) expect(paper.checkedUtc).toBe('2026-12-10');
    // The time of each Crossref lookup is kept in docs/doi-verification.json, one record per listed DOI.
    expect(verification.records.map((record) => record.doi)).toEqual(records.map((record) => record.doi));
    const crossrefRecords = verification.records.slice(EXHIBIT_PAPERS.length);
    expect(crossrefRecords.map((record) => record.doi).sort()).toEqual(Object.values(PAPERS).map((paper) => paper.doi).sort());
    for (const record of crossrefRecords) expect(record.crossrefCheckedAt).toMatch(/^2026-12-10T/);
  });

  it('opens with the exhibit papers, each checked against OpenAlex on its recorded date', () => {
    expect(records).toHaveLength(11);
    const added = records.slice(0, EXHIBIT_PAPERS.length);
    expect(added.map((record) => ({ label: record.label, catalogId: 'catalogId' in record ? record.catalogId : undefined, doi: record.doi }))).toEqual(EXHIBIT_PAPERS);
    const page = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
    for (const [index, record] of added.entries()) {
      expect(record.checkedUtc).toBe(EXHIBIT_CHECKED[index]);
      for (const name of record.label.split(', ')) {
        // Each label is a numbered exhibit on the page's strip or an exercise, and the note opens by naming it.
        const exhibit = /^Exhibit (\d\d)$/.exec(name)?.[1];
        const exercise = name.replace(/^Challenge /, '');
        if (exhibit) expect(page).toContain(`<span class="exhibit-strip-num" aria-hidden="true">${exhibit}</span>`);
        else expect(LECTURE_DEFINITIONS.map((definition) => definition.ref)).toContain(exercise);
        expect(record.note.split(': ')[0]!.split(', ')).toContain(exercise);
      }
    }
    for (const [index, record] of verification.records.slice(0, EXHIBIT_PAPERS.length).entries()) {
      expect(record.metadataSource).toBe(`https://api.openalex.org/works/doi:${record.doi}`);
      expect(record.checkedUtc).toBe(EXHIBIT_CHECKED[index]);
    }
  });

  it('generates the README and page lists from the same verified data', () => {
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    const page = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
    const between = (text: string): string => text.split('<!-- BEGIN GENERATED FURTHER READING -->')[1]!.split('<!-- END GENERATED FURTHER READING -->')[0]!;
    const rows = between(readme).split('\n').filter((line) => line.startsWith('- '));
    expect(rows).toEqual(records.map((record) => `- **${record.label}.** ${record.citation} [doi:${record.doi}](https://doi.org/${record.doi}). ${record.note}`));
    const items = [...between(page).matchAll(/<li>(.*)<\/li>/g)].map((match) => match[1]!.replace(/<[^>]+>/g, ''));
    // The page holds HTML, so the characters the generator escapes stand escaped there.
    const escaped = (text: string): string => text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
    expect(items).toEqual(records.map((record) => escaped(`${record.label}. ${record.citation} doi:${record.doi}. ${record.note}`)));
  });

  it('gives the exercise papers the same labels, notes and order as the cards and worksheets', () => {
    // readingMarkdown is the shared package's own rendering of READING_DATA: one row per paper.
    expect(readingMarkdown(READING_DATA).trimEnd().split('\n')).toEqual(exerciseRecords.map((record) =>
      `- **${record.label.replace(/^Challenge /, '')}.** ${record.citation} [doi:${record.doi}](https://doi.org/${record.doi}) — ${record.note} (Catalog ${record.catalogId}; Crossref checked ${record.checkedUtc}.)`));
  });

  it('adds one note and one DOI link per paper, and keeps the DOI out of the note text', () => {
    const exercises = lectureExercises();
    for (const [id, entries] of Object.entries(READING)) {
      const card = exercises.find((exercise) => exercise.id === id)!.card!;
      for (const { paper } of entries) {
        expect(card.links).toContainEqual(expect.objectContaining({ href: `https://doi.org/${PAPERS[paper].doi}` }));
        const note = card.notes!.find((line) => line.startsWith(`Read: ${PAPERS[paper].cite}.`));
        expect(note, `${id} ${paper}`).toBeDefined();
        // The card sits in the audited result region: no decimal fraction in its prose.
        expect(note!).not.toMatch(/\d+\.\d+/);
      }
    }
  });
});

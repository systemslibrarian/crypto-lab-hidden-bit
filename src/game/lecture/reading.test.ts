import { describe, expect, it } from 'vitest';
import { LECTURE_DEFINITIONS, lectureExercises } from './exercises';
import { PAPERS, READING } from './reading';
import { READING_DATA } from './reading';
import { readingMarkdown } from '../../experiments/reading';
import { readFileSync } from 'node:fs';
import records from '../../reading.json';
import verification from '../../../docs/doi-verification.json';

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
    for (const record of verification.records) expect(record.crossrefCheckedAt).toMatch(/^2026-12-10T/);
  });

  it('generates the README and page lists from the same verified data', () => {
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    const page = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
    const between = (text: string): string => text.split('<!-- BEGIN GENERATED FURTHER READING -->')[1]!.split('<!-- END GENERATED FURTHER READING -->')[0]!;
    const rows = between(readme).split('\n').filter((line) => line.startsWith('- '));
    expect(rows).toEqual(records.map((record) => `- **${record.label}.** ${record.citation} [doi:${record.doi}](https://doi.org/${record.doi}). ${record.note}`));
    const items = [...between(page).matchAll(/<li>(.*)<\/li>/g)].map((match) => match[1]!.replace(/<[^>]+>/g, ''));
    expect(items).toEqual(records.map((record) => `${record.label}. ${record.citation} doi:${record.doi}. ${record.note}`));
  });

  it('gives the list the same labels, notes and order as the cards and worksheets', () => {
    // readingMarkdown is the shared package's own rendering of READING_DATA: one row per paper.
    expect(readingMarkdown(READING_DATA).trimEnd().split('\n')).toEqual(records.map((record) =>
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

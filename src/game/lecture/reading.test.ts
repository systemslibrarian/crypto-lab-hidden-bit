import { describe, expect, it } from 'vitest';
import { LECTURE_DEFINITIONS, lectureExercises } from './exercises';
import { PAPERS, READING } from './reading';
import { READING_DATA } from './reading';
import { readingMarkdown } from '../../experiments/reading';
import { readFileSync } from 'node:fs';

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
    for (const paper of Object.values(PAPERS)) expect(paper.checkedUtc).toMatch(/^2026-12-10T/);
  });

  it('generates the README list from the same verified data module', () => {
    const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    expect(readme).toContain(readingMarkdown(READING_DATA));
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

import records from '../../reading.json';
import data from './reading-data.json';
import { withReadingNotes, type ReadingData, type ReadingPaper } from '../../experiments/reading';
import type { StudentExerciseCard } from '../../experiments/types';

/**
 * Citation, DOI, catalog id and check date live only in src/reading.json, the list that
 * scripts/reading-sync.mjs writes into the page and the README. reading-data.json adds what the
 * Challenge cards and the worksheets need beside it: a short name per paper, and which exercise
 * reads which paper for what.
 */
export type PaperKey = keyof typeof data.papers;

const paperFor = ({ doi, short }: { readonly doi: string; readonly short: string }): ReadingPaper & { readonly doi: string } => {
  const record = records.find((candidate) => candidate.doi === doi);
  if (!record) throw new Error(`No entry in src/reading.json for ${doi}`);
  // Every paper an exercise reads has a Master Catalog copy; only an exhibit paper may lack one.
  if (!('catalogId' in record) || !record.catalogId) throw new Error(`No catalog id in src/reading.json for ${doi}`);
  // The shared renderers add the full stop after a citation themselves.
  return { doi: record.doi, cite: record.citation.replace(/\.$/, ''), short, library: record.catalogId, checkedUtc: record.checkedUtc };
};

export const PAPERS = Object.fromEntries(
  Object.entries(data.papers).map(([key, paper]) => [key, paperFor(paper)]),
) as Readonly<Record<PaperKey, ReturnType<typeof paperFor>>>;
export const READING_DATA: ReadingData = { papers: PAPERS, exhibits: data.exhibits, labels: data.labels };
export const READING = data.exhibits as Readonly<Record<string, readonly { readonly paper: PaperKey; readonly why: string }[]>>;
export const withReading = (id: string, card: StudentExerciseCard): StudentExerciseCard => withReadingNotes(READING_DATA, id, card);

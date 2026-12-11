import data from './reading-data.json';
import { renderReadingSection, withReadingNotes, type ReadingData } from '../../experiments/reading';
import type { StudentExerciseCard } from '../../experiments/types';

/** The one data module feeds page, cards, worksheets and generated README. */
export const READING_DATA: ReadingData = data;
export const PAPERS = data.papers;
export type PaperKey = keyof typeof PAPERS;
export const READING = data.exhibits as Readonly<Record<string, readonly { readonly paper: PaperKey; readonly why: string }[]>>;
export const withReading = (id: string, card: StudentExerciseCard): StudentExerciseCard => withReadingNotes(READING_DATA, id, card);
export const readingSectionMarkup = (): string => renderReadingSection(READING_DATA);

/** How a run that did not complete is explained to the student. Pure text, so it is tested without a browser. */

/** Messages that mean Python itself never became ready, whatever the program says. */
export const PYTHON_UNAVAILABLE = /^Python (could not|did not)/;

export interface FailureContext {
  /** The program as it was run. */
  readonly source: string;
  /** Number of the game that failed, from 1; 0 when no game had started. */
  readonly game: number;
  /** Games asked for in this run. */
  readonly games: number;
  /** Python could not be downloaded or started, or this browser cannot run it. */
  readonly pythonUnavailable: boolean;
}

const LINE_LIMIT = 120;

const asSentence = (text: string): string => {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

/** The program's own text at the line that a "Line 3: ..." message names. */
function namedLine(message: string, source: string): string {
  const number = /^Line (\d+): /.exec(message)?.[1];
  const text = number ? source.split(/\r\n|\r|\n/)[Number(number) - 1]?.trim() : undefined;
  if (!text) return '';
  return ` Line ${number} reads “${text.length > LINE_LIMIT ? `${text.slice(0, LINE_LIMIT - 1)}…` : text}”.`;
}

/** What went wrong, where, what it did to the count, and what to do next. */
export function explainFailure(message: string, context: FailureContext): string {
  const reason = asSentence(message);
  const counted = context.game === 0 ? 'No game was played.' : 'This game counts as an error, not as a loss.';
  if (context.pythonUnavailable) return `${reason} ${counted} Your program is not the cause, and it is still in the editor.`;
  if (context.game === 0) return `${reason} ${counted} Change the program, then run it again.`;
  const where = context.games > 1 ? `Game ${context.game} of ${context.games} stopped the run. ` : '';
  return `${where}${reason}${namedLine(message, context.source)} ${counted} Fix the program, then run it again.`;
}

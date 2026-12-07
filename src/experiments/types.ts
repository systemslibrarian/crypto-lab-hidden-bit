import type { OracleHandlers, WireValue } from '../student/runtime';

/** A display-safe transcript entry. Formats belong to the exercise adapter. */
export interface StudentQuery {
  readonly input: string;
  readonly output: string;
  readonly method?: string;
}

/** Only returned after the submitted answer has been committed and checked. */
export interface StudentOutcome {
  readonly won: boolean;
  readonly title: string;
  readonly detail: string;
  readonly queries: readonly StudentQuery[];
  /** Fair-bit classification evidence; omitted by forgery games. */
  readonly distinguishing?: { readonly bit: 0 | 1; readonly guess: 0 | 1 };
  /** Optional structured, post-game record included in the JSON download. */
  readonly record?: WireValue;
}

export interface StudentGame<T> {
  readonly oracles: OracleHandlers;
  readonly parseResult: (raw: unknown) => T;
  readonly finish: (answer: T) => StudentOutcome | Promise<StudentOutcome>;
  readonly dispose?: () => void;
}

export interface StudentExercise<T> {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly inputHint: string;
  /** Plain text describing the oracle methods and the required return value. */
  readonly apiHint: string;
  readonly metric: { readonly kind: 'distinguishing' | 'forgery' };
  readonly starter: string;
  readonly worked: {
    readonly source: string;
    readonly title: string;
    readonly prediction: string;
    readonly explanation: string;
    readonly extension?: {
      readonly source: string;
      readonly title: string;
      readonly prediction: string;
      readonly explanation: string;
    };
  };
  /** A fresh private challenger is created for every independent game. */
  readonly createGame: () => StudentGame<T> | Promise<StudentGame<T>>;
}

export interface StudentWorkspaceOptions<T> {
  readonly exercises: readonly StudentExercise<T>[];
  readonly heading?: string;
  readonly kicker?: string;
  readonly intro?: string;
  readonly badge?: string;
  /** Plain text specifying the experiment's game and query limits. */
  readonly rules: string;
  readonly worlds?: readonly {
    readonly label: string;
    readonly title: string;
    readonly description: string;
  }[];
  readonly worldsLabel?: string;
  readonly runtimeHint?: string;
  readonly traceHint?: string;
  readonly classroom?: {
    readonly title?: string;
    readonly steps: readonly string[];
    readonly handIn?: string;
    readonly link?: { readonly href: string; readonly label: string };
  };
  readonly defaultTrials?: number;
  readonly maxTrials?: number;
  readonly exportFilename?: string;
  /** Optional enhancement for the host's icon system; no icon dependency. */
  readonly onMount?: (panel: HTMLElement) => void;
}

export interface StudentWorkspace {
  /** Abort pending work, release the runtime, and remove component listeners. */
  dispose(): void;
}

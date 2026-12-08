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

export type StudentMetricKind = 'distinguishing' | 'forgery' | 'ciphertext-forgery' | 'collision';

/**
 * Text fields are escaped. The diagram is trusted SVG markup written by the
 * exercise adapter (never student input); it must carry its own accessible
 * name (role="img" with aria-label or a <title>).
 */
export interface StudentExerciseCard {
  readonly construction: string;
  readonly diagram?: string;
  readonly diagramCaption?: string;
  readonly game: string;
  readonly budget: string;
  /** The value a student should derive before running: success or advantage. */
  readonly predict: string;
  readonly notes?: readonly string[];
  readonly credit?: string;
  readonly links?: readonly { readonly href: string; readonly label: string }[];
}

export interface StudentExercise<T> {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly inputHint: string;
  /** Plain text describing the oracle methods and the required return value. */
  readonly apiHint: string;
  /**
   * distinguishing: guess a fair hidden bit. forgery: a fresh message and tag
   * must verify. ciphertext-forgery: a ciphertext the encryption oracle never
   * returned must decrypt. collision: two different inputs must hash equally.
   * Every kind except distinguishing reports a success probability.
   */
  readonly metric: { readonly kind: StudentMetricKind };
  /** Optional heading used to group exercises in the construction menu. */
  readonly group?: string;
  /** Optional construction card shown above the editor. */
  readonly card?: StudentExerciseCard;
  readonly starter: string;
  /**
   * A public worked answer shown on the page. Omit it for an exercise whose
   * reference attack must stay out of the page bundle: the worked-answer
   * disclosure is then hidden for that exercise.
   */
  readonly worked?: {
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
  /** Link to the JavaScript primer. Defaults to the hub primer; false hides it. */
  readonly primer?: { readonly href: string; readonly label: string } | false;
  /** Menu label for exercises without a group, when any exercise has one. */
  readonly defaultGroup?: string;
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

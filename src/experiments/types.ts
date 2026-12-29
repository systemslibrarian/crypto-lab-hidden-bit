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

export type StudentMetricKind = 'distinguishing' | 'forgery' | 'ciphertext-forgery' | 'collision' | 'recovery' | 'prediction' | 'build';
export type ChallengeKind = 'Distinguish' | 'Forge' | 'Recover' | 'Predict' | 'Build';
export type StudentMetricMode = 'sampled' | 'exact';

export interface StudentMetric {
  readonly kind: StudentMetricKind;
  /** Sampled (the default) uses independent games and Wilson intervals.
   * Exact runs one checker invocation and reports its decision, with no rate
   * or interval. Distinguishing games always use sampled mode.
   */
  readonly mode?: StudentMetricMode;
  /** State the sampling/scenario assumptions or the exact acceptance rule. */
  readonly explanation?: string;
}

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

/** Opened one at a time, in this order, only when the student asks. Plain text; no code. */
export interface StudentHints {
  /** Where to look. It must not name the weakness. */
  readonly look: string;
  /** The key idea. */
  readonly idea: string;
  /** The method, in words. */
  readonly outline: string;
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
   * recovery checks the required bytes; prediction checks the stated answer
   * for a public scenario; build checks one serialized input. Sampled kinds
   * except distinguishing report success probability. Exact mode reports one
   * checker decision without manufacturing a sampling interval.
   */
  readonly metric: StudentMetric;
  /** Optional heading used to group exercises in the construction menu. */
  readonly group?: string;
  /** Optional construction card shown above the editor. */
  readonly card?: StudentExerciseCard;
  readonly starter: string;
  /**
   * Python version of the starter and, optionally, of the API hint. Without
   * it, the workspace writes a shape-only Python starter from the metric.
   */
  readonly python?: {
    readonly starter: string;
    readonly apiHint?: string;
  };
  /**
   * A public worked answer shown on the page. Omit it for an exercise whose
   * reference attack must stay out of the page bundle: the worked-answer
   * disclosure is then hidden for that exercise.
   */
  readonly worked?: {
    readonly source: string;
    /** The same attack in Python. */
    readonly pythonSource?: string;
    readonly title: string;
    readonly prediction: string;
    readonly explanation: string;
    readonly extension?: {
      readonly source: string;
      readonly pythonSource?: string;
      readonly title: string;
      readonly prediction: string;
      readonly explanation: string;
    };
  };
  /** Shown above the worked solution, one at a time. Omit it to show no hint control. */
  readonly hints?: StudentHints;
  /**
   * True when about 50% is the right result, for example a sound construction
   * that a distinguisher is run against as a control. The workspace then does
   * not suggest that the program needs fixing.
   */
  readonly control?: boolean;
  /** A fresh private challenger is created for every independent game. */
  readonly createGame: () => StudentGame<T> | Promise<StudentGame<T>>;
}

export interface StudentWorkspaceOptions<T> {
  readonly kind: ChallengeKind;
  readonly level: 'Beginner' | 'Intermediate' | 'Advanced';
  readonly goal: string;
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
  /** Languages offered, first one is the default. Defaults to Python only. */
  readonly languages?: readonly ('python' | 'javascript')[];
  /** Where the page serves Pyodide. Defaults to <base>/pyodide/. */
  readonly pyodideUrl?: string;
  /** The take-home Python kit (shown in Python mode and when Python cannot start). */
  readonly pythonKit?: { readonly href: string; readonly label: string };
  /** Printable worksheets for the exercises (student and instructor versions). */
  readonly worksheets?: { readonly student: string; readonly instructor: string };
  /** Offer "Share my solution" links (URL fragment only). Default true. */
  readonly share?: boolean;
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

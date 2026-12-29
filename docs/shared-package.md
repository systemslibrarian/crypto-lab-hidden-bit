# Shared student experiments package

The canonical package is the **root of `systemslibrarian/crypto-lab-hidden-bit`**. Its public module is `crypto-lab-hidden-bit/experiments`, and its stylesheet is `crypto-lab-hidden-bit/experiments/style.css`. `src/experiments` is a source directory within that root package; it is not a separate Git-installable package.

## Install and import

Pin a reviewed, published full Git commit in the consuming lab's `package.json`, then commit its updated lockfile:

```json
{
  "dependencies": {
    "crypto-lab-hidden-bit": "git+https://github.com/systemslibrarian/crypto-lab-hidden-bit.git#FULL_40_CHARACTER_COMMIT_SHA"
  }
}
```

`FULL_40_CHARACTER_COMMIT_SHA` is a placeholder. Replace it with the public commit that passed the release checks. The dependency URL identifies the repository root; do not append `/src/experiments` or a GitHub tree URL.

```ts
import {
  mountStudentWorkspace,
  type StudentExercise,
  type StudentWorkspace,
} from 'crypto-lab-hidden-bit/experiments';
import 'crypto-lab-hidden-bit/experiments/style.css';
```

The exports point to TypeScript source and CSS, for a TypeScript/Vite consumer to compile. A consumer should use these public subpaths rather than reach into internal source files. The root package currently requires Node 22.12 or later.

## What is shared

The package owns the editor, experiment runner, results and accounting presentation, isolated student runtime, iframe/Worker lifecycle, CSP, message validation, timeout, and cancellation machinery. A consuming lab supplies a `StudentExercise` adapter: public description and examples, fresh per-game oracle handlers, a strict result parser, and a final success verifier. Keys, challenge bits, and verifier state stay in that adapter's parent-side game state.

The consumer's build bundles the imported JavaScript and CSS into its own static assets. It does not load a script from the hosted Hidden Bit website. The same centrally maintained runtime therefore supports each consumer while each lab retains its own construction and success definition.

### Helpers, cards and the budgeted-game kit

The JavaScript compatibility runtime supplies seven helpers: `hex`, `bytes`, `xor`, `blocks`, `concat`, `equal` and `complement` (`createStudentHelpers`, `STUDENT_HELPER_NAMES`). The worker and the page share one implementation. Its `lintStudentSource` warns about `===` between byte arrays, a missing `return`, and an oracle call without `await`. Python uses its native `bytes` and equality, with the documented helpers from `python/labkit/helpers.py`; canonical synchronous entry points receive actual oracle results through the runtime bridge. The Python linter requires `await` only when a program deliberately uses the supported asynchronous compatibility form.

An exercise may carry a `card` (construction, SVG `diagram`, game, budget, prediction, notes, credit and links) and a `group` for the menu, and may omit `worked`. `createBudgetedGame`, `readBytes`, `readGuess` and `readRecord` build a game with a counted budget, free public tools, plain length errors and fail-closed handling. A method may declare `cost(argument)` to charge one call for several queries; H6 charges a batch of inputs by its length. The budget check runs before the oracle. Without `cost` a call counts once, so existing games are unchanged. Logged outputs may be any wire value, not only bytes. `metric.kind` supports `distinguishing`, `forgery`, `ciphertext-forgery`, `collision`, `recovery`, `prediction` and `build`. The [canonical contracts](canonical-contracts.md) define return schemas and the separate exact-check mode: one check, no sampling interval and no empirical percentage. Every panel links the primer at `STUDENT_PRIMER_URL` unless `primer: false`.

### Python, share links, worksheets and Dual Counter Mode (Dec 2026)

The workspace defaults to Python only. The rollout permits an explicit `languages: ['python', 'javascript']` option only in AES Modes, Nonce Collision, Format Ward and Salamander. Hidden Bit and MAC Race use Python only. A consumer that mounts it also needs Pyodide's
files served next to its page, because the Python runner never uses a CDN. Two Vite plugins ship for that,
and MAC Race uses both:

```ts
import pyodideAssets from 'crypto-lab-hidden-bit/vite-pyodide';      // copies pyodide/ into the build
import pythonKit from 'crypto-lab-hidden-bit/vite-python-kit';       // zips python/ into <name>.zip
export default { plugins: [pyodideAssets(), pythonKit({ fileName: 'lab-python-kit.zip', prefix: 'lab-python-kit' })] };
```

`pyodide` is a regular dependency of this package, so it installs with it. Other new subpaths:
`crypto-lab-hidden-bit/dcm` (Dual Counter Mode and GF(2^128)), `crypto-lab-hidden-bit/dcm-diagram`,
`crypto-lab-hidden-bit/credit` (the lecture-note and Bellare credits),
`crypto-lab-hidden-bit/experiments/worksheet.css` with `renderWorksheet` from `./experiments`, and
`crypto-lab-hidden-bit/python-helpers` (the one Python helpers file, which a consumer's kit copies and
checks byte for byte). New `StudentExercise` fields: `python.starter`, `python.apiHint`, and
`worked.pythonSource`; workspace options include `languages`, `pyodideUrl`, `pythonKit`, `worksheets` and `share`. The standard also requires `kind`, `level` and a plain-language `goal`. The shared release identifier and exact Pyodide version are exported as `CHALLENGE_RELEASE` and `PYODIDE_VERSION`; consumers must additionally pin the full reviewed Git commit. Direct runtime tests import `crypto-lab-hidden-bit/python-runtime`, while ordinary consumers let the workspace load that chunk on first Run. Shared `ReadingData`, `renderReadingSection`, `readingMarkdown` and worksheet rendering use one citation module per lab.

### Shared links in an open page, the folding transcript and error text (release 2026.12.28.1)

- **Shared links.** The workspace reads a `#share=` address when it is mounted and again on every `hashchange`, so a link opened in a page that is already open loads too. It only fills the editor and never runs a program. If the editor holds the reader's own work, or a run is going, nothing is replaced: the panel offers the button `#student-share-load` instead (disabled until the run ends). Starters, worked attacks and unchanged shared programs may be replaced without asking. News about a link stands at the top of the panel, where the link lands. A consumer only has to make the panel visible for a `#share=` address.
- **Transcript.** `#student-trace` now sits in `<details id="student-transcript">`, whose summary gives the number of queries. It is folded until a game ends; then up to eight queries open it and more leave it folded; once the reader folds or opens it, that choice holds for later games.
- **Errors.** A failed run names the game, the error, the program line and its text, says that the game is not counted as a loss, and does not blame the program when Python could not start. The phrases `finished without returning anything`, `must return the number 0 or 1` and `exceeded its N ms time limit` are unchanged, because consumers test for them.

### Hints and the guessing nudge (release 2026.12.29.1)

- **Hints.** A `StudentExercise` may carry `hints: { look, idea, outline }`, three plain-text strings. The panel shows them above the worked solution, one at a time and only when asked; without the field there is no hint control. `look` points at something to examine and must not name the weakness, `idea` names the property, and `outline` gives the method in words. No hint is code. The hint section is not a `data-challenge-part`, so the fixed control order is unchanged.
- **Nudge.** After a complete batch of a distinguishing game that does no better than guessing, `#student-nudge` (inside `#student-state`) says what to do next: ask the oracle something, make a test that can come out both ways, check whether the two answers are swapped, or look at the transcript. One game gives no nudge. Nothing has to be written for it.
- **Controls.** Set `control: true` on an exercise where about 50% is the right result, for example a sound construction used as a control. It then gets no nudge. **A consumer that has such an exercise must set this when it moves its pin.**

## Version and installation tradeoffs

Pinning a full commit makes the shared source reproducible. It also couples shared-runtime releases to commits in the Hidden Bit application repository. A fix in Hidden Bit does not update already pinned consumers: each consumer must deliberately advance its commit, refresh its lockfile, and rerun its relevant checks. The root package also brings its declared dependencies; this is not a separately minimized distribution.

The root package has a `build` script and currently has **no `prepare` script**. With the npm version tested below, a Git dependency with a `build` script qualifies for temporary dependency preparation, but npm does not automatically run that `build` script. Its Git packer runs `prepare` only when that script exists. The source exports work because the consuming Vite build compiles them. Adding a preparation script later changes installation behavior and requires another clean Git-install check.

## Local Git-install verification

Verified on **2026-12-07**, using **Node 24.22.3** and **npm 11.19.1**. An isolated source snapshot of the root package was committed locally as `f910f39fbac72519932f6fb9377b249074f88af1`. A clean clone of the AES Modes repository installed it with:

```sh
npm install --save-exact --no-audit --no-fund --foreground-scripts 'git+file:///tmp/hidden-bit-package-review-uw3854n9/hidden-bit-root#f910f39fbac72519932f6fb9377b249074f88af1'
```

The temporary snapshot excluded build output, dependencies, and private environment files. The original working trees were preserved. The clean consumer contained a temporary fixture importing the public module, its types, and its CSS; its main entry mounted that fixture so the production build exercised the actual dependency.

| Check | Result |
| --- | --- |
| Actual npm Git-root installation, including npm's preparation path | Passed; 14.762 seconds; lockfile resolved to the exact local Git URL and full commit |
| `npx tsc --noEmit --pretty false` | Passed; 0.866 seconds |
| `npm run build` | Passed; the AES consumer bundled the imported workspace and runtime |
| `npx vitest run src/package-consumer-fixture.test.ts` | Passed; 3 tests; 1.274 seconds wall time |
| Built consumer browser smoke | Passed; one imported student program completed and won the deterministic fixture; no page errors and no surviving sandbox iframe |

The three unit tests checked the public workspace/CSS import, typed byte-oracle values with strict result parsing, and known passing and failing outcomes. The browser smoke exercised the production bundle's worker creation and serialized wire validator. This deterministic fixture checks package integration; it is not evidence for any cryptographic claim.

This check establishes that the root package works as an actual **local Git dependency**. Nothing was published to a registry or new repository for this check.

## Public Git-install verification

The same clean AES consumer subsequently installed the public root package at **`f5b595746824a4528d687e3b0a01195f96e2f08b`**. Both `package.json` and the lockfile retain the full `git+https://github.com/systemslibrarian/crypto-lab-hidden-bit.git#f5b595746824a4528d687e3b0a01195f96e2f08b` URL. A fresh `npm ci`, TypeScript check, production build, and all three consumer tests passed.

npm 11 initially shortened the command-line GitHub URL and chose an SSH URL in the lockfile. The declared dependency, root lock entry and resolved URL were normalized explicitly to HTTPS, preserving the full commit and package integrity, before running `npm ci`. This clean install preserved all three HTTPS fields.

The production browser check then completed a single diagnostic game and a ten-game deterministic package fixture: ten completed wins, no page errors, and zero surviving sandbox iframes. [The public-package evidence](evidence/shared-package-public.json) records the exact pin and results. The fixture validates installation and execution, not a cryptographic security claim.

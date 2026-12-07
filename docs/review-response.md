# Hidden Bit: response to the challenger review

## Verified outcome

The revision passed **203 unit tests in 22 files**, **all 76 browser tests**, and **all 12 challenger/accounting mutations**. The browser suite includes complete desktop and 380 px accessibility walks. Existing deployment gates remain required.

The implemented game is **real-vs-random-string (IND$-CPA)**, exactly using Tung’s definition: every random-world query receives a fresh uniform string of the correct length and alphabet. It is separate from the existing left-or-right exhibit. The original three reference calculations are unchanged.

## 1. Abstention and repeated batches

**Rule (b) is enforced:** any error, invalid oracle input, invalid returned answer, timeout, or cancellation makes the entire preset batch ineligible for an estimate. Completed-game counts remain descriptive debugging output; they are not converted into a selected-sample success rate or confidence interval.

The required browser regression uses the review’s exact conditional abstainer and requests 1,000 games. The fixture supplies twenty completed wins followed by an abstention: **21 attempted, 20 completed, 20 wins, one error, no estimate**. Invalid-input and infinite-loop variants pass the same check. Incorrectly treating those twenty wins as a completed sample would put the Wilson lower success endpoint above 0.75. The mutation below proves this error is caught.

Owner: `abstention, invalid queries and timeouts invalidate the whole fixed batch`, in [student-review.spec.ts](../e2e/student-review.spec.ts).

The workspace now counts attempted, completed, failed, and stopped batches for the same exact source and construction. These counts survive settings changes and editing away and back within the page session. Step one is excluded. The warning explains selection among favorable reruns. A fresh page session can reset local history; it is not an assessment audit log.

Owner: `batch history survives settings changes and returning to the same code and construction`.

## 2. Null controls, shape, errors, and work

The test-only `createNullControlGame` uses the production validation, private-state creation, cipher work, answer selection, query accounting, and scoring path. Both candidate response distributions are uniform. It is absent from the classroom exercise list and has no URL switch. Entropy injection is available only to trusted test code; the student receives an oracle bridge.

Tests check constructor/type, lengths, value ranges, new answers on repeated queries, and identical diagnostic names/text in both worlds. Invalid queries terminate the trial. Instrumentation of the actual AES encryption, while preserving its real implementation, records lengths `[16, 32]` for two queries in both worlds, for ordinary and null games. The real encryption work is performed even when the selected answer is random.

### Independent seeded null samples

Seed: `hidden-bit-review-null-2026-12-07-v1`. World, oracle, and attacker randomness use separately named SHA-256 counter streams. The seed was fixed before observing results and was not retried. Each row contains 1,000 independent candidate draws.

| Probe | Wins / trials | Signed advantage | Wilson 95% interval |
|---|---:|---:|---|
| always-zero | 500 / 1000 | 0.000 | [-0.061861, 0.061861] |
| always-one | 506 / 1000 | 0.012 | [-0.049902, 0.073810] |
| independent-coin | 524 / 1000 | 0.048 | [-0.013973, 0.109606] |
| shape-and-repeat | 484 / 1000 | -0.032 | [-0.093707, 0.029952] |
| toy-repeated-blocks | 524 / 1000 | 0.048 | [-0.013973, 0.109606] |
| exposed-low-bit | 519 / 1000 | 0.038 | [-0.023962, 0.099671] |
| aes-repeated-blocks | 513 / 1000 | 0.026 | [-0.035939, 0.087740] |

All seven intervals contain zero for this fixed fixture. That is an observed result, not a promise for every sample. An additional extreme-sample test confirms that a correct 95% interval can exclude zero; the estimator is not changed to force zero inside its interval.

Owners in [student-evidence.test.ts](../src/game/student-evidence.test.ts):

- `seeded independent null samples retain their fixed counts and uncertainty`
- `null control exposes identical values shapes and entropy work in both worlds`
- `null control diagnostics and follow-up failures do not disclose the hidden bit`
- `null and ordinary games perform the same actual AES calls in both worlds`

### Actual browser timing probe

A separate test bundles the actual challenger and runtime, creates a fresh iframe and Worker for every game, and measures `performance.now()` around a 32-byte encryption query. Its predeclared rule guesses real when elapsed time is at least 1 ms. It uses fixed entropy and does not calibrate from revealed previous worlds. Timing itself is measured, not deterministic.

| Invocation | Games | Wins | Signed advantage | Wilson 95% interval |
|---|---:|---:|---:|---|
| First diagnostic | 1000 | 488 | -0.024 | [-0.085751, 0.037935] |
| Complete browser gate | 1000 | 487 | -0.026 | [-0.087740, 0.035939] |

Both observed intervals contain zero, and both invocations are retained. This is evidence about one declared timing strategy, not a proof of constant-time behavior or the absence of every side channel. The test checks execution, shape, isolation, and accounting; it does not impose universal confidence-interval coverage.

Owner: `a fixed timing probe runs against the uniform null control through the production worker boundary`, in [student-null.spec.ts](../e2e/student-null.spec.ts).

## 3. Checker mutations and actual failing assertions

Every case had a fresh passing baseline, a successful mutant build, failure in its named assertion, exact source restoration verified by SHA-256, and a passing restored test. [The complete evidence](evidence/challenger-mutations.json) preserves patches, build status, assertion text, and before/mutated/restored hashes.

| Mutation | Named owning test | Observed failing assertion |
|---|---|---|
| `inverted-checker` | scores each committed guess against that game hidden bit | the checker truth table uses the current committed bit: expected false to be true // Object.is equality |
| `previous-game-bit` | scores each committed guess against that game hidden bit | the checker truth table uses the current committed bit: expected true to be false // Object.is equality |
| `fixed-world-one` | fresh trials consume the scheduled challenge bits independently | no challenge bit is fixed or carried into the next game: expected [ 1, 1, 1, 1, 1, 1, 1, 1 ] to deeply equal [ 1, +0, +0, 1, +0, 1, 1, +0 ] |
| `reused-world-bit` | fresh trials consume the scheduled challenge bits independently | no challenge bit is fixed or carried into the next game: expected [ 1, 1, 1, 1, 1, 1, 1, 1 ] to deeply equal [ 1, +0, +0, 1, +0, 1, 1, +0 ] |
| `reused-aes-key` | fresh AES keys produce independent standard ciphertexts while each game retains its key | each game uses its own scheduled AES key, checked with Node/OpenSSL: expected [ …(4) ] to deeply equal [ …(4) ] |
| `reused-toy-permutation` | fresh toy permutations retain known independent mappings inside each game | expected [ 1, 1, +0 ] to deeply equal [ +0, +0, 15 ] |
| `random-world-encrypts` | random world returns the scheduled fresh strings on repeated queries | the random world neither encrypts nor reuses an earlier random answer: expected [ …(3) ] to deeply equal [ …(3) ] |
| `toy-random-full-bytes` | toy responses preserve four-bit support and exact reference and inverse probabilities | each array element represents exactly one four-bit block: expected [ 128, 224 ] to deeply equal [ +0, +0 ] |
| `reused-random-reply` | random world returns the scheduled fresh strings on repeated queries | the random world neither encrypts nor reuses an earlier random answer: expected [ …(3) ] to deeply equal [ …(3) ] |
| `null-control-leaks-real` | null control exposes identical values shapes and entropy work in both worlds | aes-ecb null transcript does not disclose the hidden bit: expected { …(11) } to deeply equal { …(11) } |
| `error-batch-reports-estimate` | abstention, invalid queries and timeouts invalidate the whole fixed batch | Expected “No batch estimate”; received 100.00% success, advantage 1.0000, and a selected-sample interval. |
| `error-games-dropped` | abstention, invalid queries and timeouts invalidate the whole fixed batch | Expected student-errors to be “1”; received “0”. |

Additional deterministic/exhaustive checks cover always-zero, always-one, independent coins, supplied attacks, their inverses, fresh AES keys against independent Node/OpenSSL encryption, distinct known toy permutations, and fresh random responses. Production keys, bits, and permutation draws use `crypto.getRandomValues`; the permutation uses Fisher–Yates with rejection sampling. The test-only seeds are not student inputs or URL flags.

The one-query exposed-bit prediction remains success 3/4, advantage 1/2. The UI and worksheet now include two stronger named strategies: the two-query XOR relation and eight low-bit checks. Each has success **511/512** and normalized advantage **255/256**. The exhaustive inverse of the two-query strategy wins 1/512. These are example improvements, not an optimal multi-query ceiling.

## Per-world accounting

A 2×2 table groups guesses by actual bit, with both world denominators. It separately reports `P(guess 1 | bit 1) − P(guess 1 | bit 0)`. This can differ from `2 × measured success − 1` when a finite batch has unequal world counts. The displayed Wilson interval belongs to the latter guessing estimate, not to the conditional gap. Empty denominators remain undefined. Incomplete batches show counts without a conditional estimate.

Owner: `per-world table independently accounts for both constant guesses and conditional gap`.

## 4. Isolation answers

| Review question | Implemented behavior and evidence |
|---|---|
| Fresh iframe or only Worker? | Both are fresh for every game and removed before resolution or rejection. Tests compare frame identities and require zero survivors. |
| Can the reveal reach student code? | Only the main page receives the completed outcome. The observed parent-to-frame transport contains run/reply/stop, never key, bit, reveal, win, or scoring capabilities. |
| Does CSP reach the Worker? | The shared package owns the iframe document and meta CSP. In-worker attempts to use fetch, importScripts, and WebSocket are tested; no request or socket is created. |
| Predictable trial IDs? | Session and trial identifiers use 16 bytes from crypto.getRandomValues. Frame identity, origin, session, trial, and request identity are checked. |
| Cloning and validation? | Bounded plain data is checked and copied in the Worker and again on the host. Tests reject sparse arrays, getters, cycles, unsupported values, excessive size/depth, unsafe keys, unknown methods, malformed replies, and results with pending requests. |

All 12 runtime browser tests and six wire-validation unit tests passed. Production-built student runs also pass, including an imported-package consumer. A browser owner can still inspect or modify the page; this is a practice environment, not a protected grading service.

## 6. Package decision

The canonical package remains at the **root of the Hidden Bit repository** for this pilot. Consumers install that root Git package, pinned to a full commit SHA, then use its exports `crypto-lab-hidden-bit/experiments` and `crypto-lab-hidden-bit/experiments/style.css`. npm is never asked to install a repository subdirectory.

A clean AES Modes clone first installed an immutable local Git snapshot, then the public HTTPS root package at `f5b595746824a4528d687e3b0a01195f96e2f08b`, using npm 11.19.1 and Node 24.22.3. The full HTTPS pin is retained in the dependency and lockfile. A clean `npm ci`, public module/CSS imports, TypeScript checking, a Vite build, three consumer tests, and an actual production Worker run passed. The public consumer completed one diagnostic game and a ten-game fixture, with zero page errors or surviving frames. [Installation instructions and evidence](shared-package.md) record both checks.

Package upgrades intentionally follow a Hidden Bit commit; consumers retain explicit immutable pins and do not follow main. A dedicated repository remains an option for later extraction. The package centrally owns the iframe, CSP, protocol, lifecycle, editor/controller, and statistics. Each lab owns its exact construction and private success check.

## Reproduce

```sh
npm ci
npm test
npm run build
npm run test:a11y
npm run test:mutations:challenger
npm run test:mutations
```

Current classroom scope is three fixed Hidden Bit exercises. Instructor-defined key generation and encryption are not implemented yet; that interface should be designed around representative constructions from Tung’s course. No message has been sent to Tung by this work.

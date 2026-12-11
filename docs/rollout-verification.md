# Challenge release verification

Prepared December 10, 2026 (America/New_York), against baseline `ea0a377450152d970bb4e7237d289b0d699e54c2`. This record concerns shared component `2026.12.10.1`, exact Pyodide `314.0.8`, and Hidden Bit's own migration. Other labs retain their separate verification requirements.

## Observed local gates

| Gate | Observed result | Evidence and limits |
| --- | --- | --- |
| Full unit/coverage gate | 332/332 in 30 files, 123.92 seconds | Original thresholds retained; coverage 92.10% statements, 86.76% branches, 93.52% functions, 94.50% lines. Published vectors unchanged. |
| Full standalone Python suite | 22/22 test groups, 78.944 seconds | Includes independent primitive/game adapters, sticky failures and fresh program namespaces. |
| Actual CLI solution runs | 15/15 predefined decisions passed | [CLI evidence](evidence/python-cli.json); H6 555/600, H15 1875/3000. Independent interval calculation and predefined tolerances. |
| Unfiltered production browser suite | 141 passed, 3 failed out of 144; 32.6 minutes | All 15 lecture cases and lifecycle/error tests passed. Two failures exposed a 513-pixel document at a 380-pixel viewport; one expected the old Real label instead of the correct shared Bit 1/Bit 0 labels. |
| Affected production rerun after repairs | 22/22, 5.6 minutes | All four desktop/narrow accessibility walks, reading/worksheet, canonical actual-Python fixtures and student accounting tests. Numerical accounting expectations unchanged. |
| Reading unit owner after shared release marker | 4/4 | Pinned DOI set and source mappings preserved. |
| Final production build and page observations | Passed | No Python request before Run; exact five own-origin runtime assets after Run; no page errors; 380-pixel document in both system preferences. The final Python hint names the exercise's entry function rather than assuming the legacy name. |
| Actual status/text/icon contrast | 108 observations in 12 states; minimum 7.164576372 | Both system preferences; ready, running, met, retired, missed and error. [Page observations](evidence/rollout-page-observations.json) include composed surfaces and required ratios. |

The unfiltered run and repaired rerun are separate observations. They do not claim a single unfiltered 144-test pass on the final tree. The ordinary deployment workflow still runs the full unit, browser/accessibility and mutation gates; it has no reviewed-release bypass.

The [local gate record](evidence/rollout-local.json) preserves the commands, parsed counts, first-run failures and log hashes. [Asset evidence](evidence/rollout-assets.json) compares actual initial requests against an independently rebuilt immutable baseline. Raw bytes and fixed gzip estimates are reported separately from deferred Python resources and unchanged fonts; there is no download-time claim.

## Statistical and source correctness

The owner approved the H15 wording/test correction and the statistical acceptance repair. H15 has exact one-quarter alignment, with additional accidental successes possible; its distinguishing success is bounded below by `5/8 − 2^-129` and its normalized advantage by `1/4 − 2^-128`. The [independent derivation](dcm-probability-derivation.md) separates that theorem from an empirical sample. The actual browser records retain all three predefined H15 batches in both languages.

The [statistical plan](statistical-acceptance.md) fixes sample sizes and acceptance regions in advance. Wilson intervals remain independently recalculated display quantities. Under the stated Bernoulli models, the union bound across 143 planned distinguishing decisions is below one millionth; this is not a security proof about AES or a guarantee for every possible random sample. A correct 95% interval can exclude the theoretical value, so containment is not a per-run acceptance requirement.

All 48 protected cryptographic/checker/wire/vector files identified by the independent review remain unchanged from the baseline. The 15 worked attack algorithms are preserved, with synchronous Python syntax and canonical entry names; test-only fixtures do not seed production randomness. Each new bridge/lifecycle fault has a named source mutation and an owning assertion.

## Remaining release gates at the clean-commit stage

The registries contain 62 rendered-verdict and 20 challenger/lifecycle mutations. Run them sequentially after the clean implementation commit. Each receipt must record a passing baseline, changed production bundle, failure of its owning assertion, exact source restoration, restored bundle identity and passing owner. A timeout, failed build or unreachable server cannot count as a kill. No mutant may be published.

The first sequential run used clean commit `27988120067721d5e2cdd7e2432b441fb5bc1925`. All 62 rendered-verdict cases reported a caught owning assertion and exact restoration in 1469.223 seconds. Their [machine receipt](evidence/verdict-mutations-local.json) and [captured log](evidence/verdict-mutations-local.log) are retained. The older verdict driver retained only the first 28 failure lines per case; the new driver retains full mutant output and requires a real owning assertion, rejecting build, crash, closure, timeout and process failures. Independent post-validation remains pending until the challenger retry completes.

The initial challenger attempt caught and restored its first 14 cases. The fifteenth, `superseded-run-can-paint`, failed TypeScript compilation because removing its only read left `activeRunId` unused. The driver correctly rejected this as a mutation kill, restored the exact source/build and passed its owning assertion. [The incomplete receipt](evidence/challenger-mutations-attempt-1.json), [failure log](evidence/challenger-mutations-attempt-1.log) and [timing](evidence/mutation-attempt-1-timing.json) preserve that failed attempt; it is not a 20-case pass. The registry fault now explicitly reads and discards the identifier before removing the identity/input guards, so the intended missing-guard behavior can compile without changing production source. All 20 challenger cases will run again from the next clean commit with the stricter classifier.

Both drivers now reject assertion-shaped browser crashes and source-code frames that are not actual assertion headings. The permanent parser regression check passed all 23 synthetic cases; [its receipt](evidence/mutation-classification-fixtures.json) distinguishes those fixtures from real mutation observations. The existing CI mutation command runs this check. A durable copy of the verdict receipt survives Playwright's output cleanup and is included in the existing artifact upload; jobs, dependencies and deployment conditions remain unchanged.

The final immutable public commit, successful complete challenger run, independent evidence validation, deployment run and live-page asset/runtime verification remain pending. The hub's authoritative recovery checkpoint tracks them separately. No other lab is certified by this record.

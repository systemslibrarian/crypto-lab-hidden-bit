# Canonical Challenge adapter contracts

`StudentExercise.metric` declares the measurement separately from the Python entry point. The shared panel derives the matching kind badge and explanation from it. The adapter still owns input validation, query budgets, secret state and the final checker; Python annotations do not replace that checker.

| Metric kind | Kind badge | Canonical Python entry point |
| --- | --- | --- |
| `distinguishing` | Distinguish | `def adversary(oracle) -> int:` |
| `forgery` | Forge | `def forge(oracle) -> tuple[bytes, bytes]:` |
| `ciphertext-forgery` | Forge | `def forge(oracle) -> dict[str, bytes]:` with its concrete fields documented |
| `collision` | Build | Existing `def attack(oracle) -> dict[str, bytes]:` with `x1` and `x2` |
| `recovery` | Recover | `def recover(oracle) -> bytes:` |
| `prediction` | Predict | `def predict(scenario) -> int:` or the adapter's concrete annotated answer type |
| `build` | Build | `def build_input() -> bytes:` |

For normal Forge, the runner converts the two returned byte strings to the existing `{message, tag}` wire record. Other concrete forgery schemas must be documented by their own starter and validated by the adapter. Recover and Build must specify byte width, encoding and byte order as applicable. Predict receives the advertised public-oracle proxy under the parameter name `scenario`; for example, a documented `scenario.values()` method can return public data. No arbitrary private game object is passed into Python. A no-argument Build function receives no argument and should declare only the public capabilities its contract actually permits.

## Sampled and exact modes

`metric.mode` defaults to `"sampled"`, preserving the existing Hidden Bit and MAC Race behavior. A sampled adapter must state what is independently sampled per game or scenario, what counts as a success, and how N applies. The shared panel reports the observed counts and Wilson interval, and distinguishes normalized hidden-bit advantage from success probability. `metric.explanation` can state the appropriate scenario distribution, conditions and limitations in plain text.

Use `metric.mode: "exact"` for a fixed condition whose result should be one checker decision. The standard N control remains visible as a read-only **Checks: 1**, with an explanation that no sampling is performed. Run creates one game, accepts one submitted answer and shows whether the condition is met. There is no percentage, advantage, confidence interval or batch history. The JSON export records one requested check, `mode: "exact"` and `statistics: null`. Returning to a sampled exercise restores the previous trial count and normal bounds. A distinguishing game cannot select exact mode.

An exact check is allowed to reject a well-formed answer. That is different from malformed output, an oracle refusal, an exception, cancellation or timeout; those still fail closed and do not become completed checks.

## Starter and solution obligations

Fallback Python starters provide executable annotated shapes and no attack logic. A real adapter should supply `python.starter` and `python.apiHint` with its exact public methods, permitted calls, byte widths, scenario schema and result encoding. The fallback Predict answer is an integer; a Boolean or other concrete contract supplies its own starter. Python-only exercises also supply `worked.pythonSource` for any worked solution. Legacy async programs remain supported with awaited calls.

`e2e/canonical-contracts.spec.ts` uses fixed public fixtures through actual Pyodide. It independently checks recovered and built bytes, an integer prediction, the converted Forge pair, exact-check accounting and export, restoration of sampled N, and the difference between an incorrect answer and malformed output. These fixtures validate the shared interface; they are not lab implementations or evidence for cryptographic security claims.

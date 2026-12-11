# Statistical acceptance for Challenge regression tests

The owner approved this correction on 10 December 2026. It preserves the reference attacks, guessing and sound controls, cryptographic implementations, published vectors, student-facing statistics and the 1,000-trial browser limit.

## Two different questions

The student’s **Wilson 95% confidence interval** describes sampling uncertainty in a completed, preselected batch. A correct experiment can produce an interval excluding its theoretical parameter. Requiring every interval in a large test suite to contain that parameter makes a correctly implemented suite fail routinely. Searching for a favorable rerun would then conceal the sampling issue.

The regression suite now asks two separate questions:

1. Does the page or kit correctly calculate success, signed advantage and both Wilson endpoints from the actual observed win count? Tests independently recompute those quantities without importing the product statistics implementation.
2. Do the observed counts satisfy a predefined, model-specific attack-correctness rule with a suitably small false-alarm probability? Counts, boundaries and the number of batches are chosen before collecting the observations.

The lecture browser tests have zero retries. No failed random batch is extended, discarded or rerun to obtain a pass. An actual program error still fails the gate. In particular, the offline tests no longer treat a caught `GameError` as a passing negative control.

## Independent distributions and boundaries

For N independent Bernoulli trials with success probability p, the win count W has probability

```
Pr[W = k] = choose(N, k) p^k (1-p)^(N-k).
```

The calculator sums the two rejected tails directly. For a lower-bound claim it uses only the lower tail, whose worst case is at the smallest permitted p. There is no normal-approximation shortcut near p = 1.

The relevant success probabilities follow from the oracle definitions:

- **H5:** the real response always has the added zero byte; a uniform random byte equals zero with probability 1/256. Therefore p = 1 − 2^-9.
- **H6:** the real permutation never collides on distinct queries. For 2,000 queries to a random function on a million values, the collision probability is `1 − product(i=1..1999, 1 − i/10^6)`, approximately 0.8647098661620824. Thus p is one half plus one half of that value. The sound control uses the analogous residual birthday probability on 10^15 outputs.
- **H15:** the source and independent algebra establish p at least 5/8 − 2^-129. Additional successes are allowed; there is no upper rejection boundary. See [DCM probability derivation](dcm-probability-derivation.md).
- **Guessing controls:** a fixed or independently random guess has p = 1/2 under the freshly sampled fair hidden bit.
- **Other distinguishing sound controls:** the sampling calculation uses their stated ideal or pseudorandom comparison model near p = 1/2. It is not an unconditional theorem about AES, HMAC, Feistel or CBC.

| Condition | N | Accepted integer wins |
| --- | ---: | ---: |
| H6 reference, browser and kit | 600 | 525–588 |
| H6 reference, TypeScript unit | 900 | 795–884 |
| H15 reference | 3,000 | 1,726–3,000 |
| H5 reference | 400 | 391–400 |
| Independent guessing controls | 600 | 226–374 |
| H6 sound control | 500 | 188–312 |
| H15 sound control | 3,000 | 1,276–1,724 |
| Other distinguishing sound controls | 600 | 226–374 |

The unit H6 boundary retains the earlier strict ±0.1 advantage tolerance with more observations. The usual null boundaries retain strict absolute advantage below 0.25. H15’s sound control adds the tighter integer boundary corresponding to strict absolute advantage below 0.15; the old 0.25 assertion remains as an additional check. Integer boundaries avoid ambiguous floating-point comparisons exactly at 0.15.

The other eight distinguishing reference attacks are exact or cryptographically near-certain; browser and kit tests require all 200 successes. The unit gate retains its existing greater-than-0.95 criterion over 400 games. The family calculation conservatively bounds every one of their possible failures using H4’s weaker per-game bound 2^-65.

Constructive collision exercises keep exact successful outcomes and the independent random-pair/sound controls. Their algebra, vector and functional checks are separate from the 143 distinguishing decisions below.

## H15 respects the browser cap

The production panel still accepts at most 1,000 trials per Run. H15 reference and sound tests each execute **three predetermined batches of 1,000**. All three must complete without errors. Each batch’s displayed interval is checked independently against that batch’s actual wins. The statistical decision uses the total wins across all three only after all three have completed; the intermediate results do not determine the sample size.

The machine evidence records every constituent batch, its actual counts and its displayed interval, plus the aggregate count and acceptance plan. It does not label an aggregate interval as something the page displayed.

## Combined sampling risk and detection power

[`tools/check-statistical-plan.py`](../tools/check-statistical-plan.py) uses only the Python standard library, reads no production implementation or experimental observations, and evaluates finite binomial sums with 90 decimal digits. A second implementation based on log-gamma summation cross-checks each probability. Run:

```
python -B tools/check-statistical-plan.py docs/evidence/statistical-plan.json
```

The generated [calculation record](evidence/statistical-plan.json) gives these conditional union bounds:

| Family | Distinguishing decisions | False rejection bound |
| --- | ---: | ---: |
| Browser, Python and JavaScript compatibility | 66 | 4.43791026822 × 10^-7 |
| TypeScript units | 33 | 9.00155456692 × 10^-8 |
| Offline Python kit | 33 | 2.21895513411 × 10^-7 |
| Actual Python CLI | 11 | 1.8325901017e-07 |
| Combined | 143 | **9.38961096072e-07**, below 10^-6 |

The union bound does not require independence between the separate tests. The binomial calculations do require the listed independent-trial models within each test. These figures quantify sampling risk under those models; they do not prove cryptographic security or guarantee that an arbitrary faulty implementation will be detected.

Power also matters. The old common sound threshold of absolute advantage below 0.25 would accept an H15 construction at the minimum weak success probability approximately 48.18% of the time. The tighter H15 sound plan reduces that acceptance probability to approximately 8.88487003428 × 10^-9, while its ideal-null false-alarm probability is approximately 2.16128182105 × 10^-16. The H15 reference check also strongly rejects a no-information guesser. Full power diagnostics and the earlier plans’ rejection probabilities are in the generated record.

## Functional properties do not need random uniqueness assumptions

H6’s random-function table must return the same output for a repeated input, but two different inputs may legitimately collide. The unit test now permits that event and includes a deterministic fixture that forces it, checks that both entries remain stable, checks exactly two sampled table values, and checks that all four submitted inputs still consume the query budget. Those fixture draws are never used as statistical evidence or production randomness.

The production entropy sources remain unchanged. Known-answer tests, independent cross-language adapter fixtures, failure handling, lifecycle checks and source mutations remain separate required gates.

The actual CLI is also exercised for every H1–H15 solution by `python -B tools/check-python-cli.py docs/evidence/python-cli.json`. It uses the same predefined reference counts and independently checks the printed success and Wilson endpoints. Its eleven distinguishing decisions are included in the combined bound above; the four collision checks require their exact constructive answers.

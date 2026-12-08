# Lecture-note exercises (H1–H13)

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).

That credit line is provisional and lives in one constant, `LECTURE_CREDIT` in
[`src/game/lecture/credit.ts`](../src/game/lecture/credit.ts); every card
renders it from there. Every construction diagram was drawn fresh for this lab
([`src/game/lecture/diagrams.ts`](../src/game/lecture/diagrams.ts)); none is a copy
of a slide figure.

Except in H6, n = 128 and E = AES-128 under a key that is fresh in each
game.  H6 works on six-digit decimal numbers. Each card states the construction with a diagram, the game, the query
budget and the theoretical value. Each opens with a starter that has the
right shape and no attack logic.

## The exercises

| Ref | Id | Construction | Game | Budget | Stated |
|---|---|---|---|---|---|
| H1 | `prf-xor-key` | F_K(M) = M ⊕ K | PRF, real vs random function | 2 | Adv 1 − 2^-128 |
| H2 | `prf-public-perm` | F_K(M) = π(M ⊕ K), π = AES under a fixed public key (free `pi`, `piInverse`) | PRF | 2 | Adv 1 − 2^-128 |
| H3 | `prf-complement-pair` | F_K(M) = E_K(M) ‖ E_K(M̄) | PRF | 2 | Adv 1 − 2^-2n |
| H4 | `prf-feistel-2` | two-round Feistel, independent K1, K2, round function AES truncated to 64 bits | PRF | 2 | Adv 1 − 2^-64 |
| H5 | `prf-mac-not-prf` | F_K(M) = HMAC-SHA256_K(M) ‖ 0x00 (links to MAC Race) | PRF | 1 | Adv 1 − 2^-8 |
| H6 | `prf-ff1-small-domain` | F_K(x) = FF1-AES-128_K(x) on 6 decimal digits (N = 10^6, no tweak), as whole numbers 0–999,999 | PRF; the random world is a random function on the same 10^6 points | 2,000 inputs, batched: `oracle.f([x1, …])`, each input counts, repeats included | Adv 1 − ∏_{i<2000}(1 − i/10^6) ≈ 0.865 |
| H7 | `lr-ecb` | ECB | left-or-right; equal lengths enforced | 1 | Adv 1 |
| H8 | `ror-xor-chain` | XOR-chain: C0 random, C_i = E_K(M_i) ⊕ C_{i−1} | real-or-random: the random world is a fresh string of the real ciphertext’s length | 1 | Adv 1 − 2^-128 |
| H9 | `ror-cbc-chained-iv` | CBC whose next IV is the previous ciphertext’s last block (SSH-2 style; the convention is on the card) | real-or-random | 2 | Adv 1 − 2^-128 |
| H10 | `cr-md-public-perm` | Merkle–Damgård, v_i = π(v_{i−1} ⊕ M_i), π = AES under a fixed public key | collision; X1 = X2 rejected | no secret oracle; ≤ 64 public-tool calls | Success 1 |
| H11 | `cr-md-fixed-point` | plain MD with the planted fixed point h(x‖v) = DM(x, v) ⊕ DM(0, 0) | collision | ≤ 64 public-tool calls | Success 1 |
| H12 | `cr-cipher-as-hash` | h(x, v) = E_x(v) | collision | ≤ 64 public-tool calls | Success 1 |
| H13 | `cr-dm-des` | Davies–Meyer on DES: h(x ‖ v) = DES_x(v) ⊕ v | collision | ≤ 64 public-tool calls | Success 1 |

### H6 in detail

- **The domain** is six decimal digits, N = 10^6, which is exactly the minimum FF1
  domain in NIST SP 800-38G Rev. 1 (draft). FF1 comes from `@noble/ciphers`; a unit
  test checks it against all six radix-10 NIST samples (AES-128/192/256, with and
  without tweak), encrypt and decrypt.
- **The distinguisher is generic.** It works against any permutation on a
  10^6-point domain, so it is not a weakness of FF1; FF1 only makes a small domain
  easy to set up. The card says so, and its further-reading line points to the
  message-recovery attacks of Bellare–Hoang–Tessaro (ACM CCS 2016) and
  Hoang–Tessaro–Trieu, “The Curse of Small Domains” (CRYPTO 2018).
- **The stated value** is the exact probability that 2,000 distinct inputs to a
  random function on 10^6 points collide: 1 − ∏_{i=1}^{1999}(1 − i/10^6) = 0.86471
  (`birthdayCollisionProbability` in `exercises.ts`, tested against the classic
  23-of-365 value 0.5073). The card prints ≈ 0.865.
- **Batched queries.** One call `oracle.f([x1, …, xq])` is one runtime request and
  costs q queries. This is a new, optional `cost` field on a `KitMethod` in the shared
  kit. The over-budget check runs before the oracle does: a single batch that would pass
  2,000 is refused before FF1 runs, and the game ends as an error. A list of 2,000
  numbers fits within the wire limits.
- **Repeats count.** A repeated input counts again each time it appears, including
  twice in one list. The card states this rule.
- **The random world keeps its table.** Values are drawn as inputs arrive (rejection
  sampling, so they are uniform) and kept for the whole game. A repeated input gets
  the same output in one batch and across batches. A unit test fixes the bit to the
  random world, queries one input three times across two batches, checks the outputs
  match, and checks that no collision is counted between distinct inputs.
- **Sound control.** The inputs stay 0–999,999, but outputs come from FF1 on 15 digits
  in the real world and a random function on 10^15 points in the random world.
  A collision between 2,000 outputs then has probability about 2·10^-9, so the same
  Ref attack measures about zero.
- **Bad input** gets a plain error: not an array, an empty list, a value outside
  0–999,999, or a non-integer.

## Evidence

The reference attacks are in [`e2e/lecture/ref-attacks.ts`](../e2e/lecture/ref-attacks.ts) and nowhere else.
[`e2e/lecture/lecture.spec.ts`](../e2e/lecture/lecture.spec.ts) runs each one for 200 games
through the production page’s own workspace: the isolated iframe and worker for each game, the page’s accounting
and its Wilson interval, read from the data attributes the page renders. The run
record is [`docs/evidence/lecture-exercises.json`](evidence/lecture-exercises.json).

| Ref | Ref attack, 200 games | 95% interval | Stated value inside? | Guess / random pair | Same attack vs sound construction |
|---|---|---|---|---|---|
| H1 | Adv 1 | [0.962, 1] | yes | +0.07 | +0.03 (AES) |
| H2 | Adv 1 | [0.962, 1] | yes | −0.12 | −0.11 (AES) |
| H3 | Adv 1 | [0.962, 1] | yes | +0.08 | −0.06 (HMAC) |
| H4 | Adv 1 | [0.962, 1] | yes | +0.01 | −0.05 (4-round Feistel) |
| H5 | Adv 1 | [0.962, 1] | yes | +0.11 | +0.07 (HMAC) |
| H6 | Adv 0.86 | [0.772, 0.916] | yes (0.865) | +0.07 | −0.05 (15-digit FF1 vs RF on 10^15) |
| H7 | Adv 1 | [0.962, 1] | yes | +0.14 | +0.02 (random-IV CBC) |
| H8 | Adv 1 | [0.962, 1] | yes | +0.04 | +0.13 (random-IV CBC) |
| H9 | Adv 1 | [0.962, 1] | yes | −0.07 | +0.07 (random-IV CBC)* |
| H10 | Success 1 | [0.981, 1] | yes | 0 | 0 (SHA-256) |
| H11 | Success 1 | [0.981, 1] | yes | 0 | 0 (SHA-256) |
| H12 | Success 1 | [0.981, 1] | yes | 0 | 0 (SHA-256) |
| H13 | Success 1 | [0.981, 1] | yes | 0 | 0 (SHA-256) |

No reference attack failed on its weak construction, and no game was adjusted.

\* H9’s mutation control measured **−0.23 [−0.36, −0.09]** on its first browser
run, an interval that excludes 0. Against random-IV CBC the attack never sees
its predicted repeat and always answers 0, so its score is just the share of
games whose hidden bit was 0: 38.5% in that run. Re-run in Node over 4,000
games it measured +0.015 (2,030 games with bit 0, 1,970 with bit 1). The
second browser run, recorded above, measured +0.07 [−0.07, 0.21]. The first
run is reported here rather than dropped.

The **mutation controls** swap each weak construction for a sound one behind
the same oracle interface: `lectureExercises('sound')`. That variant is mounted only by the
test fixture [`e2e/lecture/mutants.fixture.ts`](../e2e/lecture/mutants.fixture.ts),
into the same workspace bundle. The page cannot select it.

The unit suite ([`src/game/lecture/lecture.test.ts`](../src/game/lecture/lecture.test.ts))
repeats reference, null and mutation runs at 400 games each in Node. It also checks:

- **DES** (vendored from Feistel Forge at `b1da331`): every ECB CAVP vector, in both
  directions, and the complementation property on 500 random pairs.
- **Constructions**: the Feistel round formula and the planted fixed point.
- **Cards**: every card has its fields, its diagram and the credit line.
- **Starters**: no starter calls the oracle.
- **Source**: no `REF-` token appears anywhere under `src/`.

[`e2e/lecture/dist-scan.spec.ts`](../e2e/lecture/dist-scan.spec.ts) greps the built `dist/` for every `REF-` token and for each
attack’s working line, and checks that the build contains no source maps.

## Fail-closed behaviour

Each case has a named browser test, and each is followed by a valid batch on the same page:

- An over-budget query ends the game as an error.
- An unequal-length left-or-right pair is rejected.
- Code that throws, returns garbage, ends without `return`, or runs past the time limit ends the game as an error, never a win.

**This keeps rule (b), not “trial lost”.** The first failure ends the whole batch as an error,
and the page reports no estimate for it. Errors are never counted as losses, because counting them that way lets a program
choose which games it is scored on ([why](student-adversaries.md#fixed-batches-and-failures-rule-b)).

X1 = X2 is judged and shown as “X1 = X2 IS NOT A COLLISION”. `===` between byte
arrays is flagged before running.

## Harness additions (shared package)

These are additions to the one existing workspace in `src/experiments/`. No second harness was built:

- **Metric kinds**: `collision` and `ciphertext-forgery`, beside `distinguishing` and `forgery`.
- **Multi-argument oracle calls**, which `oracle.lr(M0, M1)`, `compress(x, v)` and `resume(digest, n, suffix)` use.
- **Budgeted-game kit** ([`game-kit.ts`](../src/experiments/game-kit.ts)): budgets, free public tools, plain length errors and fail-closed handling after a failure.
- **Exercise cards and diagrams.**
- **Grouped exercise menu.**
- **Worked answers optional**: lecture exercises ship none.
- **Shared helper set**, in scope in every lab that mounts the workspace: `hex`, `bytes`, `xor`, `blocks`, `concat`, `equal`, `complement`.
- **Pre-run warnings** for `===` on arrays, a missing `return`, and an oracle call without `await`.
- **Missing-return error**: a program that returns nothing gets a plain error.
- **Primer link** in every Challenge panel, to [write an adversary in JavaScript](https://crypto-lab.systemslibrarian.dev/learn/write-an-adversary/).

## Skipped and held

- **H6 (FF1 birthday)**: built after the first pass. The first pass skipped it because a
  birthday distinguisher needs about 2^11 queries per game, and the shared runtime allows 1,024
  requests and 2 seconds per game. Those limits were **not raised**. Batched queries are used
  instead: one request carries up to 2,000 inputs and is charged per input.
- **Overlap with existing labs**: H4 overlaps Feistel Forge’s Luby–Rackoff panel, and H13 its
  complementation panel. Both are kept because here the student writes the attack.

## Limits

These browser games are not tamper-resistant grading: a person controlling the
browser can read or change the host page. Reference attacks are kept out of the page
bundle, but they are in this public repository’s tests.

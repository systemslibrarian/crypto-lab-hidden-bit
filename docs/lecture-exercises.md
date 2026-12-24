# Lecture-note exercises (H1–H15)

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).

Prof. Hoang approved that credit line on 10 Dec 2026. It lives in one constant,
`LECTURE_CREDIT` in [`src/game/lecture/credit.ts`](../src/game/lecture/credit.ts);
every card and worksheet renders it from there. The lecture notes build on Mihir
Bellare's public lecture notes and videos (UCSD CSE 207,
<https://cseweb.ucsd.edu/~mihir/teaching.html>), credited beside it (`BELLARE_CREDIT`).

## What changed on 10 Dec 2026

Prof. Hoang's reply settled four things, and the exercises now follow them:

- **Python first.** FSU students generally know Python but may not know JavaScript. The
  Challenge panel opens in Python, which runs in the browser through Pyodide (see
  [Python](#python) below). The standardized production panel is Python-only; the shared JavaScript engine remains covered by a test-only fixture.
- **Paper, then code, then a demo.** The exercises are done with pencil and paper in class,
  coded at home, and demonstrated in class. Printable worksheets
  ([student](../worksheets/index.html), [instructor with solutions](../worksheets/instructor.html)),
  a take-home Python kit ([`python/`](../python/), also served as `hidden-bit-python-kit.zip`)
  and a **Share my solution** link (the program travels in the URL fragment only) cover the three steps.
- **Solutions are public.** “This exercise is done in class for no credit, so revealing
  solutions is fine.” Every lecture exercise ships Python and JavaScript worked sources,
  with their reasoning. The production Challenge shows the Python version behind **Show solution**
  ([`src/game/lecture/solutions.ts`](../src/game/lecture/solutions.ts)).
- **Dual Counter Mode.** H14 and H15 are the secrecy half of the note by Donescu, Gligor and
  Wagner (below); MAC Race has the integrity half. Every construction diagram was drawn fresh for this lab
([`src/game/lecture/diagrams.ts`](../src/game/lecture/diagrams.ts)); none is a copy
of a slide figure.

Most keyed exercises use 128-bit AES and fresh game keys. Each card is authoritative: H6 uses a decimal FF1 domain; H10 uses a public permutation; H12 permits chosen AES keys; H13 uses 64-bit DES with chosen key and chaining input.  H6 works on six-digit decimal numbers. Each card states the construction with a diagram, the game, the query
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
| H14 | `ror-dcm-v1` | Dual Counter Mode, Variant 1 (fixed secret x0 per key) | real-or-random | 2 | Adv 1 − 2^-128 |
| H15 | `ror-dcm-v2` | Dual Counter Mode, Variant 2 (y0 = x0 + ⟨SEQ, SPI, padding⟩); free `mulT`, `gfMul`, `gfInv` | real-or-random, `oracle.encrypt(seq, M)`, each seq once | 2 | Adv at least 1/4 − 2^-128 |

### H14–H15: Dual Counter Mode

- **Source.** P. Donescu, V. D. Gligor and D. Wagner, [“A Note on NSA's Dual Counter Mode of
  Encryption”](https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf), 28 Sep 2001. The mode was
  designed by M. Boyle and C. Salter (NSA) and submitted to NIST in August 2001. Both variants
  are implemented as the note defines them in [`src/game/lecture/dcm.ts`](../src/game/lecture/dcm.ts),
  which MAC Race imports.
- **Which variant.** Prof. Hoang: the conceptual exercise “picks one of the two variants and
  doesn't depend on how DCM generates the internal X_1 … X_4, but of course the code does.” The
  lab offers both: Variant 1 (H14) is listed first, because its attack uses only the reuse of
  x0; Variant 2 (H15) needs the field arithmetic.
- **This lab's choices, which the note does not fix.** f is multiplication by t in GF(2^128) modulo
  t^128 + t^7 + t^2 + t + 1 (the doubling of CMAC, XTS and OCB); blocks and the 32-bit words of
  Variant 2 are big-endian. The note asks for a primitive polynomial of degree W; the exercises
  need only that f is linear and invertible, and that 1 + t² is invertible, which holds because
  the polynomial is irreducible. `mulT` is pinned to the RFC 4493 CMAC subkeys
  (K1 = L·t, K2 = L·t²) in [`dcm.test.ts`](../src/game/lecture/dcm.test.ts).
- **Exact alignment, lower-bounded attack success.** The note says the Variant 2 relation y0_Q = y0_P ⊕ c holds when three bits of
  y0_P are zero, probability 1/8. That condition is sufficient but not necessary: a carry out of
  bit 31 of a 32-bit word is discarded, so the top bit of c's third word is not a condition, and
  the relation holds exactly when two bits are zero: probability **1/4**. `dcm.test.ts` checks the
  two-bit condition against the relation on 4,000 random keys. Alignment guarantees acceptance, but extra off-alignment acceptance is possible. The card therefore states an at-least1/4 advantage bound with the
  note's 1/8 beside it as a lower bound for students to explain.
- **Sound control.** A fresh secret x0 = E_K′(N) per message from a public nonce N sent first:
  the repair the note describes (and the reason it gives for not repairing DCM, since it costs the
  mode its speed advantage). It is a mutation control, not a mode offered as proven secure.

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
- **At most 1,000 calls.** The shared Python runner stops a game at its 1,025th oracle
  call with a message about an invalid request, so H6 has its own lower limit of
  1,000 calls with a plain message, on the page and in the kit. The card, hints and
  starters state it.
- **Both worlds do the same work.** Each input goes through FF1 and through the
  random-function table in both worlds; only the returned value depends on the bit.
  Before this, only the real world ran FF1, and a program that timed one batch of
  2,000 equal inputs (outputs that carry no information) won 98 of 100 games without
  the birthday idea. `src/game/lecture/ff1-equal-work.test.ts`, the kit test
  `tests/test_isolation_and_rules.py` and a browser test in `e2e/lecture/lecture.spec.ts`
  check this.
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

## Further reading

Nine exercises carry a paper: a "Read:" note on the card naming the paper and
what to look for in it, and a link to it by DOI. The worksheets print the DOI in
full and collect every paper in a closing "Further reading" section. The list is
in `src/reading.json`; `npm run reading:write` writes it into the page and the README's Further Reading
section, and the cards and worksheets take each citation and DOI from it. `src/game/lecture/reading-data.json`
says which exercise reads which paper, and what to look for. The list opens with three papers that serve
Exhibits 01 and 02; no exercise reads them, so the cards and worksheets leave them out. The DOI is kept out of the note text on purpose: the card sits in
the page's audited result region, where `e2e/verdict-audit.ts` reads any
decimal fraction as a measurement, and every DOI contains one.

## Python

- **In the browser.** [`src/student/python/`](../src/student/python/) runs CPython 3.14 (Pyodide
  314.0.8, pinned in `package.json`) in a worker inside an opaque-origin iframe, the same isolation
  as the JavaScript runner. Pyodide is self-hosted: [`tools/vite-pyodide.mjs`](../tools/vite-pyodide.mjs)
  copies its five files into `dist/pyodide/` (13.4 MB), and nothing is fetched from a CDN. The page
  downloads them only when a Python program first runs; the frame's CSP keeps `connect-src 'none'`,
  so the page hands the bytes to the worker and the worker's own fetch answers only from them.
- **One worker per page, a fresh namespace per game.** Pyodide takes a few seconds to start, so the
  worker is kept between games; each game compiles the program into a new namespace. A time limit
  terminates the whole worker, and the next run starts a new one. Student errors and cancellation also terminate it.
- **Same oracles, same answers.** The distinguishing games use `def adversary(oracle) -> int:`;
  the four collision games use `def attack(oracle) -> dict[str, bytes]:` and return
  `{"x1": x1, "x2": x2}`. Each card lists its oracle methods and arguments; for example, PRF
  calls use `oracle.f(m)` with bytes in and out. Synchronous calls return actual answers;
  supported asynchronous compatibility programs must await their oracle calls. A bit guess may be `True`/`False` as well
  as 1/0. The helpers in scope (`hex`, `bytes`, `xor`, `blocks`, `concat`, `equal`, `complement`, `fill`) are one
  file, [`python/labkit/helpers.py`](../python/labkit/helpers.py), that both the browser and the kit load.
  `print` output from the last game is shown under the results.
- **Take-home kit.** [`python/`](../python/) plays the same games locally with the `cryptography`
  package: `python run_game.py H14 solutions/H14.py`. As on the page, `run_game.py` runs the
  program in a separate Python process that sees only the oracle's methods, and values
  travel as JSON in both directions, so the page and the kit accept and refuse the same inputs. Its starters, solutions and fixture vectors are
  generated from this lab's sources, and [`src/python-kit.test.ts`](../src/python-kit.test.ts) fails when
  they drift. `python -m unittest discover -s tests` checks the primitives against FIPS 197, NIST SP 800-38G
  and RFC 4493, reproduces every fixture byte for byte, and runs every solution, starter and sound control.

## Evidence

The reference attacks are the published worked solutions. The current browser gate checks interval arithmetic independently and uses a predefined acceptance rule for each attack and control; a nominal 95% confidence interval is not a pass/fail criterion. The production page runs Python, while a test-only fixture retains JavaScript compatibility and both languages’ sound-construction controls. See [Statistical acceptance](statistical-acceptance.md) for the derivation and [`docs/evidence/lecture-exercises.json`](evidence/lecture-exercises.json) for machine-recorded observations.

### Historical measurements before this migration

The following table records the earlier 200-game run. It is retained as historical evidence and is not the acceptance record for the current implementation.

| Ref | JavaScript solution, 200 games, 95% interval | Python solution, 200 games, 95% interval | Guess / random pair (JS / Py) | Same solution vs sound construction (JS / Py) |
|---|---|---|---|---|
| H1 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | +0.01 / -0.13 | +0.06 / -0.04 (AES) |
| H2 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | -0.06 / -0.13 | -0.06 / -0.04 (AES) |
| H3 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | +0.09 / +0.05 | +0.02 / -0.04 (HMAC) |
| H4 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | +0.06 / -0.14 | -0.09 / -0.01 (4-round Feistel) |
| H5 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | +0.04 / -0.05 | -0.01 / +0.01 (HMAC) |
| H6 | Adv 0.88 [0.796, 0.931] | Adv 0.89 [0.808, 0.938] | -0.01 / +0.04 | -0.04 / -0.01 (15-digit FF1 vs RF on 10^15) |
| H7 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | -0.06 / -0.15 | -0.01 / +0.05 (random-IV CBC) |
| H8 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | -0.12 / -0.07 | -0.10 / -0.08 (random-IV CBC) |
| H9 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | -0.03 / -0.01 | +0.02 / +0.04 (random-IV CBC) |
| H10 | Success 1 [0.981, 1] | Success 1 [0.981, 1] | 0 / 0 | 0 / 0 (SHA-256) |
| H11 | Success 1 [0.981, 1] | Success 1 [0.981, 1] | 0 / 0 | 0 / 0 (SHA-256) |
| H12 | Success 1 [0.981, 1] | Success 1 [0.981, 1] | 0 / 0 | 0 / 0 (SHA-256) |
| H13 | Success 1 [0.981, 1] | Success 1 [0.981, 1] | 0 / 0 | 0 / 0 (SHA-256) |
| H14 | Adv 1 [0.962, 1] | Adv 1 [0.962, 1] | +0.06 / +0.11 | -0.06 / +0.05 (fresh x0 per message) |
| H15 | Adv 0.38 [0.246, 0.500] | Adv 0.19 [0.052, 0.321] | +0.01 / 0 | +0.12 / +0.10 (fresh x0 per message) |

Recorded 10 Dec 2026 before the migration. Adv is 2p − 1. The earlier gate required the theoretical value inside every 95% interval and required |Adv| < 0.25 for 200-game null controls. Those are not reliable universal acceptance rules: repeated correct experiments can fail them by chance. The owner approved the replacement described above. H15’s current claim is a lower bound; accidental off-alignment successes can increase its true rate.

An earlier record (before December 2026) carried a footnote that H9's mutation control once measured
−0.23 in the browser and +0.015 over 4,000 Node games: a sample's share of bit-0 games, not a
property of the attack. That record is superseded by this run and kept in git history.

The **mutation controls** swap each weak construction for a sound one behind
the same oracle interface: `lectureExercises('sound')`, and run both the JavaScript and the
Python solution against it. That variant is mounted only by the
test fixture [`e2e/lecture/mutants.fixture.ts`](../e2e/lecture/mutants.fixture.ts),
into the same workspace bundle. The page cannot select it.

The unit suite ([`src/game/lecture/lecture.test.ts`](../src/game/lecture/lecture.test.ts))
uses the fixed per-exercise counts in [Statistical acceptance](statistical-acceptance.md) for reference, null and sound runs in Node. It also checks:

- **DES** (vendored from Feistel Forge at `b1da331`): every ECB CAVP vector, in both
  directions, and the complementation property on 500 random pairs.
- **Constructions**: the Feistel round formula and the planted fixed point.
- **Cards**: every card has its fields, its diagram and the credit line.
- **Starters**: no starter calls the oracle.
- **Solutions**: every lecture exercise carries its worked solution in both languages.

[`e2e/lecture/dist-scan.spec.ts`](../e2e/lecture/dist-scan.spec.ts) now checks the opposite of what it used to:
that every worked solution ships in the built `dist/`, and still that the build contains no source maps.

## Fail-closed behaviour

Each case has a named browser test, and each is followed by a valid batch on the same page:

- An over-budget query ends the game as an error.
- An unequal-length left-or-right pair is rejected.
- Code that throws, returns garbage, ends without `return`, or runs past the time limit ends the game as an error, never a win.
- The same in Python, plus a forgotten `await` and a wrong answer shape; a Python time limit stops the
  worker, and the next batch starts a new one ([`lecture.spec.ts`](../e2e/lecture/lecture.spec.ts)).
- Python-only paths ([`python-runtime.spec.ts`](../e2e/python-runtime.spec.ts)): Pyodide failing to load
  (the page says so, links the kit, and a later Python retry succeeds); Python code trying the network (the
  worker's fetch answers 404 from memory, the browser's original fetch is refused by `connect-src 'none'`,
  and no request leaves); an oversized share link (refused, with the length and the limit) and a
  damaged one (not loaded).

**This keeps rule (b), not “trial lost”.** The first failure ends the whole batch as an error,
and the page reports no estimate for it. Errors are never counted as losses, because counting them that way lets a program
choose which games it is scored on ([why](student-adversaries.md#fixed-batches-and-failures-rule-b)).

X1 = X2 is judged and shown as “X1 = X2 IS NOT A COLLISION”. Python byte identity comparisons and legacy JavaScript `===` byte-array comparisons receive pre-run warnings.

## Harness additions (shared package)

These are additions to the one existing workspace in `src/experiments/`. No second harness was built:

- **Metric kinds**: `collision` and `ciphertext-forgery`, beside `distinguishing` and `forgery`.
- **Multi-argument oracle calls**, which `oracle.lr(M0, M1)`, `compress(x, v)` and `resume(digest, n, suffix)` use.
- **Budgeted-game kit** ([`game-kit.ts`](../src/experiments/game-kit.ts)): budgets, free public tools, plain length errors and fail-closed handling after a failure.
- **Exercise cards and diagrams.**
- **Grouped exercise menu.**
- **Worked answers** in both languages, behind “Show solution” for the selected language; the production Challenge shows Python (lecture exercises ship them since Dec 2026).
- **Python-only production editor** and permitted dual-language consumers, the **Python runner**, **Share my solution** links, and the
  **printable worksheet** renderer ([`worksheet.ts`](../src/experiments/worksheet.ts)), all in the shared package.
- **Shared helper set**, in scope in every lab that mounts the workspace: `hex`, `bytes`, `xor`, `blocks`, `concat`, `equal`, `complement`.
- **Pre-run warnings** for a missing `return` and byte identity comparisons (`is` in Python, `===` in JavaScript). Oracle calls require `await` in JavaScript and in the asynchronous Python compatibility form; synchronous Python calls do not.
- **Missing-return error**: a program that returns nothing gets a plain error.
- **Primer link** in JavaScript mode for permitted dual-language panels, to [write an adversary in JavaScript](https://crypto-lab.systemslibrarian.dev/learn/write-an-adversary/), and a one-screen **Python quick reference** next to the editor in Python mode.

## Skipped and held

- **H6 (FF1 birthday)**: built after the first pass. The first pass skipped it because a
  birthday distinguisher needs about 2^11 queries per game, and the shared runtime allows 1,024
  requests and 2 seconds per game. Those limits were **not raised**. Batched queries are used
  instead: one request carries up to 2,000 inputs and is charged per input.
- **Overlap with existing labs**: H4 overlaps Feistel Forge’s Luby–Rackoff panel, and H13 its
  complementation panel. Both are kept because here the student writes the attack.

## Limits

These browser games are not tamper-resistant grading: a person controlling the
browser can read or change the host page, and the worked solutions are public on purpose.
They are practice and participation exercises, as Prof. Hoang intends them.

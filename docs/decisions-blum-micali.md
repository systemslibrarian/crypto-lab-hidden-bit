# Exhibit 10 — Blum–Micali generator: decisions

Roadmap row: *Hidden Bit | Blum–Micali generator | replaces One-Way Atlas (251 papers).*
This is an extension of the live lab, not a rebuild. It adds one tab (10, Advanced) and
lab-local code only:

| Piece | File |
|---|---|
| Generator, predicates, PRG game, Yao hybrid ledger, parity fixture | `src/proofs/blumMicali.ts` |
| Toy-scale reduction (Lemma 1, Lemma 2, Theorem 3) | `src/proofs/blumMicaliReduction.ts` |
| Fixed vectors, copied from the independent script | `src/proofs/blumMicaliVectors.ts` |
| Independent derivation (Python) | `tools/derive-blum-micali-vectors.py` |
| Panel | `src/ui/blumMicali.ts` |
| Unit tests | `src/proofs/blumMicali.test.ts`, `src/proofs/blumMicaliReduction.test.ts` |
| Browser claims, each the kill for one mutation | `e2e/blum-micali.spec.ts` |

Nothing under `src/experiments/`, `src/student/`, `tools/vite-*.mjs`, `python/` or the
`exports` map of `package.json` changed, so the shared Challenge runner package that other
labs pin (docs/shared-package.md) is untouched: same interface, same version, same files.
`docs/lecture-exercises.md` and the lecture-note content are untouched.

## Source and what the page follows

Primary source: Manuel Blum and Silvio Micali, *How to Generate Cryptographically Strong
Sequences of Pseudorandom Bits*, SIAM J. Comput. 13(4), 1984, pp. 850–864,
doi:10.1137/0213053 (Master Catalog CL31212; the FOCS 1982 version is CL18318). Read from
the Master Catalog copy.

- **The predicate.** The paper defines B_{p,g}(x) = 1 iff x is the g-principal square root of
  x², and notes (§3.3, Remark 1) that with x = g^s, s in [1, p − 1], B(x) = 1 iff s ≤ (p − 1)/2.
  In the proof of Theorem 4, f(x) = g^x mod p, so the bit the generator emits for state x is
  B(f(x)) = [x ≤ (p − 1)/2].
  **Correction to the roadmap brief:** the brief wrote B(x) = [x < (p − 1)/2]. On the paper's
  domain [1, p − 1] the strict form is unbalanced (it has (p − 3)/2 ones). The page follows
  the paper: `≤`, on [1, p − 1]. (The strict form is the usual textbook one for exponents in
  [0, p − 2]; the two differ only at x = 0 ≡ p − 1 and x = (p − 1)/2.) A unit test pins the
  boundary: B((p − 1)/2) = 1, B((p + 1)/2) = 0.
- **Output order.** Theorem 2's generator computes x, f(x), …, f^c(x) and emits the bits
  last-first, so the prefix an adversary has seen is computable from a later state; this is
  what makes the next-bit proof work. The page prints "Output, last state first" and keeps
  the chain-order bits beside it. A c-bit output is therefore not a prefix of a longer one
  (the 8-bit and 32-bit fixed outputs differ), and the page says the length before drawing.
- **The reduction.** Act B runs Lemma 1 (perfect oracle: Euler test for the last bit, divide
  by g, two square roots, the oracle picks the principal one) and, for weaker oracles,
  Theorem 3 (guess which of t = ⌈2/ε⌉ segments holds the index, shift into the initial
  segment IS(p, g, t), run Lemma 1 with Lemma 2's majority vote over e·g^(2r_i), keep only a
  candidate with g^candidate = y). Votes per root are the paper's trials(ε/2, δ) =
  1/(4(ε/2)²δ) with δ = 1/(2|p|), |p| = 20. The paper's Lemma 1 halts at element = 1; with
  indices read in [1, p − 1] the principal root of 1 is −1, so the loop also checks for 1
  after Step 3 (the paper's "index vanishes"). The first draft of the Python script missed
  that and looped; both implementations now check it.
- **The counter fixture** in Act C is the paper's own §2.1 warning: f(x) = x + 1 with the same
  half predicate "would essentially output always 0 or always 1".

Yao (FOCS 1982, doi:10.1109/SFCS.1982.45) is cited for next-bit unpredictability ⇔
pseudorandomness; it is not in the Master Catalog (recorded in docs/doi-verification.json).
Goldreich–Levin (STOC 1989, doi:10.1145/73007.73010, CL10298) is cited as the general
construction and is already run in Exhibit 07; it was not rebuilt here. All three DOIs were
checked in OpenAlex on 2027-01-01. IACR was not contacted. No text from the papers is quoted
on the page.

## Group

RFC 3526 §3, the 2048-bit MODP prime (a safe prime, p = 2q + 1). RFC 3526 pairs it with
g = 2, but p ≡ 7 (mod 8), so 2 is a square and generates only the subgroup of squares;
x ↦ 2^x is then not a permutation of [1, p − 1], which Theorem 2 needs. The page uses the
smallest primitive root, **g = 11** (2, 3, 5 and 7 are squares; so are their products
4, 6, 8, 9, 10). The page recomputes 2^q = 1, 11^q = p − 1 and 11² = 121 live (claim
`bm-group`); the unit test runs Miller–Rabin on p and q and checks 3–10 are not primitive.

One 2048-bit exponentiation costs about 20 ms in V8, so the PRG game uses 4-bit outputs
(three exponentiations per generator sample) and the hybrid ledger shares one generator
sample across all five hybrids per trial. Each hybrid's samples still have exactly that
hybrid's distribution; only the estimates are correlated, which the page states.

Act B uses a toy safe prime instead: p = 1,048,343 (the largest safe prime below 2^20),
g = 5 (smallest primitive root), so brute force can check every answer and products stay
below 2^41 in ordinary numbers.

## Known-answer values

Blum and Micali publish no test vectors, and no worked numeric example was found in the
paper. **Every pinned value was derived by a separate, independent program:**
`python3 -I tools/derive-blum-micali-vectors.py` (also kept at
`/tmp/crypto-lab-hidden-bit/derive-blum-micali-vectors.py` during the build). It shares no
code with the TypeScript. It prints:

- the seed SHA-256("crypto-lab-hidden-bit:blum-micali:fixed-seed:v1") mod (p − 1) + 1,
  x₁ = 11^seed mod p in full, the 32 chain bits, the 8- and 32-bit emitted outputs, the
  parity chain and the counter chain;
- the toy instance y = 5^777777 mod p = 917638 and its Lemma 1 bits (20 steps).

The page compares its own chain with the pinned bits and x₁ (verdict `bm-vector`); the unit
tests compare everything; `e2e/blum-micali.spec.ts` derives the 32 bits a third time in
Node. Modular exponentiation and the Legendre symbol are cross-checked against
`@noble/curves` (`pow`, `Field`, `FpLegendre`) in the unit test.

## The negative claim (§4.1d)

"The least-significant bit of x is not hard-core for g^x." Scoped to that predicate, that
function and a primitive root g. The fixture is reachable from Act D's button: 24 fresh
exponents, exactly balanced over [1, p − 1] by count ((p − 1)/2 odd values), a sample
frequency test with a Wilson interval, and Euler's criterion on the public y predicting the
parity in every sample, cross-checked by the Jacobi symbol. The KAT strip stays green in the
same state. The limitation sentence is on the page under the verdict.

## Markers and mutations

Four verdict markers (`bm-vector`, `bm-inversion`, `bm-prg`, `bm-parity-check`) and six claim
markers (`bm-group`, `bm-stream`, `bm-reduction`, `bm-game`, `bm-hybrids`, `bm-parity`), each
covered by one entry in `mutations/registry.json` and killed in `e2e/blum-micali.spec.ts`.
Each mutation breaks the mechanism behind the marker (the iteration, the output order, the
Euler exponent, the root choice, the segment count, the adversary, the world ledger, Yao's
predictor, the Jacobi input, the parity predictor), not a display flag. The verdict walk
(`e2e/verdicts.spec.ts`) and the accessibility walk (`e2e/gate.ts`) visit every Exhibit 10
control.

## Other changes this panel required

- The exhibit strip has ten cells: one row of ten above 1040px, two rows of five to 561px,
  five rows of two below (`src/style.css`, `e2e/gate.ts`, `e2e/exhibit-strip.spec.ts`).
- `src/reading.json` gained the three papers above (the generated Further reading in README
  and index.html follow). `src/game/lecture/reading.test.ts` now lists six exhibit papers
  with their own check dates, and `src/game/lecture/reading.ts` refuses an exercise paper
  without a catalog id (Yao has none; no exercise reads it).
- `playwright.config.ts` reads an optional `HIDDEN_BIT_PORT` (default 4667, unchanged in CI)
  so a local session sharing the machine with another lab's build can use another port.
  This build used 4785.

## Baseline before the change, and notes found on the way

Recorded in the final report and in the commit message. Found while taking the baseline:

- The Python kit needs the `cryptography` package; the uv CPython 3.14 in the build
  container has none, so the 3.14 run used a venv with it installed. Not a lab defect.
- `e2e/lecture/lecture.spec.ts` rewrites `docs/evidence/lecture-exercises.json` on every
  run (new timestamp and sample counts). The file was restored after each local run rather
  than committed with fresh random samples.
- A Dependabot pull request (npm minor-and-patch group, 2027-01-01) failed its gate before
  this work started; it is unrelated and was left alone.

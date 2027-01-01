# Hidden Bit

## What It Is

Hidden Bit is a browser lab for the experiments behind IND-CPA, IND-CCA2, EUF-CMA, strong unforgeability, the PRP/PRF switching lemma, adjacent-hybrid proofs, hard-core predicates, target collision resistance, and the Blum–Micali pseudorandom generator. The **Challenge** workspace also runs visitor-written Python adversaries, including three fixed **real-vs-random-string (`IND$-CPA`)** exercises: real ciphertexts in one world and fresh uniform strings of the same length in the other. The lab runs real AES-128 ECB/CBC/CTR/GCM, RSA-2048 textbook/OAEP/PSS, ristretto255 ElGamal, secp256k1 ECDSA, and Ed25519 operations. Its hidden-bit guessing exhibits report the signed normalized estimate

$$
\operatorname{Adv}(A)=2\frac{\text{wins}}{\text{trials}}-1.
$$

The target-collision exhibit is a search game with no hidden coin, so it reports the adversary's raw win probability $p$, not the normalized guessing advantage $2p-1$.

AES CBC/CTR/GCM and RSA OAEP/PSS use WebCrypto with SHA-256 where the RSA construction requires it. RSA keys are generated once as extractable JWK material, so the same $n$, $e$, and $d$ also drive the inspectable textbook-RSA arithmetic. ElGamal, ECDSA, Ed25519, and AES-ECB use the Noble packages, pinned at `^2.4.0`. Their audits are older than that pin: [`@noble/curves`](https://github.com/paulmillr/noble-curves) records its latest independent audit "at version 2.3.0, in Aug 2026, by [Trail of Bits]" and [`@noble/ciphers`](https://github.com/paulmillr/noble-ciphers) "at version 1.0.0, in Sep 2024, independently, by [cure53]", so neither covers the shipped version and every primitive here is pinned to published vectors instead; ristretto255's hash-to-group uses SHA-512. [`@noble/ciphers`](https://github.com/paulmillr/noble-ciphers) is used for ECB because WebCrypto deliberately does not expose that unauthenticated mode; the implementation is still checked against FIPS 197.

The switching game's ideal permutation and ideal function are faithfully lazy-sampled mathematical oracles. Its GGM tree uses real AES block evaluations and a deliberately insecure comparison generator; it is a construction lesson, not a sampled security game. A separate proof lesson walks five adjacent AES hybrids, contrasts an exposed input predicate with the Goldreich–Levin inner product, and runs a bounded Rackoff-style reconstruction whose candidates are independently rehashed. This is not production crypto: keys live only in browser memory, deliberately vulnerable choices are teaching fixtures, trial counts are finite, and the interface exposes values a production system would hide.

## Exhibits

The page suggests a beginner path above the exhibits: 01 Hidden-bit game, 02 CCA2 oracle, 03 Signature oracle, then Challenge exercises H1 and H4. Exhibits 05, 07, 08 and 10 (the DDH reduction, the hybrid proof with Goldreich–Levin, target collisions, and the Blum–Micali generator) are marked Advanced.

1. **Hidden-bit IND-CPA game.** Pick RSA-OAEP, ristretto255 ElGamal, textbook RSA, or an AES mode; choose random guessing, re-encryption, or the chained-IV predictor; then run, stop, or step one real trial. The sealed coin, oracle transcript, trial tape, histogram, Wilson 95% interval, and complete ledger update together.
2. **Adaptive CCA2 oracle.** Submit a modified ElGamal or RSA-OAEP challenge. The oracle visibly refuses the exact challenge bytes. ElGamal's group-element malleation reaches advantage one; OAEP's decoder rejects the bit-flip tactic uniformly. The OAEP adversary then guesses, so a small run can show a positive 95% interval by chance; the page labels that result as a sample, not a break.
3. **Chosen-message signature oracle.** Produce multiplicative and blinding forgeries against textbook RSA, compare altered RSA-PSS and Ed25519 signatures, and compute ECDSA's $(r,n-s)$ twin. The same twin is checked by a plain verifier (`lowS: false`) and Noble's default low-S verifier, and each verifier's banner reports what that verifier actually returned — either can render the opposite outcome.
4. **PRP/PRF switching game and GGM tree.** Lazily sample an ideal $n$-bit permutation or function for selectable $8 \le n \le 20$. A collision-finding adversary is measured across growing $q$ and plotted against $q(q-1)/2^{n+1}$, with the expression also shown at $n=128$. Below the game, click paths in a three-level Goldreich–Goldwasser–Micali tree: $G(s)=\mathrm{AES}_s(0^{128})\parallel\mathrm{AES}_s(0^{127}1)$ produces two 128-bit child seeds; $G(s)=s\parallel s$ repeats every state and leaf bit. Selecting a path shows the full leaf state and its first bit; drawing a fresh seed updates both trees.
5. **Live reduction.** Wrap either public-oracle IND-CPA adversary inside a DDH distinguisher. The page measures both sides as signed estimates, $2\cdot\text{wins}/\text{trials}-1$ for $A$ and $\widehat{\Pr}[B=1\mid\text{DH}]-\widehat{\Pr}[B=1\mid\text{random}]$ for $B$, each with a Wilson 95% interval, and compares $B$ with $A/2$ through the signed gap $B-A/2$. The gap interval joins the two intervals end to end. The page gives a verdict only when that interval reaches no more than $0.1$ on each side of its middle; a wider interval that contains $0$ is reported as too small to tell, and an interval that leaves out $0$ raises an alarm. The identity $\operatorname{Adv}(B)=\operatorname{Adv}(A)/2$ holds for the true advantages; absolute values of finite estimates would turn noise into an apparent edge, so none are taken. Random guessing is labelled as the null control: its true advantage is $0$.
6. **Multi-key rare-signal toy.** Choose independent user instances, queries per user, and a per-query tagged reveal chance. A shared challenge bit becomes known if any signal appears; otherwise the adversary guesses. Run a sample game and compare the exact toy advantage $1-(1-\epsilon)^Q$ with the union ceiling $\min(1,Q\epsilon)$ for total opportunities $Q$. This is an abstract game, not AES, an IND-CPA experiment, or a claim that every real multi-user bound scales by $Q$. If a single-key bound already accounts for queries, do not count them again.
7. **Adjacent hybrids and a hard-core predicate.** Advance only from $H_i$ to $H_{i+1}$ while the ledger classifies exact rewrites, the symbolic AES-PRP assumption, and the switching bad event $q(q-1)/2^{129}$. Executable real-AES and lazy-oracle checks expose deterministic caching, clone safety, and forced-collision policy. Then inspect the conditional counterexample $F(x,r)=(f(x),r)$, where the input predicate $r_0$ is public, and run a bounded Goldreich–Levin reconstruction for $\langle x,r\rangle \bmod 2$. The decoder receives only the public image, access to an artificial biased-predictor oracle, and an independent preimage verifier; it never receives $x$.

8. **Target collisions and the order of play (S09).** One small keyed family, $H_s(x) = h(x \oplus s)$, is played as two state machines. Target-first, the adversary commits $x$ before the key exists and the machine refuses a second target, a target after the key, and a partner equal to $x$; key-first, the key is published before any input is chosen and choosing early is refused. The planted family ($h$ = identity except one colliding pair at $\{0x0F, 0xF0\}$) separates the orders by exhaustive count: with its fixed $0xF0$ target, plant-shift wins every key-first game and only 2 of 256 target-first games. Mask symmetry separately shows that the family-level target winnability is 2 of 256 keys for every fixed target. The nibble-fold control has fifteen partners everywhere, so the exhaustive scan wins both orders; the direct planted-pair strategies lose both, keeping selected-strategy outcomes separate from family winnability. A signed (key, digest) pair panel explains why hash-then-sign with a committed message makes the forger face exactly the target-collision order, and every exact-analysis chance is a complete count over the key space, with a separate bounded sampler bracketed by Wilson intervals.

9. **Challenge.** Write Python code for fifteen lecture-note games and three original real-vs-random-string exercises; each card states its oracle and return contract. In the original three, write `def adversary(oracle) -> int:`, query `oracle.encrypt(message)`, and return a real-vs-random-string guess. These exercises use AES-ECB, a uniformly sampled permutation on 4-bit blocks, and a one-byte XOR construction that preserves a plaintext bit. Each distinguishing trial gets fresh secret state, a fair challenge bit, and a fresh Python program namespace inside an isolated worker; all queries within that trial share its key and bit. The worker can stay warm between successful games, so imported-module state is not promised to reset. The original three start with a blind guess, and every lecture starter also has no attack logic. Public worked answers give exact one-query calculations and stronger exposed-bit examples. Complete preset distinguishing batches report success, signed normalized advantage, a Wilson interval, and a per-world guess table. The four collision exercises use `def attack(oracle) -> dict[str, bytes]:`, return `x1` and `x2`, and report raw success with a Wilson interval. Any failed or stopped game invalidates the batch estimate. Same-code batch history makes repeated attempts visible, and a completed experiment can be exported as JSON. The original three exercises' real-vs-random-string (`IND$-CPA`) contract differs from Exhibit 01's left-or-right interface. [Open the Challenge](https://systemslibrarian.github.io/crypto-lab-hidden-bit/#challenge) or use the [classroom worksheet and instructor notes](docs/student-adversaries.md).

10. **Blum–Micali generator.** Four acts on one idea: a one-way permutation plus a hard-core bit is a pseudorandom generator. *Act A* iterates $x_{i+1}=g^{x_i} \bmod p$ over the RFC 3526 2048-bit MODP prime with $g=11$ (the published $g=2$ is a square for this $p$; the page shows $2^q=1$ and $11^q=p-1$ live) and emits $B(x_i)=[x_i\le (p-1)/2]$ last-first, as Blum and Micali do; a fixed-seed chain is checked against an independent Python derivation. *Act B* runs the paper's reduction on a toy safe prime ($p=1{,}048{,}343$, $g=5$): Lemma 1 with a perfect predictor for $B$ recovers $x$ from $g^x$ one bit per square root, and Theorem 3 does it with predictors right on only 3/4 or 5/8 of the group, by segment guessing and Lemma 2 majority votes; every recovered exponent is verified and compared with brute force. *Act C* plays the real-or-random game on 4-bit outputs against three named adversaries, beside Blum–Micali's own §2.1 counter generator (labelled BROKEN), and runs Yao's hybrid argument: it measures the adversary on $H_0,\dots,H_4$, finds the largest hop, builds the next-bit predictor from it and measures that predictor on fresh output. *Act D* is this exhibit's negative claim (below).

The chained-IV CBC fixture is the lab's negative claim: random guessing and re-encryption can both flatten while all three KATs pass, yet the BEAST-style IV predictor still reaches advantage one. A near-zero measurement means those adversaries failed; it is not evidence of IND-CPA security.

Exhibit 10 adds a second, scoped negative claim: **the least-significant bit of $x$ is not hard-core for $g^x$.** It is exactly balanced over $[1,p-1]$ and passes a frequency test on fresh samples, yet Euler's criterion on the public $y=g^x$ (cross-checked by the Jacobi symbol) predicts it in every sample, with no discrete logarithm. The claim concerns that one predicate, $f(x)=g^x \bmod p$ and a primitive root $g$; it says nothing about $B$, other predicates, or other one-way functions.

## When to Use It

Use this lab to learn how game-based definitions constrain an oracle, how an advantage estimate is assembled, how a chosen-ciphertext or chosen-message attack crosses a definition boundary, what a reduction actually does with an adversary, and why a proof must account for every adjacent game change.

Do not use it to assess TLS, Signal, a deployed key-management system, or a protocol implementation. Do not treat a flat histogram, a small-domain reconstruction, or one successful random run as a proof. The lab covers neither proof assistants nor symbolic analysis, CCA1, NM-CPA, nor KEM definitions. Visitor-authored Python is supported in the bounded Challenge workspace for its eighteen listed exercises; the other exhibits use their named built-in adversaries.

The Challenge workspace is for practice. Its oracle interface does not provide the secret key or challenge bit, and the runner applies query, input, trial-count, and time limits. Public worked solutions and post-game reveals are teaching aids; the page does not provide private assessment or verify independent authorship. A person controlling their browser can inspect or modify the host page. Instructors should assess the code and explanation alongside the measurements.

## Live Demo

[Open Hidden Bit on GitHub Pages](https://systemslibrarian.github.io/crypto-lab-hidden-bit/).

The built-in experiments and student-game runner execute locally in the browser. The project has no grading or telemetry backend.

## What Can Go Wrong

- **Deterministic encryption leaks equality.** Textbook RSA and AES-ECB let re-encryption identify the challenge exactly.
- **Predictable CBC IVs leak the first block.** Chaining the previous ciphertext tail into the next IV gives the BEAST-style adversary a chosen-plaintext equality test.
- **Malleable ciphertexts defeat the CCA game.** ElGamal permits a related ciphertext whose decryption reveals a related group element even though the exact challenge is refused.
- **Algebraic signatures invite forgeries.** Textbook RSA signatures preserve multiplication and blinding.
- **ECDSA has two valid $s$ values.** A plain verifier accepts $(r,n-s)$; canonical low-S verification removes that encoding malleability. [BIP-146](https://github.com/bitcoin/bips/blob/master/bip-0146.mediawiki) is a closed proposal that documents the rule and its relay-policy history, not a claim that this lab implements Bitcoin consensus.
- **Finite samples fluctuate.** Every advantage estimate carries a Wilson 95% interval; the switching chart uses a separately displayed conservative alarm tolerance.
- **The game definition changes the question.** The three original student exercises use real-vs-random-string (`IND$-CPA`): real ciphertexts versus fresh uniform strings on every call, including repeated messages. The original IND-CPA exhibit compares encryptions of a chosen left or right message. A claim about one game must identify its oracle and resources. Within each of these distinguishing trials the key and challenge bit are fixed; between trials both are fresh. The lecture exercises state their own game definitions; their collision games have no hidden bit.
- **A reference formula belongs to a reference attack.** The toy-ECB prediction $p=31/32$, $\operatorname{Adv}=15/16$ describes the one-query repeated-block program. The exposed-bit prediction $p=3/4$, $\operatorname{Adv}=1/2$ describes its one-query program. A two-query XOR test exploits the fixed mask, while eight low-bit checks exploit independent random-world bits; each specified strategy has $p=511/512$ and advantage $255/256$. Those calculations are not upper bounds for arbitrary code.
- **Dropping failed games can manufacture success.** Rule (b) invalidates the entire preset batch after any error, timeout, invalid query or guess, or cancellation. Completed counts remain diagnostic; no estimate or confidence interval is reported for the selected prefix. The worksheet gives the exact abstaining program and the 1,000-game regression scenario.
- **Selecting a favorable rerun changes the evidence.** The page counts attempted, completed, failed, and stopped batches for the same exact code and construction during the current session. Settings changes and editing away and back do not erase those counts. Reloading clears them, and changed source text creates a distinct entry. The history is a teaching aid; a single-batch 95% interval does not adjust for choosing among repeated attempts.
- **Single-key claims need their own multi-key analysis.** The toy's $Q\epsilon$ ceiling is a union bound on its independent, publicly marked rare events. Real security definitions and reductions may have different resource accounting and tighter bounds. See Bellare, Boldyreva and Micali, [*Public-Key Encryption in a Multi-User Setting*](https://cseweb.ucsd.edu/~mihir/papers/musu.pdf), and Bose, Hoang and Tessaro, [*Revisiting AES-GCM-SIV: Multi-user Security, Faster Key Derivation, and Better Bounds*](https://eprint.iacr.org/2018/136).
- **Winning one order of play says nothing about the other.** Collision resistance hands the adversary the key before it picks anything; target collision resistance makes it commit the target first. On the planted toy, both the direct planted-pair strategy and the exhaustive scan win target-first for 2 of 256 keys and key-first for all 256; the committed target therefore survives 254 of 256 target-first keys. This fixed, length-preserving 8-to-8-bit model illustrates challenge order only. It is not a UOWHF construction, an asymptotic separation proof, or evidence about real hashes; see the exhibit's guard rails and the [UOWHF survey](https://doi.org/10.1007/978-3-030-71522-9_624).
- **A broken generator defeats the tree construction.** With $G(s)=s\parallel s$, all input paths have the same leaf state and bit. The AES-based generator is a length-doubling PRG candidate under the AES-128 PRP assumption; its one sample of distinct-looking branches is not a security proof.
- **Endpoint comparisons can hide an unjustified proof step.** The guided ledger permits only the canonical $H_0$-through-$H_5$ prefix and keeps the AES-PRP term symbolic. The displayed switching contribution counts distinct inputs and uses the 128-bit bound $q(q-1)/2^{129}$.
- **One-wayness does not hide every input predicate.** Conditional on $f$ being one-way, $(f(x),r)$ remains one-way as a function of $(x,r)$, but the input predicate $r_0$ is copied into its output. The eight-bit SHA-256 fixture is exhaustible, so it is not evidence that the fixture is one-way.
- **The reconstruction begins with a predictor premise.** The artificial predictor is stipulated for one fixed $x$, ignores $y$, and is wrong only at the all-zero $r$. Its bias is exhaustively audited; it is not learned, not a SHA-256 attack, and not evidence that a useful predictor exists. Goldreich–Levin concerns a one-way-function family indexed by a security parameter and a probabilistic polynomial-time predictor with non-negligible advantage, none of which an eight-bit run establishes.
- **A balanced bit is not a hard-core bit.** The parity of $x$ is half ones and half zeros, and $g^x$ reveals it through Euler's criterion. Hard-core means hard to predict *given $f(x)$*, not merely unbiased.
- **The iteration function matters as much as the predicate.** Blum and Micali's own §2.1 example keeps the half predicate but steps $x \mapsto x+1$; its output is one constant run, and the run test wins almost every game. Their theorem needs a one-way permutation and a predicate hard-core for it.
- **A published generator is not always a primitive root.** RFC 3526 pairs its 2048-bit prime with $g=2$, which generates only the squares, so $2^x$ is not a permutation of $[1,p-1]$. The exhibit uses $g=11$ and shows why.
- **The toy reduction is a check, not a proof of hardness.** Act B's prime has twenty-bit exponents so that brute force can confirm every answer, and its predictors are stipulated from a lookup table the inverter never sees. Nothing on the page measures discrete-log hardness in the 2048-bit group; it is assumed.

### Target-collision sources and limits

- Moni Naor and Moti Yung, [_Universal One-Way Hash Functions and Their Cryptographic Applications_](https://dl.acm.org/doi/10.1145/73007.73011), STOC 1989, pp. 33–43.
- John Rompel, [_One-Way Functions are Necessary and Sufficient for Secure Signatures_](https://dl.acm.org/doi/10.1145/100216.100269), STOC 1990, pp. 387–394.
- Phillip Rogaway and Thomas Shrimpton, [_Cryptographic Hash-Function Basics_](https://www.iacr.org/archive/fse2004/30170373/30170373.pdf), FSE 2004, pp. 371–388.
- Mihir Bellare and Phillip Rogaway, [_Collision-Resistant Hashing: Towards Making UOWHFs Practical_](https://eprint.iacr.org/1997/009), CRYPTO 1997, pp. 470–484.

The signature lesson concerns an outsider who receives a message fixed before the per-message hash key is chosen, and the key must be signed with the digest. It does not establish non-repudiation against a malicious signer: a signer who chooses the key first may find a collision and later claim either message. The planted browser family is a finite order-game fixture only; its exhaustive counts do not establish computational security.

### GGM sources and limits

- Goldreich, Goldwasser, and Micali, [_How to Construct Random Functions_](https://www.wisdom.weizmann.ac.il/~/oded/ggm.html), *Journal of the ACM* 33(4), 1986 (author's paper page and final text).
- Katz and Lindell, [_Introduction to Modern Cryptography_, revised third edition](https://www.routledge.com/Introduction-to-Modern-Cryptography-Revised-Third-Edition/Katz-Lindell/p/book/9781032496795), 2025, §8.5.

The formal construction consumes one input bit per tree level; for a 128-bit input it needs 128 levels, whereas this page displays only three. Truncating a secure pseudorandom function's 128-bit output to its first bit preserves the computational indistinguishability property. The example's root is displayed, so visitors can compute every leaf; it does not demonstrate secret-key security. The AES primitive and theorem assumption do not make the deliberately repeated-seed branch secure.

### Hybrid and hard-core sources and limits

- Oded Goldreich and Leonid Levin, [_A Hard-Core Predicate for all One-Way Functions_](https://www.wisdom.weizmann.ac.il/~/oded/gl.html), STOC 1989.
- Oded Goldreich, [_Modern Cryptography, Probabilistic Proofs and Pseudorandomness_](https://www.wisdom.weizmann.ac.il/~oded/PDF/mcppp-v2.pdf), Appendix C.2.
- Mihir Bellare and Phillip Rogaway, [_The Security of Triple Encryption and a Framework for Code-Based Game-Playing Proofs_](https://eprint.iacr.org/2004/331), and Victor Shoup, [_Sequences of Games_](https://eprint.iacr.org/2004/332).
- Mike Rosulek, [_The Joy of Cryptography_, adjacent hybrids and the three-hop maneuver](https://joyofcryptography.com/provsec/#sec.three-hop).

The browser fixes $n=8$, caps the sample family and reconstruction work, and uses fresh uniform WebCrypto bits. The bounded decoder enumerates every $\sigma$ guess, takes coordinate-wise majorities, deduplicates the list, and verifies candidates by recomputing the public image. It may honestly miss; the page makes at most one fresh retry and reports both attempts and total predictor queries. Those caps and the retry are teaching controls, not theorem parameters or a claim about asymptotic success.

## Challenge evidence and reuse

Choose the trial count before running. **Step one** is diagnostic; a batch requires 10–1,000 games and stops at the first failure. Rule (b) keeps completed, error, and interrupted counts separate and suppresses the whole batch's estimates if any game fails or the run is stopped. In particular, the program that queries the exposed-bit oracle, throws when the low response bit is zero, and otherwise returns zero completes only correct guesses. Those selected wins cannot justify an advantage estimate. The browser regression deliberately supplies 20 such wins followed by an abstention in a requested 1,000-game batch and checks for 21 attempted games, 20 completed, 1 error, and no estimate. See the [complete example and reasoning](docs/student-adversaries.md#fixed-batches-and-failures-rule-b).

For distinguishing games, the per-world table counts both possible guesses for each actual bit and displays each denominator. It reports the signed conditional gap

$$
\widehat\Delta=\widehat{\Pr}[b'=1\mid b=1]-\widehat{\Pr}[b'=1\mid b=0].
$$

This can differ from $2\widehat p-1$ in a finite batch because the fair coin need not produce equally many games in each world. Both signs are retained. Missing denominators are explicit, and incomplete runs have no conditional estimate. The Wilson interval displayed beside the win-rate statistic is not an interval for the difference of conditional rates.

In the shared JavaScript compatibility runtime, every student game creates a fresh opaque-origin iframe and worker. (Python keeps one opaque-origin iframe and worker per page, because Pyodide takes seconds to start; each game gets a fresh Python namespace, a time limit terminates the worker, and the same `connect-src 'none'` applies; see [`e2e/python-runtime.spec.ts`](e2e/python-runtime.spec.ts).) The host retains the key, hidden bit, and later reveals; the worker gets only the advertised oracle interface and public execution metadata. The frame's CSP blocks network access. Browser tests execute `fetch`, `importScripts`, and `WebSocket` inside student code and check that each is blocked without an outgoing request or socket. JavaScript success, error, timeout and cancellation paths remove its frame and worker. Python successful games reuse the host with a fresh namespace; errors, timeouts and cancellation terminate it. These checks are in [`e2e/student-runtime.spec.ts`](e2e/student-runtime.spec.ts).

A completed batch or single game can be downloaded as JSON with the current source, construction, settings, trial counts, session batch history, and last completed trace. Eligible batch statistics are included; a single-game export has none. Editing retires the previous result. The record supports a classroom hand-in together with the student's calculation and explanation; it does not verify authorship or archive every earlier transcript.

The reusable workspace has one canonical implementation under `src/experiments/`, with the code runtime under `src/student/`. The **root** `crypto-lab-hidden-bit` package exports `crypto-lab-hidden-bit/experiments` and `crypto-lab-hidden-bit/experiments/style.css`; Hidden Bit supplies adapters for its eighteen exercises. See [Shared student workspace package](docs/shared-package.md) for installation, exact version pinning, and the adapter contract. Distinguishing adapters report signed normalized advantage; forgery adapters report raw success and a Wilson interval without a guessing-advantage label.

The [challenger review response](docs/review-response.md) records the abstention rule, null-control results, named checker mutations and their failing assertions, isolation tests, and package decision.

The workspace opens on fifteen **lecture-note exercises**. After them come the original AES-ECB exercise and a **warm-up section** holding the two toy-parameter exercises: toy 4-bit ECB and the exposed-bit toy. Their cards say they are for practising oracle queries, while the lecture-note exercises use full-size primitives and test how they are composed. The lecture-note exercises are:

- **PRF games H1–H6:** M ⊕ K; π(M ⊕ K) with a public π; E_K(M) ‖ E_K(M̄); two-round Feistel; HMAC ‖ 0x00; FF1 on six decimal digits (a generic birthday distinguisher, with batched queries).
- **Encryption games H7–H9, H14–H15:** left-or-right ECB; XOR-chain; CBC with a chained IV; the NSA's Dual Counter Mode in both of its variants, with the secrecy attacks of Donescu, Gligor and Wagner ([“A Note on NSA's Dual Counter Mode of Encryption”](https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf), 2001; MAC Race has the integrity attacks). For Variant 2 the note gives a sufficient event of probability 1/8. The exact header-alignment probability is 1/4, giving attack advantage at least 1/4−2^-128; off-alignment coincidences are not excluded. This is a lower-bound claim, not an exact AES probability.
- **Collision games H10–H13:** MD with a public π; MD with a planted fixed point; h = E_x(v); Davies–Meyer on DES.

The menu lists them in number order, H1 to H15, one section per topic; H14–H15 have their own Dual Counter Mode section after the collision games.

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU). The exercises build on Mihir Bellare's public [lecture notes and videos](https://cseweb.ucsd.edu/~mihir/teaching.html) (UCSD CSE 207). Each card states the construction with a fresh diagram, the game, the query budget and the theoretical value, and opens with a starter that has no attack logic. Each exercise supplies Python and JavaScript worked sources; the production Challenge shows its Python version behind **Show solution**. The exercises are done in class for no credit, and Prof. Hoang confirmed that revealing solutions is fine. The reference, guessing and sound-control attacks are tested through the shared workspace in both runtimes. The production editor is Python-only; JavaScript compatibility is exercised in a test-only fixture. Interval arithmetic and attack correctness have separate checks, because a correct 95% interval can exclude the theoretical value in a particular random run. See [Lecture-note exercises](docs/lecture-exercises.md) for the measurements and the fail-closed tests.

**The Challenge editor uses Python.** Synchronous annotated programs receive actual oracle answers through CPython in the browser (Pyodide, self-hosted and loaded only on first Run). Legacy asynchronous Python programs remain supported. Each game has a fresh namespace; the page enforces startup and trial deadlines outside the worker. The exercises are meant to run in three steps: on paper in class with the [student worksheet](https://systemslibrarian.github.io/crypto-lab-hidden-bit/worksheets/) ([instructor version with solutions](https://systemslibrarian.github.io/crypto-lab-hidden-bit/worksheets/instructor.html)); in code at home, in the page or with the take-home [Python kit](python/) (`python run_game.py H14 my_attack.py`); and as a demo in class, from a **Share my solution** link that carries the program in the URL fragment only.

The page has no instructor exercise-authoring form, roster, or grading service. A one-screen Python quick reference appears above the editor. The shared package retains the JavaScript primer for the four permitted dual-language consumers.

## Real-World Usage

Modern encryption APIs randomize ciphertexts and authenticate them because deterministic equality and malleability are directly exploitable. RSA-OAEP and RSA-PSS encode those protections around RSA; AES-GCM combines confidentiality with authentication; canonical low-S policies remove one ECDSA encoding ambiguity. Production protocol claims still require a complete protocol model, assumptions, implementation review, key lifecycle, and side-channel analysis beyond this page.

## How to Run Locally

Requires Node.js 22.12 or newer.

```bash
npm ci
npm run dev
```

Vite prints the local development URL. The production preview used by Playwright runs on the repository-specific port `4667`.

## Build & Verify

```bash
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:a11y
npm run test:mutations
npm run test:mutations:challenger
python -m unittest discover -s python/tests -v
python tools/check-python-cli.py
```

The December 10 Challenge revision contains **332 unit tests in 30 files**, **144 browser tests**, **22 Python test groups**, **82 registered source mutations** (62 rendered-verdict and 20 challenger/lifecycle cases), and **23 failure-classification fixtures**. The December 23 review added a timing check and a 1,000-call limit for H6 and a separate-process runner for the Python kit; the suites now count **350 unit tests in 31 files**, **146 browser tests**, **36 Python tests** and **85 registered source mutations** (three new challenger cases for H6). The shared page layout then brought them to **351 unit tests in 31 files**, **154 browser tests** and **87 registered source mutations** (two for the package versions in the scope note). The January 2027 Blum–Micali extension (Exhibit 10) was measured in full local runs before and after: **388 → 409 unit tests (35 → 37 files)**, **162 → 168 browser tests**, **36 Python tests** unchanged on CPython 3.13 and 3.14, and **64 → 74 registered rendered-verdict and measurement mutations** beside the unchanged **23 challenger mutations** and **23 failure-classification fixtures**. These are suite counts, not a substitute for observed results. The [rollout verification record](docs/rollout-verification.md) distinguishes the full browser run, the repaired affected tests, all 82 independently post-validated local mutation cases, and the still-required CI and live-deployment gates. Existing cryptographic known-answer vectors and coverage thresholds are preserved.

The unit gate checks the cryptographic and game logic, including published known-answer cases for FIPS 197 AES-128, RFC 6979 P-256 ECDSA, and RFC 8032 Ed25519. Coverage is measured over `src/game/`, `src/schemes/`, `src/adversaries/`, `src/prf/`, `src/proofs/`, `src/reduction/`, and `src/kats.ts`. The enforced baseline is 90% statements, 80% branches, 90% functions, and 90% lines. The editor and presentation code are outside that coverage scope; browser tests exercise their behavior, and separate wire-format unit tests exercise the runtime's accepted values.

The Playwright gate includes truth and workflow claims (`e2e/claims.spec.ts`), marker coverage and branching (`e2e/verdicts.spec.ts`), WCAG state walks (`e2e/a11y.spec.ts`), student workflows and accounting (`e2e/student.spec.ts`), runtime isolation and transport (`e2e/student-runtime.spec.ts`), and failure-selection, batch-history, and per-world checks (`e2e/student-review.spec.ts`). It builds before serving, drives real controls at desktop and 380 px, requires zero WCAG 2.1 A/AA violations, inspects axe's incomplete bucket, and independently checks text contrast, control-boundary contrast, reduced motion, reflow, focus targets, scroll regions, and hidden states.

The independent student challenger tests in [`src/game/student-evidence.test.ts`](src/game/student-evidence.test.ts) check more than the rendered labels: committed-bit scoring, fresh keys and bits, within-game key reuse, real AES outputs against Node's crypto implementation, exact small-domain outcomes, and a tests-only null control in which both worlds return uniform output. The separate `test:mutations:challenger` command patches the challenger itself and requires those independently specified checks to reject the fault. This supplements the rendered-marker mutation gate described below; changing the displayed answer alone does not test the hidden checker.

### Initial page and deferred Python runtime

The shared component identifies release `2026.12.29.1` and pins Pyodide `314.0.8`. Consumers also pin the full reviewed Git commit. The production page requests no Python runtime file before the first Run. Actual request observations compare this revision with the unchanged baseline `ea0a377450152d970bb4e7237d289b0d699e54c2` using the same build toolchain:

| Assets | Raw bytes | Gzip estimate, bytes |
| --- | ---: | ---: |
| Baseline initial HTML, JavaScript and CSS | 440,783 | 133,630 |
| Revised initial HTML, JavaScript and CSS | 431,247 | 131,486 |
| Initial difference | −9,536 | −2,144 |
| Deferred Python runner chunk | 26,291 | 9,331 |
| Deferred five Pyodide assets | 13,411,533 | 6,299,081 |

The interface adds controls and reading metadata; moving the Python runner out of the initial bundle produces the net initial reduction. Four unchanged font requests are recorded separately. Gzip uses level 9 with a fixed timestamp and is a compression estimate, not a measurement of GitHub Pages response headers or download time. The [machine asset record](docs/evidence/rollout-assets.json) gives individual filenames, hashes and methodology. Both system-preference checks kept the document exactly 380 pixels wide; 108 measurements across actual ready, running, met, retired, missed and error states had a minimum text/icon contrast ratio above 7.16.

### Every rendered verdict and every rendered number is mutation-covered

A verdict is real only when it can be forced false and something goes red. This
lab shipped one that could not.

Exhibit 03's two ECDSA verifier banners — `PLAIN VERIFIER: ACCEPTED` and
`LOW-S VERIFIER: REJECTED` — were **string literals**. The cryptography behind
them was entirely real, and their outcomes were genuinely computed: `forgery.ts`
called both verifiers and wrote their real results into the transcript. The
banners just never read them. Forcing the plain verifier to enforce low-S made
it reject the `(r, n - s)` twin — collapsing the whole point of the exhibit —
and the page still rendered `PLAIN VERIFIER: ACCEPTED`, in alarm red, beside its
own computed `plainVerifier: rejected`, with all ten claims tests green. Both
banners now branch on the verifiers' real return values, and either can render
the opposite outcome.

Coverage is derived by **walking the rendered page**, never from a list of
exhibits, because a list is a self-report:

- every rendered verdict carries a `data-verdict` marker and every rendered
  measurement carries a `data-claim` marker. Both families are judged on the
  same terms, because a number painted with no mutation behind it is exactly as
  unchecked as a verdict painted with none — and it is the easier mistake to
  make, since a number does not look like a claim;
- `npm run test:verdicts` fails on a marker of either family with no mutation in
  `mutations/registry.json`, and fails on verdict words, verdict styling **or a
  measurement** rendered outside a marker — with a test that injects a raw
  unmarked banner and a raw unmarked stat the way a careless builder would, so
  the check is known to be able to fail;
- a marker's text and its state are ONE claim. `expectVerdict` asserts the
  words, the `data-tone`/`data-state` value, and — by flipping the attribute in
  place and re-reading the computed painting — that the state is one the
  stylesheet actually paints. A recorded kill that does not go through that
  helper (or `readClaim`, for a measurement) fails the build: before this, the
  rule asked only that the spec *mentioned* the marker id, and a mention is not
  an assertion;
- **that rule is enforced at runtime, not by reading spec source.** Requiring
  the call as *text* was the same defect one level down, and it was defeated
  three ways across this fleet's verdict-gated labs: comment the call out and
  the text survives inside the comment; keep the call and feed it values read
  off the page in the same test; leave an unrelated call elsewhere in the file.
  So each helper now writes the `(test title, marker id)` pair it actually
  **executes** to a run-scoped sink under `test-results/`, cleared at the start
  of every run, and `e2e/global-teardown.ts` reads them back after the last test
  and fails the run when a recorded mutation's pair never appeared. Where the
  record pins `asserts`, the `(text, state)` the test passed must be the pair
  pinned at that POSITION — which is what refuses an expectation read off the
  page under test. Position rather than membership, because a killing test that
  walks two branches hands the helper two pairs, and under a mutation that
  merely *swaps* those branches a page-derived argument hands back the same two
  pairs in the opposite order: a set comparison sees nothing wrong and the
  escape survives. **The stated limit:** a `data-claim` oracle recomputes its
  expectation from the run — a Wilson interval, an exact collision probability —
  so there is no honest literal to pin for one, and a tautological *measurement*
  oracle is caught by the mutation sweep reporting a survivor rather than by the
  coverage rule;
- **a measured row is bound to its own run, not only to itself.** The switching
  table's oracle used to check each row's internal consistency — measured
  advantage against the Wilson estimate of that row's own wins and trials — which
  a row copied from another q satisfies by construction, because it is the same
  row. Replicating one measurement across the whole curve, with only `q` and the
  bound corrected, left the suite green while the page rendered identical rows
  under *"N q values, M trials each"*. Each row is now also compared with the
  birthday collision probability at ITS q, within that row's own rendered
  tolerance, and both of the caption's numbers are read back out of the caption
  and checked against the table. That mutation is recorded as
  `curve-replicates-one-measurement`;
- the walk that all of those rules enumerate over, `driveEveryState`, visits
  **every option of the built-in exhibit controls listed below** — each control
  on its own, not the cross-product. Seven CPA schemes, three adversaries, five
  signature tactics, both CCA2 schemes, both reduction adversaries, both ends of
  n, the step and stop buttons, every refusal and every retirement, every
  adjacent hybrid prefix, executable oracle checks, a fresh reconstruction,
  both target-collision families, all three target-collision strategies, all
  four key modes, both order games, the explicit no-answer forfeit, the spray
  refusal, fresh, retired and invalid sample states, and all three original student constructions with single games, completed batches, invalid input, errors, cancellation, worked answers and retirement. The separate lecture suite checks all fifteen lecture exercises. A state the walk never
  reaches is outside the set the coverage rules judge, however carefully those
  rules are written;
- `npm run test:mutations` applies the recorded mutations in `mutations/registry.json`
  and requires a **kill** for each: the
  unmutated baseline passing in the same run, and the failure being that
  marker's own assertion rather than a build error, a blank page, a timeout, or
  the whole suite going red.

Every run sets `CI=1`, which turns off Playwright's `reuseExistingServer`, so no
stale server on this lab's pinned port `4667` can answer for an unmutated
checkout and turn a real kill into a survivor.

In CI, `verdict-coverage` is its own job and both `deploy` and the Dependabot
auto-merge take `needs:` on it, so the gate sits between every trigger — a direct
push to `main` included — and the Pages deployment.

## Performance

Synchronous Python oracle calls require the browser's JavaScript Promise Integration capability; the pinned [Pyodide API](https://pyodide.org/en/314.0.8/usage/api/python-api/ffi.html#pyodide.ffi.run_sync) documents this boundary. The runner checks the capability and offers the Python kit if unavailable. Current application verification uses Chromium 158; no untested minimum Firefox or Safari version is claimed.

The default 200-trial built-in games are intended to complete interactively on a current desktop browser. RSA-2048 key generation happens once per page session and is shared by textbook RSA, OAEP, and PSS. Those built-in guessing games have a 5,000-trial cap. The Challenge separately allows at most 1,000 trials per run, with each exercise stating its own query budget and a four-second Python deadline per game. Each game has a fresh challenger and Python program namespace. A successful run may reuse its warm isolated worker; an error, timeout, cancellation, or retired run destroys that execution context before a later attempt. Runtime startup has a separate 90-second deadline. The hard-core lesson separately caps dimensions, subset XORs and reconstruction votes, then reports any retry work. Runtime still varies by browser, CPU, selected primitive, and query count.

## Primary Sources

- Shafi Goldwasser and Silvio Micali, [“Probabilistic Encryption”](https://doi.org/10.1016/0022-0000(84)90070-9), JCSS 28(2), 1984.
- Charles Rackoff and Daniel Simon, [“Non-Interactive Zero-Knowledge Proof of Knowledge and Chosen Ciphertext Attack”](https://doi.org/10.1007/3-540-46766-1_35), CRYPTO 1991.
- Mihir Bellare, Anand Desai, David Pointcheval, and Phillip Rogaway, [“Relations Among Notions of Security for Public-Key Encryption Schemes”](https://www.iacr.org/archive/crypto1998/14620526/14620526.pdf), CRYPTO 1998.
- Shafi Goldwasser, Silvio Micali, and Ronald Rivest, [“A Digital Signature Scheme Secure Against Adaptive Chosen-Message Attacks”](https://doi.org/10.1137/0217017), SIAM Journal on Computing 17(2), 1988.
- Mihir Bellare and Phillip Rogaway, [“The Security of Triple Encryption and a Framework for Code-Based Game-Playing Proofs”](https://eprint.iacr.org/2004/331), EUROCRYPT 2006.
- Victor Shoup, [“Sequences of Games: A Tool for Taming Complexity in Security Proofs”](https://eprint.iacr.org/2004/332), 2004.
- Oded Goldreich and Leonid Levin, [“A Hard-Core Predicate for all One-Way Functions”](https://www.wisdom.weizmann.ac.il/~/oded/gl.html), STOC 1989.
- Manuel Blum and Silvio Micali, [“How to Generate Cryptographically Strong Sequences of Pseudorandom Bits”](https://doi.org/10.1137/0213053), SIAM Journal on Computing 13(4), 1984.
- Andrew C. Yao, [“Theory and Application of Trapdoor Functions”](https://doi.org/10.1109/SFCS.1982.45), FOCS 1982.
- [FIPS 197: Advanced Encryption Standard](https://csrc.nist.gov/pubs/fips/197/final), [RFC 6979](https://www.rfc-editor.org/rfc/rfc6979), [RFC 8032](https://www.rfc-editor.org/rfc/rfc8032), and [RFC 3526](https://www.rfc-editor.org/rfc/rfc3526) (the 2048-bit MODP prime in Exhibit 10).

## Further Reading

<!-- BEGIN GENERATED FURTHER READING -->

The research papers and specifications behind this lab: where each construction comes from, the attacks and analyses that test it, and the standards it follows. Each note says what that source adds to this lab.

- **Exhibit 01.** Shafi Goldwasser and Silvio Micali, “Probabilistic encryption,” Journal of Computer and System Sciences 28(2), 1984, pp. 270–299. [doi:10.1016/0022-0000(84)90070-9](https://doi.org/10.1016/0022-0000(84)90070-9). Exhibit 01: Probabilistic encryption and the semantic-security (IND) definition that this lab's hidden-bit games measure; Exhibit 01 shows why deterministic textbook RSA and AES-ECB fail it, since re-encryption identifies the challenge exactly.
- **Exhibit 01, Challenge H9.** Mihir Bellare, Tadayoshi Kohno and Chanathip Namprempre, “Breaking and provably repairing the SSH authenticated encryption scheme: A case study of the Encode-then-Encrypt-and-MAC paradigm,” ACM Transactions on Information and System Security 7(2), 2004, pp. 206–241. [doi:10.1145/996943.996945](https://doi.org/10.1145/996943.996945). Exhibit 01, H9: Finds the SSH authenticated encryption mechanism of its day insecure and proves repaired versions meet new chosen-ciphertext privacy and integrity notions; H9 chains CBC IVs in the SSH-2 style, and Exhibit 01's chained-IV fixture chains them the same way.
- **Exhibit 02.** Daniel Bleichenbacher, “Chosen ciphertext attacks against protocols based on the RSA encryption standard PKCS #1,” Advances in Cryptology — CRYPTO ’98, 1998, pp. 1–12. [doi:10.1007/bfb0055716](https://doi.org/10.1007/bfb0055716). Exhibit 02: Chosen-ciphertext attacks against protocols based on the PKCS #1 RSA encryption standard, the attack class that Exhibit 02's CCA2 oracle lets students try against ElGamal and RSA-OAEP.
- **Exhibit 07, Exhibit 10.** Oded Goldreich and Leonid A. Levin, “A hard-core predicate for all one-way functions,” Proceedings of the Twenty-First Annual ACM Symposium on Theory of Computing (STOC ’89), 1989, pp. 25–32. [doi:10.1145/73007.73010](https://doi.org/10.1145/73007.73010). Exhibit 07, Exhibit 10: The inner product ⟨x,r⟩ is hard-core for the padded function (f(x),r) of any one-way f; Exhibit 07 runs its bounded reconstruction, and Exhibit 10 cites it as the general way to get the hard-core bit that Blum–Micali found specially for the discrete logarithm.
- **Exhibit 10.** Manuel Blum and Silvio Micali, “How to Generate Cryptographically Strong Sequences of Pseudorandom Bits,” SIAM Journal on Computing 13(4), 1984, pp. 850–864. [doi:10.1137/0213053](https://doi.org/10.1137/0213053). Exhibit 10: The generator this exhibit runs, the principal-square-root predicate B, the Lemma 1 and Theorem 3 reduction that Act B executes on a toy prime, and the Section 2.1 counter warning that Act C's broken generator reproduces.
- **Exhibit 10.** Andrew C. Yao, “Theory and application of trapdoor functions,” 23rd Annual Symposium on Foundations of Computer Science (FOCS 1982), 1982, pp. 80–91. [doi:10.1109/SFCS.1982.45](https://doi.org/10.1109/SFCS.1982.45). Exhibit 10: A generator that passes the next-bit test passes every efficient statistical test; Act C's hybrid ledger runs that argument and turns a distinguisher into a next-bit predictor.
- **Challenge H4.** Michael Luby and Charles Rackoff, “How to Construct Pseudorandom Permutations from Pseudorandom Functions,” SIAM Journal on Computing 17(2), 1988, pp. 373–386. [doi:10.1137/0217022](https://doi.org/10.1137/0217022). H4: Section 5 gives this two-round distinguisher before proving the three-round result under pseudorandom-function assumptions for the round functions.
- **Challenge H6.** Mihir Bellare, Viet Tung Hoang and Stefano Tessaro, “Message-Recovery Attacks on Feistel-Based Format Preserving Encryption,” Proceedings of the 2016 ACM SIGSAC Conference on Computer and Communications Security, 2016, pp. 444–455. [doi:10.1145/2976749.2978390](https://doi.org/10.1145/2976749.2978390). H6: It goes past distinguishing: on small domains it recovers messages from the FF1 and FF3 standards.
- **Challenge H7, H8, H9.** M. Bellare, A. Desai, E. Jokipii and P. Rogaway, “A concrete security treatment of symmetric encryption,” Proceedings 38th Annual Symposium on Foundations of Computer Science, 1997, pp. 394–403. [doi:10.1109/SFCS.1997.646128](https://doi.org/10.1109/SFCS.1997.646128). H7: Sections two and three define left-or-right security and relate it to encryption of random plaintext. This exercise uses that left-or-right definition. H8: The paper compares real encryption with encryption of random plaintext. This exercise instead compares real ciphertext with uniform ciphertext strings; the definitions must be kept distinct. H9: Its CBC analysis gives every message a fresh random IV, which is exactly what chaining the IV gives up.
- **Challenge H12, H13.** John Black, Phillip Rogaway and Thomas Shrimpton, “Black-Box Analysis of the Block-Cipher-Based Hash-Function Constructions from PGV,” Advances in Cryptology — CRYPTO 2002, 2002, pp. 320–335. [doi:10.1007/3-540-45708-9_21](https://doi.org/10.1007/3-540-45708-9_21). H12: It classifies the sixty-four single-block-length PGV constructions in the ideal-cipher model. Compare the missing feed-forward here with Davies–Meyer in H13. H13: It proves Davies–Meyer collision resistant when the block cipher is ideal. DES is not: its complementation property is what this attack uses.
- **Challenge H14, H15.** Charanjit S. Jutla, “Encryption Modes with Almost Free Message Integrity,” Advances in Cryptology — EUROCRYPT 2001, 2001, pp. 529–544. [doi:10.1007/3-540-44987-6_32](https://doi.org/10.1007/3-540-44987-6_32). H14: Compare DCM with the randomized per-message seed variant of IAPM, which encrypts the IV under an independent key. The paper also gives safe sequential-IV variants; a public counter alone is not the flaw. H15: Compare DCM with the randomized per-message seed variant of IAPM, which encrypts the IV under an independent key. The paper also gives safe sequential-IV variants; a public counter alone is not the flaw.

<!-- END GENERATED FURTHER READING -->

## Related Demos

<!-- BEGIN GENERATED RELATED DEMOS -->

- [RSA Forge](https://systemslibrarian.github.io/crypto-lab-rsa-forge/)
- [ECDSA Forge](https://systemslibrarian.github.io/crypto-lab-ecdsa-forge/)
- [KEM Trap](https://systemslibrarian.github.io/crypto-lab-kem-trap/)
- [Protocol Checker](https://systemslibrarian.github.io/crypto-lab-protocol-checker/)

<!-- END GENERATED RELATED DEMOS -->

### How the related labs connect to this one

- [RSA Forge](https://systemslibrarian.github.io/crypto-lab-rsa-forge/) focuses on RSA failure modes.
- [ECDSA Forge](https://systemslibrarian.github.io/crypto-lab-ecdsa-forge/) focuses on signature misuse and recovery.
- [Protocol Checker](https://systemslibrarian.github.io/crypto-lab-protocol-checker/) covers protocol reasoning outside this lab's scope.
- [KEM Trap](https://systemslibrarian.github.io/crypto-lab-kem-trap/) covers ML-KEM security boundaries.

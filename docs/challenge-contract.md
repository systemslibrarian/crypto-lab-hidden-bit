# Challenge contract — Hidden Bit

This migration preserves every existing cryptographic oracle, query budget, checker and published vector. All eighteen exercises remain: H1–H15 plus the original AES-ECB, small permutation and exposed-bit exercises. The panel is Python-only, with the established public worksheets and kit. The declared shared release is `2026.12.10.1`; downstream installations must also pin its full Git commit. Pyodide is exactly `314.0.8`.

## Game and language boundaries

The main kind is **Distinguish**, Advanced. A synchronous `def adversary(oracle) -> int:` returns exactly 0 or 1. Bit 1 means real and bit 0 means the card's comparison world, except H7's explicitly documented left-or-right convention. Keys and fair bits are sampled afresh for every independent game; queries within one game share its state. The PRF comparison is a persistent random function; the encryption comparison is fresh uniform ciphertext strings. These are distinct definitions. The original three games retain their own published predictions and limits.

The four existing collision exercises H10–H13 retain their established structured `attack(oracle)` contract, now annotated `-> dict[str, bytes]`: exactly `x1` and `x2`, two distinct candidate byte strings. Their kind badge is **Build**, and their checker tests the named public compression function. They have no hidden bit and report success probability. This preserves the existing exercises and worksheets; new Build adapters must use the rollout's explicit serialized-byte entry contract. Each card states candidate widths and public helper limit.

Oracle methods, argument widths, query counts and success rules are those in the existing per-exercise definitions and cards in `src/game/lecture/exercises.ts` and `src/game/real-random.ts`. No secret key, bit or random generator is passed into Python. The synchronous bridge suspends Python through Pyodide `ffi.run_sync` until the actual parent-side JavaScript promise resolves. Legacy asynchronous `attack` programs remain supported, with awaited methods; this compatibility does not add a JavaScript editor.

## Execution and results

Every Run captures source, exercise, language, trial count and optional prediction with a fresh random run identifier. An unchanged input event keeps a result; actual changes retire it and cancel active work. Active duplicate submissions are ignored; an intentional later Run starts new games. Cancelled, disposed, changed or superseded runs cannot repaint current state. Failed or stopped games remain diagnostic and invalidate batch statistics.

The page enforces startup and trial deadlines outside the Worker. Python's self-hosted assets load only on first Run, relative to the lab base. A failed download, startup, student exception, malformed return or timeout fails closed with its actual cause. Termination destroys the isolated host; the next attempt creates a clean Worker. Share links contain only source and its exercise/language context in the fragment, never private state or results, and never run automatically.

## Independent expectations

`python/fixtures/independent-oracles.json` freezes NIST/RFC outputs and separately derived adapter values, including multi-block inputs. `src/game/lecture/independent-fixtures.test.ts` and `python/oracle.py` reproduce the applicable twelve cases independently. The previous JS-generated vectors remain labeled parity checks. Additional shared fixtures exercise the actual H4, H7, H8 and H9 game adapters, including four-block inputs and state across two calls. Fixture generation imports no product code.

H15's header alignment probability is exactly 1/4. It guarantees, but is not necessary for, the ciphertext relation. Thus the attack has advantage at least 1/4−2^-128 and success at least 5/8−2^-129. The owner authorized this correction. A deliberately non-AES identity-permutation fixture disproves the converse without modifying production cryptography. The exact alignment condition, sound construction controls and cryptographic vectors remain tested.

The complete algebra, event table and independent counterexample are in [DCM probability derivation](dcm-probability-derivation.md).

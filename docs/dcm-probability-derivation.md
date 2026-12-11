# DCM Variant 2: alignment and attack probability

This independent derivation corrects the H15 secrecy exercise and the corresponding A8 integrity exercise in MAC Race. The owner approved the claim and owning-test corrections on 10 December 2026. It changes neither AES nor the DCM implementation, game budgets or published vectors.

## Source and sufficient event

P. Donescu, V. D. Gligor and D. Wagner, [*A Note on NSA’s Dual Counter Mode of Encryption*](https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf), 28 September 2001, §2.3, pp. 5–8, establishes a sufficient header-alignment event. Its three-zero-bit condition has probability 1/8. It does not establish that the attack rejects whenever that condition fails.

For the sequence pair used by the exercises, the wordwise header difference is

```
c = 40000000 00000000 c0000000 00000000
```

The header is added to a uniformly sampled 128-bit `x0`, independently modulo 2^32 in each of four words. Let A be the event `y0_Q = y0_P XOR c`. In each of the two affected words, adding the corresponding word of c agrees with XOR exactly when bit 30 of `y0_P` is zero. Bit 31 is unrestricted: overflow from it is discarded modulo 2^32. The lower thirty bits do not affect the test.

| Top two bits of a word | Add 0x40000000 agrees with XOR | Add 0xc0000000 agrees with XOR |
| --- | --- | --- |
| 00 | Yes | Yes |
| 01 | No | No |
| 10 | Yes | Yes |
| 11 | No | No |

Each affected word has two acceptable classes out of four. The two words are independent, so **Pr[A] = (2/4)(2/4) = 1/4 exactly**. This conclusion concerns alignment.

## H15 ciphertext predicate

Let `f` be the specified linear field map, `delta = y1_P XOR y1_Q XOR f(c)`, and `X = P1 XOR y1_P`. The program’s ciphertext test is equivalent to

```
E(X XOR delta) XOR E(X) = delta.
```

On A, delta is zero and the equality holds. If delta is nonzero, permutation invertibility does not prohibit the equality. Define `a = Pr[test accepts | A does not hold]` for the actual AES/key/x0 experiment. Then

- The real world accepts with probability `1/4 + 3a/4`.
- Two independent random 128-bit ciphertext blocks pass the relation with probability `2^-128`.
- The normalized distinguishing advantage is `1/4 + 3a/4 - 2^-128`.
- With a fair challenge bit, the success probability is `5/8 + 3a/8 - 2^-129`.

Because a is nonnegative, the supported claims are **advantage at least 1/4 − 2^-128** and **success at least 5/8 − 2^-129**. No converse is assumed. A statistical integration test must reject only sufficiently low performance; it must allow performance above the bound. Null and sound-construction controls independently check that the test does not accept vacuously.

Under an explicitly ideal uniformly random permutation, `a = 1/(2^128 - 1)`: after fixing the first output, exactly one remaining output satisfies the nonzero differential. That ideal-model calculation is not an exact theorem about the AES key family.

## A8 forgery predicate

Alignment guarantees that the worked ciphertext’s checksum verifies. On this event its recovered first plaintext block differs from the previously queried plaintext by the nonzero `f(c)`, so it is fresh under the target sequence number. Additional valid fresh forgeries outside A are not excluded. Thus **A8 success is at least 1/4**; it is not known to be exactly 1/4 for the AES experiment.

## Deterministic counterexample to the converse

Use the identity permutation `E(x) = D(x) = x`, `x0 = 0`, SPI `0x1001`, SEQ_P `0x80000000`, and SEQ_Q `0xc0000000`. This is a deliberately insecure test permutation, not AES and not evidence of a discovered AES anomaly.

```
y0_P     = 80000000000010017fffffffffffeffe
y0_Q     = c0000000000010013fffffffffffeffe
y0_P^y0_Q= 40000000000000004000000000000000
c        = 4000000000000000c000000000000000
f(c)     = 80000000000000018000000000000000
```

The difference is not c, so A fails. Nevertheless, with identity E both whitening terms cancel. For H15, choosing `P1=0` gives `C1=0` and `D1=f(c)`, so its predicate accepts. The same cancellation also allows A8’s altered data blocks to pass the checksum while remaining fresh. This concrete counterexample disproves the alleged necessity of alignment without changing production cryptography.

The regression in `src/game/lecture/dcm.test.ts` checks these independently derived bytes through the existing injectable permutation interface. Its alignment check retains the guaranteed implication. The `h15-remove-seed-reuse` source mutation replaces the fixed seed with fresh per-query entropy in the game adapter; the known attack must then fail its lower-bound integration assertion. Mutation evidence is generated only by an observed build/test/restoration run.

The regression suite enumerates all 16 assignments of bits 31 and 30 in words 0 and 2 of the first derived seed. Exactly four align, and each aligned class must produce both the secrecy relation and a verified forgery. This replaces random frequency assertions for the exact alignment theorem; low bits and AES keys may vary without changing the class calculation.

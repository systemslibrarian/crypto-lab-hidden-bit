# H14 · Dual Counter Mode, Variant 1 (real-or-random)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H14 solutions/H14.py
# H14 · DCM VARIANT 1: THE SAME FIRST BLOCK
#
# Variant 1 reuses the secret x0 for every message under the key, so x1 = f(x0) is the same
# every time and C1 = E(P1 ⊕ x1) ⊕ x1 depends only on P1. Encrypt ⟨0⟩ and ⟨0, 0⟩ (the note’s
# pair): the first blocks are equal in the real world, and equal with probability 2⁻¹²⁸ for
# random strings. Encryption is deterministic, which real-or-random security forbids. The
# attack never uses how x1 is computed.
#
# Stated value: Advantage 1 − 2⁻¹²⁸ (success probability 1 − 2⁻¹²⁹).

async def attack(oracle):
    # x0 is reused: C1 = E(x1) xor x1 for both <0> and <0,0>
    c = blocks(await oracle.encrypt(bytes(16)))
    d = blocks(await oracle.encrypt(bytes(32)))
    return 1 if c[0] == d[0] else 0

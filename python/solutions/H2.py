# H2 · F_K(M) = π(M ⊕ K), π public
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H2 solutions/H2.py
# H2 · RECOVER THE KEY THROUGH THE PUBLIC π
#
# Because π is public and invertible, one query gives K = π⁻¹(F(M)) ⊕ M. A second query checks
# that key on a fresh input: F(M′) = π(M′ ⊕ K) always holds for the real construction, and
# holds for a random function with probability 2⁻¹²⁸.
#
# Stated value: Advantage 1 − 2⁻¹²⁸ (success probability 1 − 2⁻¹²⁹).

async def attack(oracle):
    # recover K = piInverse(F(M)) xor M, then check a fresh M'
    m = bytes(16)
    k = xor(await oracle.piInverse(await oracle.f(m)), m)
    m2 = fill(16, 7)
    return 1 if await oracle.f(m2) == await oracle.pi(xor(m2, k)) else 0

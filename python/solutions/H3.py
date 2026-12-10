# H3 · F_K(M) = E_K(M) ‖ E_K(M̄)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H3 solutions/H3.py
# H3 · THE HALVES SWAP
#
# F(M) = E(M) ‖ E(M̄) and F(M̄) = E(M̄) ‖ E(M): the two halves trade places. For a random
# function the second 32-byte output would have to equal the first with its halves swapped,
# probability 2⁻²⁵⁶.
#
# Stated value: Advantage 1 − 2⁻²⁵⁶ (success probability 1 − 2⁻²⁵⁷).

async def attack(oracle):
    # the halves of F(M) and F(complement M) swap
    m = bytes(16)
    a0, a1 = blocks(await oracle.f(m))
    b0, b1 = blocks(await oracle.f(complement(m)))
    return 1 if a0 == b1 and a1 == b0 else 0

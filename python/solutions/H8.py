# H8 · XOR-chained ECB: C_i = E_K(M_i) ⊕ C_{i−1}
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H8 solutions/H8.py
# H8 · REPEAT A BLOCK
#
# C_i ⊕ C_{i−1} = E_K(M_i). Encrypt two equal blocks and C1 ⊕ C0 = C2 ⊕ C1 = E_K(M). A random
# 48-byte string satisfies that 128-bit relation with probability 2⁻¹²⁸.
#
# Stated value: Advantage 1 − 2⁻¹²⁸ (success probability 1 − 2⁻¹²⁹).

async def attack(oracle):
    # M1 = M2, so C1 xor C0 = C2 xor C1
    c0, c1, c2 = blocks(await oracle.encrypt(bytes(32)))
    return 1 if xor(c1, c0) == xor(c2, c1) else 0

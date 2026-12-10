# H9 · CBC with IV chaining (SSH-2 style)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H9 solutions/H9.py
# H9 · PREDICT THE NEXT IV
#
# The next IV is the last ciphertext block C1, which you already know. Choose M2 = M1 ⊕ C0 ⊕
# C1: then the first block of the second encryption is E_K(M2 ⊕ C1) = E_K(M1 ⊕ C0) = C1 again.
# A random answer repeats C1 with probability 2⁻¹²⁸. This is the BEAST-style flaw of SSL 3.0
# and TLS 1.0.
#
# Stated value: Advantage 1 − 2⁻¹²⁸ (success probability 1 − 2⁻¹²⁹).

async def attack(oracle):
    # next IV is C1, so M2 = M1 xor C0 xor C1 repeats C1
    m1 = bytes(16)
    c0, c1 = blocks(await oracle.encrypt(m1))
    second = blocks(await oracle.encrypt(xor(m1, c0, c1)))
    return 1 if second[0] == c1 else 0

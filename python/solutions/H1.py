# H1 · F_K(M) = M ⊕ K
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H1 solutions/H1.py
# H1 · TWO QUERIES, ONE XOR
#
# F(M) = M ⊕ K, so F(0ⁿ) ⊕ F(1ⁿ) = 0ⁿ ⊕ K ⊕ 1ⁿ ⊕ K = 1ⁿ for every key. A random function gives
# two independent uniform outputs, whose XOR is 1ⁿ with probability 2⁻¹²⁸. Answer "real"
# exactly when the XOR is 1ⁿ.
#
# Stated value: Advantage 1 − 2⁻¹²⁸ (success probability 1 − 2⁻¹²⁹).

async def attack(oracle):
    # F(0) xor F(1^n) = 1^n for M xor K, whatever K is
    y0 = await oracle.f(bytes(16))
    y1 = await oracle.f(fill(16, 0xFF))
    return 1 if xor(y0, y1) == fill(16, 0xFF) else 0

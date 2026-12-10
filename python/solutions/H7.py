# H7 · Left-or-right warm-up: AES-ECB
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H7 solutions/H7.py
# H7 · EQUAL BLOCKS GIVE AWAY ECB
#
# Submit M0 = A ‖ A and M1 = A ‖ B with A ≠ B. ECB encrypts equal blocks to equal blocks, so
# the two ciphertext blocks are equal exactly when M0 was encrypted. AES is a permutation, so
# A ‖ B can never give equal blocks.
#
# Stated value: Advantage 1 (success probability 1).

async def attack(oracle):
    # (A||A, A||B); equal ciphertext blocks mean M0
    a, b = bytes(16), fill(16, 1)
    c = blocks(await oracle.lr(a + a, a + b))
    return 0 if c[0] == c[1] else 1

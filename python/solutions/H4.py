# H4 · Two-round Feistel network
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H4 solutions/H4.py
# H4 · SAME RIGHT HALF, DIFFERENT LEFT HALVES
#
# After two Feistel rounds the left output half is L ⊕ F₁(R). Keep R fixed and change L: the
# left halves of the two outputs XOR to L ⊕ L′, because F₁(R) cancels. A random function
# matches that 64-bit relation with probability 2⁻⁶⁴.
#
# Stated value: Advantage 1 − 2⁻⁶⁴ (success probability 1 − 2⁻⁶⁵).

async def attack(oracle):
    # same R, different L; left output halves xor to L xor L'
    r, l1, l2 = bytes(8), bytes(8), fill(8, 1)
    y1 = await oracle.f(l1 + r)
    y2 = await oracle.f(l2 + r)
    return 1 if xor(y1[:8], y2[:8]) == xor(l1, l2) else 0

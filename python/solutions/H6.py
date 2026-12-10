# H6 · FF1 on six digits, used as a PRF
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H6 solutions/H6.py
# H6 · A PERMUTATION NEVER COLLIDES
#
# FF1 is a permutation of the 10⁶ six-digit numbers, so 2,000 distinct inputs give 2,000
# distinct outputs. A random function on 10⁶ points repeats an output among 2,000 inputs with
# the birthday probability 1 − ∏(1 − i/10⁶) ≈ 0.865. Answer "real" when there is no repeat.
# The attack is generic: it works against any permutation on so small a domain.
#
# Stated value: Advantage ≈ 0.865 (exactly 1 − ∏_{i<2000}(1 − i/10⁶)).

async def attack(oracle):
    # a permutation never maps two distinct inputs to one output
    ys = await oracle.f(list(range(2000)))
    return 1 if len(set(ys)) == len(ys) else 0

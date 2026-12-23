# H6 · FF1 on six digits, used as a PRF
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H6 starters/H6.py
def adversary(oracle) -> int:
    # Real world: oracle.f is FF1 on six-digit numbers. Random world: a random function.
    # oracle.f([x1, x2, ...]) takes a list of whole numbers 0-999999 and returns their images in order.
    # Budget: 2000 inputs in total, in at most 1000 calls. One call can carry many inputs.
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    xs = [0, 1, 2]  # choose your inputs
    # outputs = oracle.f(xs)
    # TODO: test a property the real construction always has but a random function rarely does.
    return 0  # return 1 for "real", 0 for "random"

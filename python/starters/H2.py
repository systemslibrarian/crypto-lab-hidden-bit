# H2 · F_K(M) = π(M ⊕ K), π public
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H2 starters/H2.py
async def attack(oracle):
    # Real world: oracle.f(M) is the construction on the card. Random world: a random function.
    # You may call oracle.f at most 2 times. M must be exactly 16 bytes.
    # Public and free: await oracle.pi(x), await oracle.piInverse(y).
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(16)  # choose your input(s)
    # Y = await oracle.f(M)
    # TODO: test a property the real construction always has but a random function rarely does.
    return 0  # return 1 for "real", 0 for "random"

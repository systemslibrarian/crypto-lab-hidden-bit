# H3 · F_K(M) = E_K(M) ‖ E_K(M̄)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H3 starters/H3.py
async def attack(oracle):
    # Real world: oracle.f(M) is the construction on the card. Random world: a random function.
    # You may call oracle.f at most 2 times. M is 16 bytes; each answer is 32 bytes.
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(16)  # choose your input(s)
    # Y = await oracle.f(M)
    # TODO: test a property the real construction always has but a random function rarely does.
    return 0  # return 1 for "real", 0 for "random"

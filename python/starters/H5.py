# H5 · A good MAC need not be a PRF
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H5 starters/H5.py
async def attack(oracle):
    # Real world: oracle.f(M) is the construction on the card. Random world: a random function.
    # You may call oracle.f at most 1 time. M may be 0–64 bytes.
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(16)  # choose your input(s)
    # Y = await oracle.f(M)
    # TODO: test a property the real construction always has but a random function rarely does.
    return 0  # return 1 for "real", 0 for "random"

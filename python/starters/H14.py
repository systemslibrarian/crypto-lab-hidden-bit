# H14 · Dual Counter Mode, Variant 1 (real-or-random)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H14 starters/H14.py
async def attack(oracle):
    # Real: oracle.encrypt(M) returns C1 ‖ … ‖ C_{j+1}. Random: a random string of the same length.
    # You may call oracle.encrypt at most 2 times.
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(32)  # whole 16-byte blocks; choose your message
    # C = await oracle.encrypt(M)
    # c0, c1, c2 = blocks(C)
    # TODO: find a relation between the blocks that only the real scheme produces.
    return 0  # return 1 for "real", 0 for "random"

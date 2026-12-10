# H9 · CBC with IV chaining (SSH-2 style)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H9 starters/H9.py
async def attack(oracle):
    # First answer: C0 ‖ C1 ‖ …; later answers omit the IV (it is the previous last block).
    # You may call oracle.encrypt at most 2 times.
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(32)  # whole 16-byte blocks; choose your message
    # C = await oracle.encrypt(M)
    # c0, c1, c2 = blocks(C)
    # TODO: find a relation between the blocks that only the real scheme produces.
    return 0  # return 1 for "real", 0 for "random"

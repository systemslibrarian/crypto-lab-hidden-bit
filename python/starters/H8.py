# H8 · XOR-chained ECB: C_i = E_K(M_i) ⊕ C_{i−1}
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H8 starters/H8.py
async def attack(oracle):
    # Real: oracle.encrypt(M) returns C0 ‖ C1 ‖ … ‖ Cm. Random: a random string of the same length.
    # You may call oracle.encrypt at most 1 time.
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(32)  # whole 16-byte blocks; choose your message
    # C = await oracle.encrypt(M)
    # c0, c1, c2 = blocks(C)
    # TODO: find a relation between the blocks that only the real scheme produces.
    return 0  # return 1 for "real", 0 for "random"

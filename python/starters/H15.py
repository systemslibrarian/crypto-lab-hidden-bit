# H15 · Dual Counter Mode, Variant 2 (IPsec headers)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H15 starters/H15.py
async def attack(oracle):
    # Real: oracle.encrypt(seq, M) returns C1 ‖ … ‖ C_{j+1} for packet number seq. Random: a random string of the same length.
    # You may call oracle.encrypt at most 2 times, with two different seq values.
    # Free public tools: await oracle.mulT(x), await oracle.gfMul(a, b), await oracle.gfInv(a).
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(16)
    # C = await oracle.encrypt(0x80000000, M)
    # TODO: choose two sequence numbers whose headers differ in a way you can predict.
    return 0  # return 1 for "real", 0 for "random"

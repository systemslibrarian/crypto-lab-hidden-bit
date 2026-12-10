# H7 · Left-or-right warm-up: AES-ECB
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H7 starters/H7.py
async def attack(oracle):
    # oracle.lr(M0, M1) encrypts M0 if the hidden bit is 0, or M1 if it is 1. M0 and M1 must have equal length.
    # You may call oracle.lr at most 1 time.
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    M = bytes(32)  # whole 16-byte blocks; choose your message
    # C = await oracle.lr(M0, M1)
    # c0, c1, c2 = blocks(C)
    # TODO: find a relation between the blocks that only the real scheme produces.
    return 0  # return 1 if M1 was encrypted, 0 if M0

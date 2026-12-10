# H5 · A good MAC need not be a PRF
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H5 solutions/H5.py
# H5 · A GOOD MAC NEED NOT BE A PRF
#
# The construction always ends in the byte 0x00. A random function’s last byte is 0x00 with
# probability 1/256. The tag is still unforgeable — the zero byte gives no forgery — so this
# separates the two notions.
#
# Stated value: Advantage 1 − 2⁻⁸ (success probability 1 − 2⁻⁹).

async def attack(oracle):
    # the last byte is always zero
    y = await oracle.f(b"")
    return 1 if y[-1] == 0 else 0

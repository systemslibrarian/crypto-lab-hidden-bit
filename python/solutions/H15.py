# H15 · Dual Counter Mode, Variant 2 (IPsec headers)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H15 solutions/H15.py
# H15 · DCM VARIANT 2: A CONTROLLED DIFFERENCE IN y0
#
# Variant 2 only adds the packet header to x0. With the note’s SEQ_P = 100…0 and SEQ_Q =
# 110…0, the headers differ (word by word) by c = ⟨010…0, 0, 110…0, 0⟩. When that addition
# happens to act like XOR, y0_Q = y0_P ⊕ c, and because f is linear y1_Q = y1_P ⊕ f(c). Then
# encrypting P1 under SEQ_P and P1 ⊕ f(c) under SEQ_Q gives D1 = C1 ⊕ f(c). The note says the
# relation holds when three bits of y0_P are zero (probability 1/8). That condition is
# sufficient but not necessary: a carry out of bit 31 is discarded modulo 2³², so only two
# bits matter and the relation holds with probability exactly 1/4. Real world: the test passes
# with probability 1/4; random strings: 2⁻¹²⁸.
#
# Stated value: Advantage 1/4 − 2⁻¹²⁸ (success probability 5/8 − 2⁻¹²⁹).

async def attack(oracle):
    # The note's pair: SEQ_P = 0x80000000, SEQ_Q = 0xC0000000, c = H_Q - H_P word by word
    c = bytes.fromhex("40000000" "00000000" "c0000000" "00000000")
    fc = await oracle.mulT(c)
    p1 = bytes(16)
    c1 = blocks(await oracle.encrypt(0x80000000, p1))[0]
    d1 = blocks(await oracle.encrypt(0xC0000000, xor(p1, fc)))[0]
    return 1 if d1 == xor(c1, fc) else 0

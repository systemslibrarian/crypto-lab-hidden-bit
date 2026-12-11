# H12 · h(x ‖ v) = E_x(v)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H12 starters/H12.py
def attack(oracle) -> dict[str, bytes]:
    # No secret here: find two DIFFERENT inputs with the same hash.
    # Public tools (no budget, at most 64 calls): oracle.encrypt(x, v), oracle.decrypt(x, c)
    # Helpers in scope: xor, blocks, concat, equal, complement, fill.
    x1 = bytes(32)
    x2 = bytes(32)
    # TODO: build x2 from x1 so that H(x1) == H(x2) but x1 != x2.
    return {"x1": x1, "x2": x2}

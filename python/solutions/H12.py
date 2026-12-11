# H12 · h(x ‖ v) = E_x(v)
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H12 solutions/H12.py
# H12 · DECRYPT UNDER A SECOND KEY
#
# h(x ‖ v) = E_x(v), and the key x is the attacker’s to choose. Compute y = E_x(v), pick any
# other key x′ and set v′ = D_{x′}(y). Then E_{x′}(v′) = y: a collision for every choice.
#
# Stated value: Success probability 1.

def attack(oracle) -> dict[str, bytes]:
    # v' = D_x'(E_x(v))
    x, v, x2 = bytes(16), fill(16, 1), fill(16, 2)
    v2 = oracle.decrypt(x2, oracle.encrypt(x, v))
    return {"x1": x + v, "x2": x2 + v2}

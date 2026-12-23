# H13 · Davies–Meyer on DES
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H13 solutions/H13.py
# H13 · DES COMPLEMENTATION
#
# DES has the complementation property DES_{x̄}(v̄) = complement(DES_x(v)). In Davies–Meyer,
# h(x̄ ‖ v̄) = DES_{x̄}(v̄) ⊕ v̄ = complement(DES_x(v)) ⊕ complement(v) = DES_x(v) ⊕ v = h(x ‖
# v). Any input and its bitwise complement collide. A second, simpler collision also exists:
# DES ignores the lowest bit of each key byte (the parity bits), so changing only those bits
# of x gives the same h. The game counts both, because both are collisions.
#
# Stated value: Success probability 1.

def attack(oracle) -> dict[str, bytes]:
    # complementation, (x, v) vs (complement x, complement v)
    xv = bytes.fromhex("0123456789abcdeffedcba9876543210")
    return {"x1": xv, "x2": complement(xv)}

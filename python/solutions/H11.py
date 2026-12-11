# H11 · Plain Merkle–Damgård, no length block
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H11 solutions/H11.py
# H11 · RIDE THE FIXED POINT
#
# v0 = 0ⁿ and h(0ᵇ ‖ 0ⁿ) = 0ⁿ, so every all-zero block leaves the chain at 0ⁿ. H(0ᵇ) = H(0ᵇ ‖
# 0ᵇ) = 0ⁿ. A length block (MD strengthening) would separate the two inputs; this construction
# has none.
#
# Stated value: Success probability 1.

def attack(oracle) -> dict[str, bytes]:
    # 0^b vs 0^b || 0^b through the fixed point
    return {"x1": bytes(16), "x2": bytes(32)}

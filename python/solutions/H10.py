# H10 · Merkle–Damgård with a public permutation
# Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
# Run: python run_game.py H10 solutions/H10.py
# H10 · CANCEL THE CHAIN WITH THE PUBLIC π
#
# Two blocks: H(A ‖ B) = π(π(A) ⊕ B). Pick any A′ ≠ A and set B′ = B ⊕ π(A) ⊕ π(A′). Then
# π(A′) ⊕ B′ = π(A) ⊕ B, so both inputs reach the same final π call. Anyone can compute π, so
# no secret is involved.
#
# Stated value: Success probability 1.

def attack(oracle) -> dict[str, bytes]:
    # (A, B) vs (A', B xor pi(A) xor pi(A'))
    a, b, a2 = bytes(16), fill(16, 1), fill(16, 2)
    b2 = xor(b, oracle.pi(a), oracle.pi(a2))
    return {"x1": a + b, "x2": a2 + b2}

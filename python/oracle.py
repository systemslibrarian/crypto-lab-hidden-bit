"""Public home-practice oracle and independent fixture adapters.

The game factories below are the same ones used by run_game.py. AES is
provided by cryptography, never implemented here. Expected fixture values
live in fixtures/independent-oracles.json and are not calculated by this file.
"""
from labkit import primitives as P
from labkit.hidden_bit import EXERCISES, _cbc_random_iv


def create_game(reference, variant="weak"):
    """Fresh game, including independent secret state and the exact query budget."""
    if reference not in EXERCISES:
        raise ValueError("Choose a listed exercise H1 through H15.")
    return EXERCISES[reference][2](variant)


def fixture_output(case):
    """Evaluate a deterministic public input through this kit's oracle primitives."""
    h = bytes.fromhex
    key, message = h(case.get("key", "")), h(case.get("message", ""))
    operation = case["op"]
    if operation == "aes128_ecb":
        return b"".join(P.aes_encrypt(key, block) for block in P.split_blocks(message))
    if operation == "aes128_cbc":
        return _cbc_random_iv(key, message, h(case["iv"]))[16:]
    if operation == "hmac_sha256":
        return P.hmac_sha256(key, message)
    if operation == "mul_t":
        return P.mul_t(h(case["input"]))
    if operation == "ff1":
        return P.ff1_encrypt(key, case["radix"], case["digits"], h(case["tweak"]))
    if operation == "dcm_v1":
        return P.dcm_v1_encrypt(key, h(case["x0"]), message)
    if operation == "dcm_v2":
        return P.dcm_v2_encrypt(key, h(case["x0"]), case["spi"], case["seq"], message)
    if operation == "hmac_zero_byte":
        return P.hmac_sha256(key, message) + bytes(1)
    if operation == "sha256":
        return P.sha256(message)
    raise ValueError(f"Operation {operation!r} belongs to another lab's adapter.")


def fixture_game_outputs(reference, queries, answer):
    """Run public fixture queries through the actual game adapter and verifier.

    Tests control entropy externally; this helper never supplies keys, bits or
    expected outputs and does not replace any cryptographic implementation.
    """
    game = create_game(reference)
    outputs = [game.call(method, argument) for method, argument in queries]
    return {"outputs": outputs, "outcome": game.finish(answer), "counted": game.counted}

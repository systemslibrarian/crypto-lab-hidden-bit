"""Actual game-oracle checks using published inputs and independently derived outputs.

Deterministic entropy exists only inside these tests. The shared fixture records
the primary sources and distinguishes derived constructions from published KATs.
"""
import json
import sys
import unittest
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
from labkit import hidden_bit as H  # noqa: E402
from oracle import fixture_game_outputs  # noqa: E402

FIXTURES = json.loads((HERE / "fixtures" / "independent-adapters.json").read_text())
h = bytes.fromhex


@contextmanager
def entropy(values):
    remaining = list(values)

    def draw(length):
        if not remaining:
            raise AssertionError("Unexpected entropy draw in fixed adapter fixture")
        value = remaining.pop(0)
        if len(value) != length:
            raise AssertionError(f"Expected {len(value)}-byte entropy draw, got {length}")
        return value

    with patch.object(H, "random_bytes", draw):
        yield
    if remaining:
        raise AssertionError(f"Unused entropy draws: {len(remaining)}")


class ActualGameAdapters(unittest.TestCase):
    def test_h7_four_block_left_and_right_oracles(self):
        f = FIXTURES["H7"]
        for bit, world in [(0, "left"), (1, "right")]:
            with self.subTest(bit=bit), entropy([h(FIXTURES["published_aes128"]["key"]), bytes([bit])]):
                report = fixture_game_outputs("H7", [("lr", [h(f["left_input"]), h(f["right_input"])])], bit)
                self.assertEqual(report["outputs"], [h(f[world + "_output"])])
                self.assertEqual(report["counted"], 1)
                self.assertTrue(report["outcome"]["won"])
                self.assertEqual((report["outcome"]["bit"], report["outcome"]["guess"]), (bit, bit))

    def test_h4_two_published_aes_anchors_through_game(self):
        f = FIXTURES["H4_derived_feistel"]
        # The kit constructs round keys before its bit; the JS adapter draws the
        # bit first. Both receive the same deterministic values in their roles.
        with entropy([h(k) for k in f["keys"]] + [b"\x01"]):
            report = fixture_game_outputs("H4", [("f", h(f["input"]))], 1)
        self.assertEqual(report["outputs"], [h(f["output"])])
        self.assertEqual(report["counted"], 1)
        self.assertTrue(report["outcome"]["won"])

    def test_h8_four_block_derived_xor_chain_through_game(self):
        f = FIXTURES["H8"]
        with entropy([h(FIXTURES["published_aes128"]["key"]), b"\x01", h(f["iv"])]):
            report = fixture_game_outputs("H8", [("encrypt", h(f["message"]))], 1)
        self.assertEqual(report["outputs"], [h(f["output"])])
        self.assertEqual(report["counted"], 1)
        self.assertTrue(report["outcome"]["won"])

    def test_h9_published_cbc_chain_across_two_calls(self):
        f = FIXTURES["H9"]
        with entropy([h(FIXTURES["published_aes128"]["key"]), b"\x01", h(FIXTURES["published_aes128"]["iv"])]):
            report = fixture_game_outputs("H9", [("encrypt", h(f["first_input"])), ("encrypt", h(f["second_input"]))], 1)
        self.assertEqual(report["outputs"], [h(f["first_output"]), h(f["second_output"])])
        self.assertEqual(report["counted"], 2)
        self.assertTrue(report["outcome"]["won"])

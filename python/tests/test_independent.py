"""Reproduce frozen NIST/RFC and independent-reference answers through oracle.py."""
import json
import unittest
from pathlib import Path
from oracle import fixture_output

SUPPORTED = {"aes128_ecb", "aes128_cbc", "hmac_sha256", "mul_t", "ff1", "dcm_v1", "dcm_v2", "hmac_zero_byte", "sha256"}


class IndependentOracleFixtures(unittest.TestCase):
    def test_all_hidden_bit_adapters(self):
        data = json.loads((Path(__file__).resolve().parent.parent / "fixtures/independent-oracles.json").read_text())
        cases = [case for case in data["cases"] if case["op"] in SUPPORTED]
        self.assertEqual(len(cases), 12)
        for case in cases:
            with self.subTest(case=case["id"]):
                actual = fixture_output(case)
                self.assertEqual(actual.hex() if isinstance(actual, bytes) else actual, case["expected"])

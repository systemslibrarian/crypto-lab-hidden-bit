"""Tests for the take-home kit. Run from the python/ folder:

    python -m unittest discover -s tests -v

Expected values come from published vectors (FIPS 197, the DES textbook
vector, NIST SP 800-38G samples, RFC 4493) and from the browser lab's own
outputs (fixtures/vectors.json), never from this kit's code.
"""

import json
import math
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))

from labkit import primitives as P  # noqa: E402
from labkit.game import run_trials  # noqa: E402
from labkit.hidden_bit import EXERCISES, feistel, planted_compress  # noqa: E402
from run_game import load_attack  # noqa: E402

VECTORS = json.loads((HERE / "fixtures" / "vectors.json").read_text(encoding="utf-8"))
h = bytes.fromhex


class PublishedVectors(unittest.TestCase):
    def test_aes_fips197_c1(self):
        self.assertEqual(P.aes_encrypt(h("000102030405060708090a0b0c0d0e0f"), h("00112233445566778899aabbccddeeff")).hex(),
                         "69c4e0d86a7b0430d8cdb78070b4c55a")

    def test_des_textbook_vector(self):
        self.assertEqual(P.des_encrypt(h("133457799bbcdff1"), h("0123456789abcdef")).hex(), "85e813540f0ab405")

    def test_ff1_sp800_38g_samples_1_and_2(self):
        key = h("2b7e151628aed2a6abf7158809cf4f3c")
        digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
        self.assertEqual(P.ff1_encrypt(key, 10, digits), [2, 4, 3, 3, 4, 7, 7, 4, 8, 4])
        self.assertEqual(P.ff1_encrypt(key, 10, digits, h("39383736353433323130")), [6, 1, 2, 4, 2, 0, 0, 7, 7, 3])

    def test_mul_t_rfc4493_subkeys(self):
        L = P.aes_encrypt(h("2b7e151628aed2a6abf7158809cf4f3c"), bytes(16))
        self.assertEqual(P.mul_t(L).hex(), "fbeed618357133667c85e08f7236a8de")
        self.assertEqual(P.mul_t(P.mul_t(L)).hex(), "f7ddac306ae266ccf90bc11ee46d513b")


class SameOutputsAsTheBrowserLab(unittest.TestCase):
    """fixtures/vectors.json is written from the lab's JavaScript; recompute each in Python."""

    def test_vectors(self):
        v = VECTORS
        self.assertEqual(P.aes_encrypt(h(v["aes"]["key"]), h(v["aes"]["block"])).hex(), v["aes"]["out"])
        self.assertEqual(P.des_encrypt(h(v["des"]["key"]), h(v["des"]["block"])).hex(), v["des"]["out"])
        hz = v["hmac_zero_byte"]
        self.assertEqual((P.hmac_sha256(h(hz["key"]), h(hz["message"])) + bytes(1)).hex(), hz["out"])
        f = v["feistel2"]
        self.assertEqual(feistel([h(k) for k in f["keys"]], h(f["block"])).hex(), f["out"])
        pc = v["planted_compress"]
        self.assertEqual(planted_compress(h(pc["x"]), h(pc["v"])).hex(), pc["out"])
        ff = v["ff1_six_digits"]
        got = [int("".join(map(str, P.ff1_encrypt(h(ff["key"]), 10, [int(c) for c in str(x).zfill(6)])))) for x in ff["inputs"]]
        self.assertEqual(got, ff["outputs"])
        self.assertEqual(P.mul_t(h(v["mul_t"]["in"])).hex(), v["mul_t"]["out"])
        self.assertEqual(P.gf_mul(h(v["gf_mul"]["a"]), h(v["gf_mul"]["b"])).hex(), v["gf_mul"]["out"])
        self.assertEqual(P.gf_inv(h(v["gf_inv"]["a"])).hex(), v["gf_inv"]["out"])
        self.assertEqual(P.dcm_header(v["dcm_header"]["seq"], v["dcm_header"]["spi"]).hex(), v["dcm_header"]["out"])
        self.assertEqual(P.add_words(h(v["add_words"]["a"]), h(v["add_words"]["b"])).hex(), v["add_words"]["out"])
        d1 = v["dcm_v1"]
        self.assertEqual(P.dcm_v1_encrypt(h(d1["key"]), h(d1["x0"]), h(d1["message"])).hex(), d1["out"])
        d2 = v["dcm_v2"]
        self.assertEqual(P.dcm_v2_encrypt(h(d2["key"]), h(d2["x0"]), d2["spi"], d2["seq"], h(d2["message"])).hex(), d2["out"])


class DualCounterMode(unittest.TestCase):
    def test_round_trips_1_to_4_blocks_and_single_block_corruption(self):
        key, x0 = P.random_bytes(16), P.random_bytes(16)
        for j in range(1, 5):
            m = P.random_bytes(16 * j)
            c = P.dcm_v1_encrypt(key, x0, m)
            self.assertEqual(P.dcm_v1_decrypt(key, x0, c), m)
            c2 = P.dcm_v2_encrypt(key, x0, 0x1001, 77, m)
            self.assertEqual(P.dcm_v2_decrypt(key, x0, 0x1001, 77, c2), m)
            for i in range(len(c)):  # every single-byte corruption fails the checksum
                bad = bytearray(c)
                bad[i] ^= 0x01
                self.assertIsNone(P.dcm_v1_decrypt(key, x0, bytes(bad)))


# Stated values from each card. Distinguishing games: advantage; collision games: success.
STATED = {"H1": 1, "H2": 1, "H3": 1, "H4": 1, "H5": 1 - 2 ** -8, "H6": 0.86471, "H7": 1, "H8": 1, "H9": 1,
          "H10": 1, "H11": 1, "H12": 1, "H13": 1, "H14": 1, "H15": 0.25}


def acceptance(ref, kind, role):
    """Predeclared regression limits, separate from the reported Wilson95 interval.

    The same boundaries are used by the browser plan. H6 uses the exact birthday
    model; H15 has a lower-bound claim and therefore no upper rejection boundary.
    No batch is rerun, extended or discarded based on its measured result.
    Exact-binomial union bound for browser + TypeScript unit + kit comparisons:
    less than 7.60e-7 under the specified Bernoulli models (132 decisions).
    """
    if kind == "collision":
        wins = 200 if role == "reference" else 0
        return 200, wins, wins
    if role == "reference":
        if ref == "H6":
            return 600, 525, 588
        if ref == "H15":
            return 3000, 1726, 3000
        if ref == "H5":
            return 400, 391, 400
        return 200, 200, 200
    if role == "sound" and ref == "H15":
        return 3000, 1276, 1724
    if role == "sound" and ref == "H6":
        return 500, 188, 312
    return 600, 226, 374


class SolutionsAndControls(unittest.TestCase):
    """Each worked solution reaches its stated value; starters and the sound control measure about zero."""

    def measure(self, ref, program, role, variant="weak"):
        _identifier, kind, factory = EXERCISES[ref]
        trials, minimum, maximum = acceptance(ref, kind, role)
        # Errors in these valid programs must fail. A caught GameError is not a
        # completed negative control and must not silently satisfy this gate.
        report = run_trials(lambda: factory(variant), load_attack(HERE / program), trials, kind == "distinguishing")
        self.assertEqual(report["trials"], trials)
        wins = report["wins"]
        self.assertIsInstance(wins, int)
        self.assertGreaterEqual(wins, minimum, f"{ref} {role}: {wins}/{trials}, expected {minimum}..{maximum} wins")
        self.assertLessEqual(wins, maximum, f"{ref} {role}: {wins}/{trials}, expected {minimum}..{maximum} wins")
        p = wins / trials
        self.assertEqual(report["success"], p)
        # Calculate the display interval independently of labkit.game.wilson.
        z = 1.959963984540054
        denominator = 1 + z * z / trials
        center = (p + z * z / (2 * trials)) / denominator
        radius = z / denominator * math.sqrt(p * (1 - p) / trials + z * z / (4 * trials * trials))
        expected = max(0, center - radius), min(1, center + radius)
        for actual, endpoint in zip(report["success_interval"], expected):
            self.assertAlmostEqual(actual, endpoint, places=12)
        if kind == "distinguishing":
            self.assertEqual(report["advantage"], 2 * p - 1)
            for actual, endpoint in zip(report["advantage_interval"], expected):
                self.assertAlmostEqual(actual, 2 * endpoint - 1, places=12)
            if role != "reference":
                self.assertLess(abs(report["advantage"]), 0.25)
        return report

    def test_solutions_reach_the_stated_value(self):
        for ref in STATED:
            with self.subTest(ref=ref):
                self.measure(ref, f"solutions/{ref}.py", "reference")

    def test_starters_do_not_win(self):
        for ref in STATED:
            with self.subTest(ref=ref):
                self.measure(ref, f"starters/{ref}.py", "null")

    def test_the_same_solution_against_the_sound_control_measures_about_zero(self):
        for ref in STATED:
            with self.subTest(ref=ref):
                self.measure(ref, f"solutions/{ref}.py", "sound", "sound")


if __name__ == "__main__":
    unittest.main()

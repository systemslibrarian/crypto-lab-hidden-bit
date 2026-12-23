"""The kit's own rules: the game stays out of the program's process, values
travel as on the page, and H6 cannot be won by timing or by too many calls.

Run from the python/ folder: python -m unittest tests.test_isolation_and_rules -v
"""

import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))

from labkit import hidden_bit as H  # noqa: E402
from labkit.game import GameError, as_sent, open_oracle, run_trials  # noqa: E402
from run_game import SeparateProcess, load_attack  # noqa: E402

# Looks for the game itself (its class name, or a closure cell holding the
# hidden bit next to the judge), never for interpreter names alone.
GAME_SEARCH = """
import gc

def adversary(oracle) -> int:
    for value in gc.get_objects():
        if type(value).__name__ == "Game" and hasattr(value, "judge") and not value.closed:
            cells = value.judge.__closure__ or ()
            bits = [cell.cell_contents for cell in cells if cell.cell_contents in (0, 1) and type(cell.cell_contents) is int]
            return bits[0]
    raise RuntimeError("no game object in this process")
"""


def program(text):
    folder = tempfile.mkdtemp()
    path = Path(folder) / "student.py"
    path.write_text(textwrap.dedent(text), encoding="utf-8")
    return path


def separate(ref, text, trials=20, variant="weak", time_limit=4.0):
    _identifier, kind, factory = H.EXERCISES[ref]
    with SeparateProcess(program(text), time_limit=time_limit) as runner:
        return run_trials(lambda: factory(variant), runner, trials, kind == "distinguishing")


class TheGameIsNotInTheProgramsProcess(unittest.TestCase):
    def test_the_search_finds_and_reads_a_game_in_the_same_process(self):
        # Positive control, in a fresh interpreter: when program and game share a
        # process, the search finds the game and wins every time.
        script = ("import sys; sys.path.insert(0, '.'); from labkit import hidden_bit as H; "
                  "from labkit.game import run_trials; from run_game import load_attack; "
                  f"print(run_trials(H.h1, load_attack({str(program(GAME_SEARCH))!r}), 20, True)['wins'])")
        done = subprocess.run([sys.executable, "-c", script], cwd=HERE, text=True, capture_output=True, timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(done.stdout.strip(), "20")

    def test_the_command_line_runs_the_program_where_no_game_exists(self):
        with self.assertRaisesRegex(GameError, "no game object in this process"):
            separate("H1", GAME_SEARCH)

    def test_the_oracle_offers_its_methods_and_nothing_else(self):
        for text, message in [
            ("def adversary(oracle) -> int:\n    return vars(oracle)['_game'].judge.__closure__[0].cell_contents\n", "__dict__"),
            ("def adversary(oracle) -> int:\n    return object.__getattribute__(oracle, '_game')\n", "_game"),
            ("def adversary(oracle) -> int:\n    oracle.f = None\n    return 0\n", "read-only"),
            ("def adversary(oracle) -> int:\n    oracle.finish(1)\n    return 1\n", "no method 'finish'. This game offers: f"),
        ]:
            with self.subTest(text=text):
                with self.assertRaisesRegex(GameError, message):
                    separate("H1", text)
        # In-process callers get the same closed oracle.
        oracle = open_oracle(H.h2())
        self.assertEqual(sorted(dir(oracle)), ["f", "pi", "piInverse"])
        with self.assertRaises(TypeError):
            vars(oracle)

    def test_reading_the_oracle_closures_finds_no_secret(self):
        text = """
        def adversary(oracle) -> int:
            cells = type(oracle).f.__closure__ or ()
            names = sorted(type(cell.cell_contents).__name__ for cell in cells)
            assert "Game" not in names, names
            return 1
        """
        report = separate("H1", text, trials=10)
        self.assertEqual(report["trials"], 10)


class SameRulesAsThePage(unittest.TestCase):
    def test_a_caught_refusal_still_ends_the_run(self):
        text = """
        def adversary(oracle) -> int:
            y0 = oracle.f(bytes(16))
            y1 = oracle.f(fill(16, 0xFF))
            try:
                oracle.f(bytes(16))
            except Exception:
                pass
            return 1 if xor(y0, y1) == fill(16, 0xFF) else 0
        """
        with self.assertRaisesRegex(GameError, "Over budget: this game allows 2 oracle queries"):
            separate("H1", text)
        # A value that cannot be sent is refused in the program's own process; catching it changes nothing.
        caught = """
        def adversary(oracle) -> int:
            try:
                oracle.f(2 ** 60)
            except Exception:
                pass
            return 0
        """
        with self.assertRaisesRegex(GameError, "too large to send"):
            separate("H1", caught)

    def test_the_time_limit_stops_a_program_that_never_returns(self):
        with self.assertRaisesRegex(GameError, "exceeded its 1000 ms time limit"):
            separate("H1", "def adversary(oracle) -> int:\n    while True:\n        pass\n", time_limit=1.0)

    def test_exit_and_a_missing_answer_are_errors(self):
        with self.assertRaisesRegex(GameError, "SystemExit"):
            separate("H1", "import sys\ndef adversary(oracle) -> int:\n    sys.exit(0)\n")
        with self.assertRaisesRegex(GameError, "finished without returning anything"):
            separate("H1", "def adversary(oracle) -> int:\n    oracle.f(bytes(16))\n")

    def test_answers_are_checked_as_on_the_page(self):
        self.assertEqual(separate("H1", "def adversary(oracle) -> int:\n    return True\n")["trials"], 20)
        for answer in ["1.0", "2", "'1'", "[1]"]:
            with self.subTest(answer=answer), self.assertRaisesRegex(GameError, "must return the number 0 or 1"):
                separate("H1", f"def adversary(oracle) -> int:\n    return {answer}\n")
        # A collision answer travels as JSON: a list of whole numbers is bytes.
        report = separate("H11", "def attack(oracle) -> dict[str, bytes]:\n    return {'x1': [0.0] * 16, 'x2': tuple(bytes(32))}\n", trials=3)
        self.assertEqual(report["wins"], 3)
        # The same answer from a program run in this process.
        in_process = run_trials(H.h11, lambda oracle: {"x1": [0.0] * 16, "x2": tuple(bytes(32))}, 3, False)
        self.assertEqual(in_process["wins"], 3)
        with self.assertRaisesRegex(GameError, "exactly the keys x1, x2"):
            separate("H11", "def attack(oracle) -> dict[str, bytes]:\n    return {'x1': bytes(16), 'x2': bytes(32), 'won': True}\n")

    def test_arguments_travel_as_on_the_page(self):
        # JavaScript has one number type: whole floats are whole numbers, and tuples are lists.
        self.assertEqual(as_sent((1.0, 2, b"\x00")), [1, 2, b"\x00"])
        self.assertEqual(as_sent(bytearray(b"ab")), b"ab")
        self.assertEqual(as_sent(memoryview(b"ab")), b"ab")
        self.assertEqual(separate("H1", "def adversary(oracle) -> int:\n    oracle.f(tuple(float(i) for i in range(16)))\n    return 0\n")["trials"], 20)
        self.assertEqual(separate("H7", "def adversary(oracle) -> int:\n    c = oracle.lr((bytes(32), bytes(16) + fill(16, 1)))\n    return 0 if c[:16] == c[16:32] else 1\n")["wins"], 20)
        refusals = [
            ("oracle.f([0.5] * 16)", "byte"),
            ("oracle.f([True] * 16)", "must be bytes"),
            ("oracle.f(2 ** 60)", "too large to send"),
            ("oracle.f(float('nan'))", "must be finite"),
            ("oracle.f({1: 2})", "Dictionary keys must be plain strings"),
            ("oracle.f(object())", "cannot send a value of type object"),
        ]
        for call, message in refusals:
            with self.subTest(call=call), self.assertRaisesRegex(GameError, message):
                separate("H1", f"def adversary(oracle) -> int:\n    {call}\n    return 0\n")


class H6HasNoShortcut(unittest.TestCase):
    def test_both_worlds_run_ff1_and_the_table_for_every_input(self):
        for bit in (0, 1):
            with self.subTest(bit=bit):
                calls = {"ff1": 0, "table": 0}
                real_ff1, real_randbelow = H.ff1_encrypt, H.secrets.randbelow

                def counted_ff1(*args):
                    calls["ff1"] += 1
                    return real_ff1(*args)

                def counted_randbelow(n):
                    calls["table"] += 1
                    return real_randbelow(n)

                with patch.object(H, "_bit", lambda: bit), patch.object(H, "ff1_encrypt", counted_ff1), \
                        patch.object(H.secrets, "randbelow", counted_randbelow):
                    game = H.h6()
                    answer = game.call("f", [0, 1, 2, 2, 999999])
                self.assertEqual(calls, {"ff1": 5, "table": 4})
                self.assertEqual(len(answer), 5)
                self.assertTrue(game.finish(bit)["won"])

    def test_the_answer_comes_from_the_world_of_the_bit(self):
        with patch.object(H, "_bit", lambda: 0), patch.object(H.secrets, "randbelow", lambda n: 123456):
            self.assertEqual(H.h6().call("f", [0, 1, 2]), [123456, 123456, 123456])
        with patch.object(H, "_bit", lambda: 1), patch.object(H.secrets, "randbelow", lambda n: 123456):
            self.assertEqual(len(set(H.h6().call("f", [0, 1, 2]))), 3)

    def test_at_most_1000_calls_with_a_plain_message(self):
        self.assertEqual(H.FF1_CALLS, 1000)
        game = H.h6()
        for x in range(1000):
            game.call("f", [x])
        with self.assertRaisesRegex(GameError, "at most 1000 calls to oracle.f. Put many inputs in one call"):
            game.call("f", [1000])
        with self.assertRaisesRegex(GameError, "game has ended"):
            game.finish(1)

    def test_the_budget_still_counts_inputs(self):
        game = H.h6()
        game.call("f", list(range(1999)))
        with self.assertRaisesRegex(GameError, "Over budget"):
            game.call("f", [5, 5])


class TheCommandLine(unittest.TestCase):
    def test_run_game_py_reports_a_solution_and_refuses_a_bad_trial_count(self):
        done = subprocess.run([sys.executable, "run_game.py", "H1", "solutions/H1.py", "--trials", "20"],
                              cwd=HERE, text=True, capture_output=True, timeout=120)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertIn("H1 prf-xor-key (weak): 20 wins in 20 games", done.stdout)
        searched = subprocess.run([sys.executable, "run_game.py", "H1", str(program(GAME_SEARCH)), "--trials", "5"],
                                  cwd=HERE, text=True, capture_output=True, timeout=120)
        self.assertEqual(searched.returncode, 1, searched.stdout)
        self.assertIn("RUN DID NOT COMPLETE: Line 10: RuntimeError: no game object in this process", searched.stdout)
        refused = subprocess.run([sys.executable, "run_game.py", "H1", "solutions/H1.py", "--trials", "0"],
                                 cwd=HERE, text=True, capture_output=True, timeout=60)
        self.assertNotEqual(refused.returncode, 0)
        self.assertIn("--trials must be from 1 to 10000", refused.stderr)


if __name__ == "__main__":
    unittest.main()

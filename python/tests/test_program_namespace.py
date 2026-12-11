"""Source-loaded programs get the browser's fresh namespace per game."""

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))

from labkit.game import Game, Method, read_guess, run_trials  # noqa: E402
from run_game import load_attack  # noqa: E402


def known_game():
    """An exact one-query fixture: the accepted final bit is zero."""
    def answer(message):
        if message != b"\x00\xff":
            raise AssertionError("The program must query the fixture bytes.")
        return b"\x00\xff"

    return Game({"f": Method(answer)}, 1,
                lambda guess, _log: {"won": guess == 0}, read_guess)


class FreshProgramNamespace(unittest.TestCase):
    def test_sync_and_legacy_async_globals_defaults_and_helpers_restart(self):
        for asynchronous in (False, True):
            with self.subTest(asynchronous=asynchronous), tempfile.TemporaryDirectory() as temporary:
                path = Path(temporary) / "student.py"
                definition = "async def attack" if asynchronous else "def adversary"
                prefix = "await " if asynchronous else ""
                path.write_text(
                    'print("module initialized")\ncalls = 0\n'
                    f'{definition}(oracle, seen=[]) -> int:\n'
                    '    global calls, xor\n'
                    '    calls += 1\n'
                    '    seen.append(calls)\n'
                    f'    result = {prefix}oracle.f(hex("00ff"))\n'
                    '    assert equal(result, bytes([0, 255]))\n'
                    '    assert blocks(concat(result, result), 2) == [result, result]\n'
                    '    assert xor(result, complement(result)) == fill(2, 255)\n'
                    '    xor = None\n'
                    '    return 0 if calls == 1 and len(seen) == 1 else 2\n',
                    encoding="utf-8",
                )
                output = io.StringIO()
                with contextlib.redirect_stdout(output):
                    program = load_attack(path)
                    self.assertTrue(callable(program))
                    self.assertEqual(output.getvalue(), "", "loading must not pre-execute module code")
                    report = run_trials(known_game, program, 3, True)
                self.assertEqual(report["trials"], 3)
                self.assertEqual(report["wins"], 3)
                self.assertEqual(output.getvalue(), "module initialized\n" * 3)

    def test_loaded_source_is_one_immutable_snapshot(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / "student.py"
            path.write_text('def adversary(oracle) -> int:\n    return 0\n', encoding="utf-8")
            program = load_attack(path)
            path.write_text('def adversary(oracle) -> int:\n    raise RuntimeError("later edit")\n', encoding="utf-8")
            report = run_trials(known_game, program, 3, True)
            self.assertEqual((report["trials"], report["wins"]), (3, 3))

    def test_ordinary_sync_and_async_callable_api_is_preserved(self):
        for asynchronous in (False, True):
            with self.subTest(asynchronous=asynchronous):
                calls = []

                def synchronous(oracle):
                    calls.append(oracle.f(b"\x00\xff"))
                    return 0

                async def legacy_async(oracle):
                    calls.append(await oracle.f(b"\x00\xff"))
                    return 0

                report = run_trials(known_game, legacy_async if asynchronous else synchronous, 3, True)
                self.assertEqual((report["trials"], report["wins"]), (3, 3))
                self.assertEqual(calls, [b"\x00\xff"] * 3)


if __name__ == "__main__":
    unittest.main()

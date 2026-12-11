"""Regression checks for the same failed-game semantics as the browser."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
from labkit import hidden_bit as H  # noqa: E402
from labkit.game import Game, GameError, Method, run_trials  # noqa: E402


class FailedGameRemainsFailed(unittest.TestCase):
    def test_legacy_async_calls_must_be_awaited_but_awaited_programs_still_run(self):
        async def forgotten(oracle):
            oracle.f(bytes(16))
            return 0

        async def awaited(oracle):
            await oracle.f(bytes(16))
            return 0

        with patch.object(H, "random_bytes", lambda n: bytes(n)):
            with self.assertRaisesRegex(GameError, "Await every oracle call"):
                run_trials(H.h1, forgotten, 10, True)
            report = run_trials(H.h1, awaited, 10, True)
            self.assertEqual((report["trials"], report["wins"]), (10, 10))

    def test_caught_invalid_input_and_over_budget_calls_invalidate_the_batch(self):
        for mode in ["invalid-input", "over-budget"]:
            with self.subTest(mode=mode):
                def attack(oracle):
                    try:
                        if mode == "invalid-input":
                            oracle.f(bytes(15))
                        else:
                            for _ in range(3):
                                oracle.f(bytes(16))
                    except GameError:
                        pass
                    return 0

                # Hidden bit0 would make this returned guess win. A caught
                # oracle violation must still prevent any completed estimate.
                with patch.object(H, "random_bytes", lambda n: bytes(n)):
                    with self.assertRaisesRegex(GameError, "game has ended"):
                        run_trials(H.h1, attack, 10, True)
                    fresh = run_trials(H.h1, lambda _oracle: 0, 10, True)
                    self.assertEqual((fresh["trials"], fresh["wins"]), (10, 10))

    def test_failed_game_rejects_later_calls_before_executing_the_method(self):
        with patch.object(H, "random_bytes", lambda n: bytes(n)):
            game = H.h1()
            with self.assertRaisesRegex(GameError, "Wrong length"):
                game.call("f", bytes(15))
            self.assertEqual(game.counted, 1)
            self.assertEqual(game.log, [])
            with self.assertRaisesRegex(GameError, "game has ended"):
                game.call("f", bytes(16))
            self.assertEqual(game.counted, 1)
            self.assertEqual(game.log, [])

    def test_public_helper_budget_failure_also_poisons_the_game(self):
        calls = []
        game = Game({"public": Method(lambda x: calls.append(x) or x, counted=False)},
                    0, lambda answer, _log: {"won": answer == 1}, lambda raw: raw,
                    public_limit=1)
        self.assertEqual(game.call("public", b"first"), b"first")
        with self.assertRaisesRegex(GameError, "at most 1 calls"):
            game.call("public", b"over budget")
        with self.assertRaisesRegex(GameError, "game has ended"):
            game.finish(1)
        self.assertEqual(calls, [b"first"])

    def test_a_completed_game_accepts_only_one_committed_answer(self):
        with patch.object(H, "random_bytes", lambda n: bytes(n)):
            game = H.h1()
            self.assertTrue(game.finish(0)["won"])
            with self.assertRaisesRegex(GameError, "game has ended"):
                game.finish(0)
            with self.assertRaisesRegex(GameError, "game has ended"):
                game.call("f", bytes(16))

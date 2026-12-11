"""The game harness, mirroring the browser lab's (src/experiments/game-kit.ts).

A game holds the secret key and the hidden bit. Your program receives only an
`oracle` object whose methods are awaitable and counted against the budget,
exactly as in the browser. `run_trials` plays many independent games and
reports the same statistics the page shows: success rate, normalized
advantage 2p - 1 for distinguishing games, and a Wilson 95% interval.
"""

import asyncio
import inspect
import math

Z_95 = 1.959963984540054


class GameError(Exception):
    """The game ended as an error (over budget, bad input, bad answer). Never a win."""


class ProgramSource:
    """An immutable source snapshot that supplies a fresh entry point per game.

    It remains callable; play() instantiates it before inspecting whether the
    actual student entry point is synchronous or asynchronous. Ordinary
    callables passed to play/run_trials retain their existing behavior.
    """

    def __init__(self, instantiate):
        self.instantiate = instantiate

    def __call__(self, oracle):
        return self.instantiate()(oracle)


class Method:
    def __init__(self, run, counted=True, cost=None):
        self.run, self.counted, self.cost = run, counted, cost


class Oracle:
    """Your program's view of one game: named async methods and nothing else."""

    def __init__(self, game):
        object.__setattr__(self, "_game", game)

    def __getattr__(self, name):
        game = object.__getattribute__(self, "_game")
        if name not in game.methods:
            raise AttributeError(f"The oracle has no method {name!r}. This game offers: {', '.join(game.methods)}.")

        def call(*args):
            argument = args[0] if len(args) == 1 else list(args)
            return game.awaitable_call(name, argument)

        return call

    def __setattr__(self, name, value):
        raise AttributeError("The oracle is read-only.")


class SyncOracle(Oracle):
    """Synchronous view over exactly the same counted game methods."""

    def __getattr__(self, name):
        game = object.__getattribute__(self, "_game")
        if name not in game.methods:
            raise AttributeError(f"The oracle has no method {name!r}.")
        def call(*args):
            return game.call(name, args[0] if len(args) == 1 else list(args))
        return call


class Game:
    def __init__(self, methods, budget, judge, parse, public_limit=256):
        self.methods, self.budget, self.judge, self.parse = methods, budget, judge, parse
        self.public_limit = public_limit
        self.counted = self.uncounted = 0
        self.log = []
        self.failed = self.closed = False
        self.pending = set()
        self.oracle = Oracle(self)

    def _assert_open(self):
        if self.closed or self.failed:
            raise GameError("This game has ended. Start a fresh game.")

    def awaitable_call(self, name, argument):
        self._assert_open()

        async def complete():
            try:
                return self.call(name, argument)
            finally:
                self.pending.discard(awaitable)

        awaitable = complete()
        self.pending.add(awaitable)
        return awaitable

    def call(self, name, argument):
        self._assert_open()
        try:
            method = self.methods[name]
            if method.counted:
                self.counted += method.cost(argument) if method.cost else 1
                if self.counted > self.budget:
                    raise GameError(f"Over budget: this game allows {self.budget} oracle queries, and oracle.{name} took you to {self.counted}. The game ends as an error, never a win.")
            else:
                self.uncounted += 1
                if self.uncounted > self.public_limit:
                    raise GameError(f"This game allows at most {self.public_limit} calls to its public helper oracles.")
            output = method.run(argument)
            self.log.append((name, argument, output, method.counted))
            return output
        except BaseException:
            # A program catching an invalid call cannot turn it into a scored
            # game. Match the browser's permanent failed-game latch.
            self.failed = True
            raise

    def finish(self, raw):
        try:
            self._assert_open()
            if self.pending:
                self.failed = True
                raise GameError("Await every oracle call before returning your answer.")
            self.closed = True
            return self.judge(self.parse(raw), self.log)
        finally:
            for awaitable in tuple(self.pending):
                if inspect.getcoroutinestate(awaitable) == inspect.CORO_CREATED:
                    awaitable.close()
            self.pending.clear()


# --- input readers, with the browser lab's rules and messages -------------------

def read_bytes(value, where, exact=None, multiple_of=None, minimum=None, maximum=None):
    if isinstance(value, (bytes, bytearray)):
        data = bytes(value)
    elif isinstance(value, (list, tuple)) and all(isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 255 for v in value):
        data = bytes(value)
    else:
        raise GameError(f"{where} must be bytes, but it is a {type(value).__name__}.")
    if exact is not None and len(data) != exact:
        raise GameError(f"Wrong length: {where} must be exactly {exact} bytes, but you sent {len(data)}.")
    if minimum is not None and len(data) < minimum:
        raise GameError(f"Wrong length: {where} needs at least {minimum} bytes, but you sent {len(data)}.")
    if maximum is not None and len(data) > maximum:
        raise GameError(f"Wrong length: {where} may have at most {maximum} bytes, but you sent {len(data)}.")
    if multiple_of is not None and len(data) % multiple_of:
        raise GameError(f"Wrong length: {where} must be whole {multiple_of}-byte blocks, but you sent {len(data)} bytes. No padding is added.")
    return data


def read_guess(raw):
    if raw is True or raw is False:
        raw = int(raw)
    if raw not in (0, 1) or not isinstance(raw, int):
        raise GameError(f"attack(oracle) must return the number 0 or 1, but it returned {raw!r}.")
    return raw


def read_record(raw, keys):
    if not isinstance(raw, dict) or set(raw) != set(keys):
        raise GameError(f"attack(oracle) must return a dict with exactly the keys {', '.join(keys)}, for example {{{', '.join(repr(k) + ': ...' for k in keys)}}}.")
    return raw


# --- running games -------------------------------------------------------------

def wilson(wins, trials):
    p = wins / trials
    denominator = 1 + Z_95 ** 2 / trials
    center = (p + Z_95 ** 2 / (2 * trials)) / denominator
    radius = Z_95 / denominator * math.sqrt(p * (1 - p) / trials + Z_95 ** 2 / (4 * trials ** 2))
    return max(0.0, center - radius), min(1.0, center + radius)


def play(make_game, attack):
    """One independent game. Returns the outcome dict (won, ...)."""
    game = make_game()
    if isinstance(attack, ProgramSource):
        attack = attack.instantiate()
    result = attack(game.oracle if inspect.iscoroutinefunction(attack) else SyncOracle(game))
    if inspect.isawaitable(result):
        result = asyncio.run(result) if not _in_loop() else result
    return game.finish(result)


def _in_loop():
    try:
        asyncio.get_running_loop()
        return True
    except RuntimeError:
        return False


def run_trials(make_game, attack, trials, distinguishing):
    """Play `trials` games. The first error stops the batch, as in the browser lab."""
    wins = completed = 0
    for _ in range(trials):
        outcome = play(make_game, attack)
        completed += 1
        wins += bool(outcome["won"])
    low, high = wilson(wins, completed)
    report = {"trials": completed, "wins": wins, "success": wins / completed, "success_interval": (low, high)}
    if distinguishing:
        report["advantage"] = 2 * wins / completed - 1
        report["advantage_interval"] = (2 * low - 1, 2 * high - 1)
    return report

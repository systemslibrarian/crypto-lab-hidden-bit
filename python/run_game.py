#!/usr/bin/env python3
"""Run your adversary against a Hidden Bit game, on your own computer.

    python run_game.py --list
    python run_game.py H1 starters/H1.py
    python run_game.py H14 my_attack.py --trials 500
    python run_game.py H14 solutions/H14.py --sound   # same attack, flaw removed

Your file defines `def adversary(oracle) -> int:` (the collision exercises
H10-H13 use `def attack(oracle) -> dict[str, bytes]:`), exactly as in the
browser lab. The helpers (hex, xor, blocks, concat, equal, complement, fill)
are already in scope, as they are in the browser editor; you do not need to
import them.

As on the page, your program runs in a separate Python process. It gets an
`oracle` with the game's methods and nothing else: the key and the hidden bit
stay in this process. Each game may take at most 4 seconds of your program's
time. The first broken rule ends the game and the whole run, even when your
program catches the error.

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
"""

import argparse
import json
import os
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from labkit import helpers  # noqa: E402
from labkit.game import GameError, ProgramSource, decode, encode, read_guess, run_trials  # noqa: E402

TIME_LIMIT = 4.0     # seconds of your program's time per game, as on the page
START_LIMIT = 60.0   # seconds for the separate Python process to start
ENTRY_POINTS = ("adversary", "forge", "recover", "predict", "build_input", "attack")  # as on the page


def load_attack(path):
    """Load a program to run in THIS process (the tests use this with the shipped solutions).

    Capture and compile once, as the browser captures source for one Run, then
    execute it once per game so its globals and mutable defaults start fresh.
    The command line does not use this: it runs your program in a separate process.
    """
    source = Path(path).read_text(encoding="utf-8")
    code = compile(source, str(path), "exec")

    def instantiate():
        namespace = {"__name__": "__student__"}
        namespace.update({name: getattr(helpers, name) for name in helpers.__all__})
        exec(code, namespace)
        attack = next((namespace[name] for name in ENTRY_POINTS if callable(namespace.get(name))), None)
        if not callable(attack):
            raise SystemExit(f"{path}: define the entry point shown by the exercise's starter at the top level.")
        return attack

    return ProgramSource(instantiate)


# --- the separate process that runs your program ------------------------------

def child_main():
    """Run the program one game at a time; talk to the game only through JSON lines."""
    import asyncio
    import inspect
    import io
    import traceback

    # Protocol lines use copies of the original stdin and stdout. Your print()
    # goes to the terminal (stderr), and input() reads nothing.
    link_in = os.fdopen(os.dup(0), "r", encoding="utf-8")
    link_out = os.fdopen(os.dup(1), "w", encoding="utf-8")
    os.dup2(2, 1)
    null = os.open(os.devnull, os.O_RDONLY)
    os.dup2(null, 0)
    sys.stdin = io.TextIOWrapper(io.BytesIO(), encoding="utf-8")
    sys.stdout = sys.stderr

    def send(message):
        link_out.write(json.dumps(message) + "\n")
        link_out.flush()

    def receive():
        line = link_in.readline()
        if not line:
            raise SystemExit(0)
        return json.loads(line)

    filename = "<your program>"

    def describe(error):
        if isinstance(error, GameError):
            return str(error)[:500]
        line = None
        if isinstance(error, SyntaxError) and error.filename == filename:
            line = error.lineno
        else:
            for frame in reversed(traceback.extract_tb(error.__traceback__)):
                if frame.filename == filename:
                    line = frame.lineno
                    break
        text = f"{type(error).__name__}: {error}"
        if "coroutine" in str(error):
            text += " (an oracle call returns a coroutine: write y = await oracle.f(m))"
        return (f"Line {line}: {text}" if line is not None else text)[:500]

    def play_one(run):
        names, result_format, pending_message = run["methods"], run["resultFormat"], run["pendingMessage"]
        failures = []
        pending = set()

        def query(name, argument):
            try:
                send({"type": "query", "method": name, "argument": encode(argument)})
                reply = receive()
                if reply.get("type") != "reply":
                    raise SystemExit(0)
                return decode(reply["value"])
            except BaseException as error:
                # Catching a refused call in your program must not score the game.
                failures.append(error)
                raise

        def method(name, asynchronous):
            def call(*args):
                argument = args[0] if len(args) == 1 else list(args)
                if not asynchronous:
                    return query(name, argument)

                async def complete():
                    try:
                        return query(name, argument)
                    finally:
                        pending.discard(awaitable)

                awaitable = complete()
                pending.add(awaitable)
                return awaitable
            call.__name__ = name
            return staticmethod(call)

        def oracle_for(asynchronous):
            def missing(self, name):
                raise AttributeError(f"The oracle has no method {name!r}. This game offers: {', '.join(names)}.")

            def read_only(self, name, value):
                raise AttributeError("The oracle is read-only.")

            members = {name: method(name, asynchronous) for name in names}
            members.update(__slots__=(), __getattr__=missing, __setattr__=read_only,
                           __dir__=lambda self: list(names), __repr__=lambda self: f"<oracle: {', '.join(names)}>")
            return type("Oracle", (), members)()

        try:
            namespace = {"__name__": "__student__"}
            namespace.update({name: getattr(helpers, name) for name in helpers.__all__})
            exec(compile(run["source"], filename, "exec"), namespace)
            entry = next((name for name in ENTRY_POINTS if callable(namespace.get(name))), None)
            if entry is None:
                raise GameError("Define the exercise's entry point, such as def adversary(oracle) -> int:, at the top level of your program.")
            program = namespace[entry]
            asynchronous = inspect.iscoroutinefunction(program)
            oracle = oracle_for(asynchronous)
            namespace["oracle"] = oracle
            result = program() if entry == "build_input" and not inspect.signature(program).parameters else program(oracle)
            if inspect.isawaitable(result):
                async def wait(awaitable):
                    return await awaitable
                result = asyncio.run(wait(result))
            if failures:
                raise failures[0]
            if pending:
                raise GameError(pending_message)
            if result is None:
                raise GameError(
                    "attack(oracle) finished without returning anything. End it with return, such as "
                    "return 1 for a guess or return {'x1': a, 'x2': b} for a collision. "
                    "Check that every path through your code reaches a return.")
            if result_format == "bit":
                if result is True or result is False:  # as on the page
                    result = int(result)
                if not isinstance(result, int) or result not in (0, 1):
                    raise GameError("attack(oracle) must return the number 0 or 1.")
            return {"type": "done", "ok": True, "result": encode(result)}
        except BaseException as error:  # SystemExit and KeyboardInterrupt end the game too
            return {"type": "done", "ok": False, "message": describe(error)}
        finally:
            for awaitable in tuple(pending):
                if inspect.getcoroutinestate(awaitable) == inspect.CORO_CREATED:
                    awaitable.close()

    send({"type": "ready"})
    while True:
        message = receive()
        if message.get("type") != "run":
            return
        send(play_one(message))


# --- this process: it holds every game -----------------------------------------

class SeparateProcess:
    """One separate Python process for a run, as the page keeps one Python worker.

    run_trials() calls play_game() for each fresh game. Only method names,
    arguments, answers and the final result cross between the two processes.
    """

    def __init__(self, path, time_limit=TIME_LIMIT):
        self.source = Path(path).read_text(encoding="utf-8")
        self.time_limit = time_limit
        self.process = subprocess.Popen(
            [sys.executable, str(HERE / "run_game.py"), "--child"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=str(HERE),
            text=True, encoding="utf-8", bufsize=1,
        )
        self.lines = queue.Queue()
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()
        if self._next(START_LIMIT, "Python did not start within 60 seconds.").get("type") != "ready":
            self.close()
            raise GameError("The separate Python process did not start correctly.")

    def _read(self):
        for line in self.process.stdout:
            self.lines.put(line)
        self.lines.put(None)

    def _next(self, seconds, late):
        try:
            line = self.lines.get(timeout=max(0.0, seconds))
        except queue.Empty:
            self.close()
            raise GameError(late) from None
        if line is None:
            self.close()
            raise GameError("Your program ended its Python process. Return an answer instead.")
        try:
            message = json.loads(line)
        except ValueError:
            message = None
        if not isinstance(message, dict):
            self.close()
            raise GameError("The Python runner sent an invalid oracle request.")
        return message

    def _send(self, message):
        self.process.stdin.write(json.dumps(message) + "\n")
        self.process.stdin.flush()

    def play_game(self, game):
        """Run the program once against `game` and return the game's outcome."""
        names = list(game.methods)
        pending = (f"Await every oracle.{names[0]} call before returning your result." if len(names) == 1
                   else "Await every oracle call before returning your result.")
        self._send({"type": "run", "source": self.source, "methods": names, "pendingMessage": pending,
                    "resultFormat": "bit" if game.parse is read_guess else "wire"})
        late = (f"Student code exceeded its {self.time_limit * 1000:.0f} ms time limit. "
                "The Python process was stopped.")
        left = self.time_limit  # only your program's time counts, not the game's own work
        while True:
            started = time.monotonic()
            message = self._next(left, late)
            left -= time.monotonic() - started
            kind = message.get("type")
            if kind == "query":
                name = message.get("method")
                if not isinstance(name, str) or name not in game.methods:
                    self.close()
                    raise GameError("Your program asked for an oracle method this game does not have.")
                try:
                    answer = game.call(name, decode(message.get("argument")))
                except Exception as error:  # the game is over at the first broken rule
                    self.close()
                    raise GameError(str(error)) from None
                self._send({"type": "reply", "value": encode(answer)})
            elif kind == "done":
                if not message.get("ok"):
                    self.close()
                    raise GameError(str(message.get("message", "Your program failed.")))
                try:
                    return game.finish(decode(message.get("result")))
                except Exception as error:
                    self.close()
                    raise GameError(str(error)) from None
            else:
                self.close()
                raise GameError("The Python runner sent an invalid oracle request.")

    def close(self):
        if self.process.poll() is None:
            self.process.kill()
        self.process.wait()
        self.reader.join(timeout=5)
        for stream in (self.process.stdin, self.process.stdout):
            try:
                stream.close()
            except OSError:
                pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def main(argv=None):
    from labkit.hidden_bit import EXERCISES

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("exercise", nargs="?", help="H1 ... H15")
    parser.add_argument("program", nargs="?", help="your attack file")
    parser.add_argument("--trials", type=int, default=200, help="independent games, 1 to 10000 (default 200)")
    parser.add_argument("--sound", action="store_true", help="play against the sound control instead")
    parser.add_argument("--list", action="store_true", help="list the exercises")
    args = parser.parse_args(argv)
    if args.list or not args.exercise:
        for ref, (identifier, kind, _factory) in EXERCISES.items():
            print(f"{ref:4} {identifier:24} {kind}")
        return 0
    ref = args.exercise.upper()
    if ref not in EXERCISES:
        raise SystemExit(f"Unknown exercise {args.exercise!r}. Try --list.")
    if not args.program:
        raise SystemExit("Name your attack file, e.g. python run_game.py H1 starters/H1.py")
    if not 1 <= args.trials <= 10_000:
        parser.error("--trials must be from 1 to 10000")
    identifier, kind, factory = EXERCISES[ref]
    variant = "sound" if args.sound else "weak"
    try:
        with SeparateProcess(args.program) as program:
            report = run_trials(lambda: factory(variant), program, args.trials, kind == "distinguishing")
    except GameError as error:
        print(f"RUN DID NOT COMPLETE: {error}")
        return 1
    low, high = report["success_interval"]
    print(f"{ref} {identifier} ({variant}): {report['wins']} wins in {report['trials']} games")
    print(f"  success rate {report['success']:.4f}, Wilson 95% interval {low:.4f} to {high:.4f}")
    if "advantage" in report:
        a_low, a_high = report["advantage_interval"]
        print(f"  advantage 2p - 1 = {report['advantage']:+.4f}, interval {a_low:+.4f} to {a_high:+.4f}")
    print("A sample is not a proof. Compare this with your own calculation.")
    return 0


if __name__ == "__main__":
    if sys.argv[1:] == ["--child"]:
        child_main()
        sys.exit(0)
    sys.exit(main())

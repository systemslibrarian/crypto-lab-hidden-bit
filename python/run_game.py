#!/usr/bin/env python3
"""Run your adversary against a Hidden Bit game, on your own computer.

    python run_game.py --list
    python run_game.py H1 starters/H1.py
    python run_game.py H14 my_attack.py --trials 500
    python run_game.py H14 solutions/H14.py --sound   # same attack, flaw removed

Your file defines `def adversary(oracle) -> int:` (collision exercises retain `def attack(oracle) -> dict[str, bytes]:`), exactly as in the browser lab.
The helpers (xor, blocks, concat, equal, complement, fill) are already in
scope, as they are in the browser editor; you do not need to import them.

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from labkit import helpers  # noqa: E402
from labkit.game import GameError, ProgramSource, run_trials  # noqa: E402
from labkit.hidden_bit import EXERCISES  # noqa: E402


def load_attack(path):
    # Capture and compile once, as the browser captures source for one Run.
    # Execute once per game so source globals and mutable defaults start fresh.
    source = Path(path).read_text(encoding="utf-8")
    code = compile(source, str(path), "exec")

    def instantiate():
        namespace = {"__name__": "__student__"}
        namespace.update({name: getattr(helpers, name) for name in helpers.__all__})
        exec(code, namespace)
        attack = next((namespace[name] for name in ("adversary", "attack") if callable(namespace.get(name))), None)
        if not callable(attack):
            raise SystemExit(f"{path}: define the entry point shown by the exercise's starter at the top level.")
        return attack

    return ProgramSource(instantiate)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("exercise", nargs="?", help="H1 ... H15")
    parser.add_argument("program", nargs="?", help="your attack file")
    parser.add_argument("--trials", type=int, default=200, help="independent games (default 200)")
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
    identifier, kind, factory = EXERCISES[ref]
    attack = load_attack(args.program)
    variant = "sound" if args.sound else "weak"
    try:
        report = run_trials(lambda: factory(variant), attack, args.trials, kind == "distinguishing")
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
    sys.exit(main())

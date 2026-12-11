"""Check all fifteen worked answers through the actual home-kit CLI.

Run: python -B tools/check-python-cli.py docs/evidence/python-cli.json
Prevents: a working library harness masking broken CLI entry-point behavior.
Reads: python/run_game.py and the fifteen shipped solution files as subprocesses.

The sample counts and acceptance limits are fixed before collecting results.
The corresponding eleven distinguishing decisions are included in the
independent statistical-plan calculator; collision answers are exact checks.
No product statistics implementation is imported here.
"""

import datetime
import json
import math
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main():
    rows = []
    for number in range(1, 16):
        ref = f"H{number}"
        n, low, high = ((600, 525, 588) if number == 6 else
                        (3000, 1726, 3000) if number == 15 else
                        (400, 391, 400) if number == 5 else (200, 200, 200))
        command = [sys.executable, "-B", "run_game.py", ref,
                   f"solutions/{ref}.py", "--trials", str(n)]
        started = time.monotonic()
        process = subprocess.run(command, cwd=ROOT / "python", text=True,
                                 capture_output=True, timeout=240)
        if process.returncode:
            raise AssertionError(f"{ref}: CLI failed\n{process.stdout}\n{process.stderr}")
        summary = re.search(rf"^{ref} .+ \(weak\): (\d+) wins in (\d+) games$", process.stdout, re.M)
        if not summary:
            raise AssertionError(f"{ref}: missing actual CLI report\n{process.stdout}")
        wins, completed = map(int, summary.groups())
        if completed != n or not low <= wins <= high:
            raise AssertionError(f"{ref}: {wins}/{completed} outside predefined {low}..{high}/{n}")
        interval = re.search(r"success rate (\S+), Wilson 95% interval (\S+) to (\S+)", process.stdout)
        if not interval:
            raise AssertionError(f"{ref}: missing CLI interval")
        displayed = list(map(float, interval.groups()))
        p, z = wins / n, 1.959963984540054
        denominator = 1 + z * z / n
        center = (p + z * z / (2 * n)) / denominator
        radius = z / denominator * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
        expected = [p, max(0, center - radius), min(1, center + radius)]
        if any(abs(actual - exact) > 0.00005001 for actual, exact in zip(displayed, expected)):
            raise AssertionError(f"{ref}: CLI's rounded rate/interval do not match observed counts")
        row = {"exercise": ref, "trials": n, "wins": wins,
               "acceptance": {"minimumWins": low, "maximumWins": high},
               "displayedSuccessAndWilson95": displayed,
               "independentSuccessAndWilson95": expected,
               "durationSeconds": time.monotonic() - started, "stdout": process.stdout}
        if not 10 <= number <= 13:
            advantage = re.search(r"advantage 2p - 1 = (\S+), interval (\S+) to (\S+)", process.stdout)
            if not advantage:
                raise AssertionError(f"{ref}: missing signed-advantage report")
            displayed_advantage = list(map(float, advantage.groups()))
            if any(abs(actual - (2 * exact - 1)) > 0.00005001 for actual, exact in zip(displayed_advantage, expected)):
                raise AssertionError(f"{ref}: signed advantage does not match observed counts")
            row["displayedAdvantageAndWilson95"] = displayed_advantage
        rows.append(row)
        print(f"{ref}: {wins}/{n}, CLI and independent arithmetic passed", flush=True)
    result = {"schema": "hidden-bit-python-cli/v1",
              "recordedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
              "samplingPlan": "All fifteen actual CLI references; fixed counts, one decision, no reruns. See statistical-acceptance.md.",
              "rows": rows}
    output = json.dumps(result, indent=2) + "\n"
    if len(sys.argv) > 1:
        Path(sys.argv[1]).write_text(output)
    else:
        print(output, end="")


if __name__ == "__main__":
    main()

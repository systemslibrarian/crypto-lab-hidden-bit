# Hidden Bit — take-home Python kit

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
The exercises build on Mihir Bellare's public lecture notes and videos
(UCSD CSE 207; <https://cseweb.ucsd.edu/~mihir/teaching.html>).

The same fifteen games as the lab's **Challenge** panel (H1–H15), run on
your own computer. Your program is the same in both places:

```python
def adversary(oracle) -> int:
    y0 = oracle.f(bytes(16))
    y1 = oracle.f(fill(16, 0xFF))
    return 1 if xor(y0, y1) == fill(16, 0xFF) else 0
```

## Setup

Python 3.10 or newer, and the `cryptography` package (for AES and DES; nothing
in this kit hand-rolls a block cipher):

```bash
pip install cryptography
```

## Run a game

```bash
python run_game.py --list                       # the exercises
python run_game.py H1 starters/H1.py            # a starter: guesses, so about 0
python run_game.py H14 my_attack.py --trials 500
python run_game.py H14 solutions/H14.py --sound # the same attack once the flaw is removed
```

The report gives the success rate, the advantage 2p − 1 for distinguishing games,
and a Wilson 95% interval, exactly as the lab page does. A sample is not a proof:
compare it with your own calculation.

Helpers already in scope, with no import (the browser editor has the same helpers):
`hex`, `xor`, `blocks`, `concat`, `equal`, `complement`, `fill`. Python itself gives you
`bytes(16)`, `bytes.fromhex(...)`, `.hex()`, slicing and `int.from_bytes`.

## What is here

| Folder | Contents |
|---|---|
| `starters/` | One starter per exercise: the right shape, no attack. |
| `solutions/` | One worked solution per exercise, with the reasoning as comments. The solutions are public on purpose: these exercises are practice, not graded assessment. |
| `labkit/` | The games (`hidden_bit.py`), the harness (`game.py`), the primitives (`primitives.py`) and the helpers (`helpers.py`, the same file the browser loads). |
| `oracle.py` | Public game factory and deterministic oracle adapters; the AES implementation comes from cryptography. |
| `fixtures/independent-oracles.json` | Frozen NIST/RFC outputs and independently derived multi-block adapter checks; shared with browser JavaScript tests. |
| `fixtures/vectors.json` | Outputs of the lab's JavaScript constructions under fixed keys. |
| `tests/` | `python -m unittest discover -s tests` checks the primitives against published vectors (FIPS 197, NIST SP 800-38G FF1, RFC 4493), reproduces every fixture byte for byte, and runs every solution, starter and sound control. |

H14 and H15 are Dual Counter Mode, designed by M. Boyle and C. Salter (NSA, 2001);
the attacks are from P. Donescu, V. D. Gligor and D. Wagner,
[“A Note on NSA's Dual Counter Mode of Encryption”](https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf) (2001).
This lab's choice for the mode's update function f, which the note does not fix,
is multiplication by t in GF(2¹²⁸) modulo t¹²⁸ + t⁷ + t² + t + 1.

The kit is generated from the lab's own sources; `src/python-kit.test.ts` fails
if the starters, solutions or fixture vectors drift from what the page runs.

The four existing collision exercises retain `def attack(oracle) -> dict[str, bytes]:`, returning exactly `x1` and `x2`. Synchronous oracle calls return real answers immediately to your Python code; the browser waits for its JavaScript oracle internally. Existing asynchronous `attack` programs remain supported with `await`. `hex("00ff")` parses hexadecimal text; `data.hex()` formats bytes.

The kit permanently invalidates a game after a refused oracle call, even if student code catches the error. Legacy asynchronous programs must await every oracle call. A file loaded by the CLI is captured once per run and executed in a fresh helper namespace for every game, resetting its globals and default arguments. Imported modules can remain cached; this is local code execution, not a browser sandbox. The independent adapter fixtures also check H4, both H7 worlds, H8 framing and H9 state across calls. The test suite uses the predefined acceptance plan in `../docs/statistical-acceptance.md`; errors in reference or control programs cannot count as passing tests.

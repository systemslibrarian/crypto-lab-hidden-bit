# Hidden Bit — take-home Python kit

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).
The exercises build on Mihir Bellare's public lecture notes and videos
(UCSD CSE 207; <https://cseweb.ucsd.edu/~mihir/teaching.html>).

The fifteen lecture-note games of the lab's **Challenge** panel (H1–H15),
run on your own computer. (The panel's three original exercises, AES-ECB and
the two warm-up toys, are on the page only.) Your program is the same in both
places:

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

## Rules, as on the page

- Distinguishing games (H1–H9, H14, H15): write `def adversary(oracle) -> int:` and
  return 1 for real or 0 for random. In H7 (left-or-right), return 1 if M1 was
  encrypted and 0 if M0 was. `True` and `False` count as 1 and 0.
- Collision games (H10–H13): write `def attack(oracle) -> dict[str, bytes]:` and
  return `{"x1": x1, "x2": x2}` with two different inputs.
- Call the oracle directly: `y = oracle.f(m)`. (An `async def` program also works;
  then write `y = await oracle.f(m)`.)
- Each card's budget holds here too. H6 allows 2,000 inputs in total, in at most
  1,000 calls: one call can carry a list, `oracle.f([x1, x2, ...])`.
- Values travel as on the page: a tuple is sent as a list, and a whole number
  written as `3.0` is sent as `3`. Numbers larger than 2^53 - 1 cannot be sent;
  send bytes instead.
- Your program runs in a separate Python process. It gets an `oracle` with the
  game's methods and nothing else; the key and the hidden bit stay in the
  `run_game.py` process. Each game may take at most 4 seconds of your program's time.
- The first broken rule (an over-budget call, a wrong input, a wrong answer, an
  error in your code) ends the game and the whole run, even if your program
  catches the error. Such a game is never counted as a win or a loss.
- Every game runs your file again from the start, with fresh variables.
- `hex("00ff")` turns hexadecimal text into bytes; `data.hex()` does the reverse.

The tests use the fixed sample sizes and limits in `../docs/statistical-acceptance.md`.
The fixtures also check H4, both H7 worlds, the H8 layout and the H9 chain across calls.

# Trusted bootstrap for the in-browser Python runner (Pyodide). It runs once
# per worker, after python/labkit/helpers.py, and defines _crypto_lab_run.
# The student's program never sees the key or the hidden bit: each oracle call
# is a JSON message to the page, which keeps all challenger state.
import inspect
import io
import json
import sys
import traceback
import warnings

warnings.filterwarnings("ignore", message=r"coroutine .* was never awaited")

_FILENAME = "<your program>"
_HELPER_NAMES = ("xor", "blocks", "concat", "equal", "complement", "fill")
_HELPERS = {name: globals()[name] for name in _HELPER_NAMES}
_SAFE_INT = 2**53 - 1
_BYTES_TAG = "__bytes__"


class _StudentError(Exception):
    """An error whose message is already written for the student."""


def _encode(value, depth=0):
    """Python value -> JSON-safe tree; bytes travel as {"__bytes__": hex}."""
    if depth > 8:
        raise _StudentError("Your result is nested too deeply (more than 8 levels).")
    if value is None or isinstance(value, (bool, str)):
        return value
    if isinstance(value, int):
        if abs(value) > _SAFE_INT:
            raise _StudentError(f"The number {value} is too large to send; send bytes instead, e.g. value.to_bytes(16, 'big').")
        return value
    if isinstance(value, float):
        if value != value or value in (float("inf"), float("-inf")):
            raise _StudentError("Numbers sent to the lab must be finite.")
        return value
    if isinstance(value, (bytes, bytearray, memoryview)):
        return {_BYTES_TAG: bytes(value).hex()}
    if isinstance(value, (list, tuple)):
        return [_encode(item, depth + 1) for item in value]
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if not isinstance(key, str) or key == _BYTES_TAG:
                raise _StudentError(f"Dictionary keys must be plain strings, such as 'message' and 'tag'; got {key!r}.")
            out[key] = _encode(item, depth + 1)
        return out
    if inspect.isawaitable(value):
        raise _StudentError("You passed or returned a coroutine. Oracle calls must be awaited: y = await oracle.f(m).")
    raise _StudentError(f"The lab cannot send a value of type {type(value).__name__}. Use bytes, int, str, list or dict.")


def _decode(value):
    if isinstance(value, list):
        return [_decode(item) for item in value]
    if isinstance(value, dict):
        if set(value) == {_BYTES_TAG}:
            return bytes.fromhex(value[_BYTES_TAG])
        return {key: _decode(item) for key, item in value.items()}
    return value


class _Oracle:
    """The student's view of the game: named async methods and nothing else."""

    __slots__ = ("_names", "_call")

    def __init__(self, names, call):
        object.__setattr__(self, "_names", tuple(names))
        object.__setattr__(self, "_call", call)

    def __getattr__(self, name):
        names = object.__getattribute__(self, "_names")
        if name not in names:
            raise AttributeError(f"The oracle has no method {name!r}. This game offers: {', '.join(names)}.")
        call = object.__getattribute__(self, "_call")

        async def method(*args):
            argument = args[0] if len(args) == 1 else list(args)
            return await call(name, argument)

        method.__name__ = name
        return method

    def __setattr__(self, name, value):
        raise AttributeError("The oracle is read-only.")

    def __dir__(self):
        return list(object.__getattribute__(self, "_names"))

    def __repr__(self):
        return f"<oracle: {', '.join(object.__getattribute__(self, '_names'))}>"


def _describe(error):
    if isinstance(error, _StudentError):
        return str(error)[:500]
    line = None
    if isinstance(error, SyntaxError) and error.filename == _FILENAME:
        line = error.lineno
    else:
        for frame in reversed(traceback.extract_tb(error.__traceback__)):
            if frame.filename == _FILENAME:
                line = frame.lineno
                break
    text = f"{type(error).__name__}: {error}"
    if "coroutine" in str(error):
        text += " (an oracle call returns a coroutine: write y = await oracle.f(m))"
    if line is not None:
        text = f"Line {line}: {text}"
    return text[:500]


async def _crypto_lab_run(source, methods_json, result_format, pending_message, invoke):
    """Run one game. Returns a JSON string: {ok, result | message, output}."""
    output = io.StringIO()
    saved = sys.stdout, sys.stderr
    pending = [0]

    async def call(name, argument):
        payload = json.dumps(_encode(argument))
        pending[0] += 1
        try:
            reply = await invoke(name, payload)
        finally:
            pending[0] -= 1
        return _decode(json.loads(str(reply)))

    try:
        sys.stdout = sys.stderr = output
        namespace = {"__name__": "__student__"}
        namespace.update(_HELPERS)
        exec(compile(source, _FILENAME, "exec"), namespace)
        attack = namespace.get("attack")
        if not callable(attack):
            raise _StudentError("Define async def attack(oracle): at the top level of your program.")
        result = attack(_Oracle(json.loads(methods_json), call))
        if inspect.isawaitable(result):
            result = await result
        if pending[0]:
            raise _StudentError(pending_message)
        if result is None:
            raise _StudentError(
                "attack(oracle) finished without returning anything. End it with return, such as "
                "return 1 for a guess or return {'message': m, 'tag': t} for a forgery. "
                "Check that every path through your code reaches a return."
            )
        if result_format == "bit":
            if result is True or result is False:
                result = int(result)
            if not isinstance(result, int) or result not in (0, 1):
                raise _StudentError("attack(oracle) must return the number 0 or 1.")
        body = {"ok": True, "result": _encode(result)}
    except BaseException as error:  # SystemExit and KeyboardInterrupt end the game too
        body = {"ok": False, "message": _describe(error)}
    finally:
        sys.stdout, sys.stderr = saved
    body["output"] = output.getvalue()[-4000:]
    return json.dumps(body)

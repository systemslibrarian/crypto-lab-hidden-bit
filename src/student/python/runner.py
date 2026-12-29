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
_HELPER_NAMES = ("hex", "xor", "blocks", "concat", "equal", "complement", "fill")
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

        def method(*args):
            argument = args[0] if len(args) == 1 else list(args)
            return call(name, argument)

        method.__name__ = name
        return method

    def __setattr__(self, name, value):
        raise AttributeError("The oracle is read-only.")

    def __dir__(self):
        return list(object.__getattribute__(self, "_names"))

    def __repr__(self):
        return f"<oracle: {', '.join(object.__getattribute__(self, '_names'))}>"


class _SyncOracle(_Oracle):
    """Suspend this Python stack until the real parent-side oracle replies."""

    def __getattr__(self, name):
        from pyodide.ffi import run_sync
        method = super().__getattr__(name)

        def synchronous(*args):
            return run_sync(method(*args))

        return synchronous


# What a program that forgot its return statement should end with, by entry point.
def _call_name(entry, function):
    """The entry point as its author wrote it, such as predict(scenario)."""
    # Not inspect.signature: from Python 3.14 on it evaluates the annotations, and a name that the
    # program only mentions there would then stop a program that runs.
    code = getattr(function, "__code__", None)
    names = code.co_varnames[:code.co_argcount] if code else ("oracle",)
    return f"{entry}({', '.join(names)})"


def _shown(value):
    """A short, single-line picture of a value for an error message."""
    try:
        text = repr(value)
    except Exception:
        text = f"a value of type {type(value).__name__}"
    return text if len(text) <= 60 else f"{text[:57]}..."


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
    # str() of a SyntaxError repeats the file name and the line that are given here already.
    reason = error.msg if isinstance(error, SyntaxError) and error.msg else str(error)
    text = f"{type(error).__name__}: {reason}" if reason else type(error).__name__
    if "coroutine" in str(error):
        text += " (an oracle call returns a coroutine: write y = await oracle.f(m))"
    if line is not None:
        text = f"Line {line}: {text}"
    return text[:500]


async def _crypto_lab_run(source, methods_json, result_format, pending_message, invoke):
    """Run one game. Returns a JSON string: {ok, result | message, output}."""
    output = io.StringIO()
    saved = sys.stdout, sys.stderr
    pending = set()
    failures = []

    def call(name, argument):
        # Register at call creation, before the returned coroutine is awaited.
        # Otherwise a forgotten await never enters the coroutine body and is
        # indistinguishable from making no call at all.
        async def complete():
            try:
                payload = json.dumps(_encode(argument))
                reply = await invoke(name, payload)
                return _decode(json.loads(str(reply)))
            except BaseException as error:
                # A local wire error can occur before the parent sees a query.
                # Catching that error in student code must not score the game.
                failures.append(error)
                raise
            finally:
                pending.discard(awaitable)

        awaitable = complete()
        pending.add(awaitable)
        return awaitable

    try:
        sys.stdout = sys.stderr = output
        namespace = {"__name__": "__student__"}
        namespace.update(_HELPERS)
        exec(compile(source, _FILENAME, "exec"), namespace)
        entry = next((name for name in ("adversary", "forge", "recover", "predict", "build_input", "attack")
                      if callable(namespace.get(name))), "attack")
        attack = namespace.get(entry)
        if not callable(attack):
            raise _StudentError("Define the exercise's entry point, such as def adversary(oracle) -> int:, at the top level of your program.")
        called = _call_name(entry, attack)
        asynchronous = inspect.iscoroutinefunction(attack)
        if not asynchronous:
            from pyodide.ffi import can_run_sync
            if not can_run_sync():
                raise _StudentError("Python could not run synchronous oracle calls in this browser. Update your browser or use the take-home Python kit.")
        oracle = (_Oracle if asynchronous else _SyncOracle)(json.loads(methods_json), call)
        # A Build program with no arguments may use only the public oracle
        # advertised by its contract; the parent still owns all private state.
        namespace["oracle"] = oracle
        result = attack() if entry == "build_input" and not inspect.signature(attack).parameters else attack(oracle)
        if inspect.isawaitable(result):
            result = await result
        if failures:
            raise failures[0]
        if pending:
            raise _StudentError(pending_message)
        if result is None:
            hint = "return 1 or return 0" if result_format == "bit" else "a return statement in the form that the starter shows"
            raise _StudentError(
                f"{called} finished without returning anything. End it with {hint}. "
                "Check that every path through your code reaches it."
            )
        if result_format == "bit":
            if result is True or result is False:
                result = int(result)
            if not isinstance(result, int) or result not in (0, 1):
                raise _StudentError(f"{called} must return the number 0 or 1, but it returned {_shown(result)}.")
        # The ordinary message/tag Forge contract is a concrete tuple. Adapt
        # only that named entry point, leaving legacy structured games intact.
        if entry == "forge" and isinstance(result, tuple) and len(result) == 2:
            if not all(isinstance(value, bytes) for value in result):
                raise _StudentError("forge(oracle) must return tuple[bytes, bytes]: (message, tag).")
            result = {"message": result[0], "tag": result[1]}
        body = {"ok": True, "result": _encode(result)}
    except BaseException as error:  # SystemExit and KeyboardInterrupt end the game too
        body = {"ok": False, "message": _describe(error)}
    finally:
        # Close unstarted calls explicitly so a rejected program does not
        # leave abandoned coroutine objects or warnings behind.
        for awaitable in tuple(pending):
            if inspect.getcoroutinestate(awaitable) == inspect.CORO_CREATED:
                awaitable.close()
        pending.clear()
        sys.stdout, sys.stderr = saved
    body["output"] = output.getvalue()[-4000:]
    return json.dumps(body)

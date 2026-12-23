"""The Hidden Bit lecture-note games (H1-H15), mirroring src/game/lecture/exercises.ts.

Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).

Each factory makes one fresh game: new key, new fair hidden bit. `variant`
"weak" is the construction on the card; "sound" swaps in a sound construction
behind the same oracle, which is how the tests show a correct attack measures
about zero when the flaw is removed.
"""

import secrets

from .game import Game, GameError, Method, read_bytes, read_guess, read_record
from .primitives import (
    N, aes_decrypt, aes_encrypt, complement, dcm_fresh_encrypt, dcm_v1_encrypt, dcm_v2_encrypt, des_encrypt,
    ff1_encrypt, gf_inv, gf_mul, hmac_sha256, mul_t, random_bytes, sha256, split_blocks, xor_bytes,
)

PUBLIC_PI_KEY = bytes.fromhex("000102030405060708090a0b0c0d0e0f")
DCM_SPI = 0x00001001
FF1_QUERIES = 2000
FF1_CALLS = 1000  # H6's own call limit, as on the page (its Python runner stops at 1,024 calls)


def pi(x):
    return aes_encrypt(PUBLIC_PI_KEY, x)


def pi_inverse(y):
    return aes_decrypt(PUBLIC_PI_KEY, y)


def _bit():
    return random_bytes(1)[0] & 1


def _judge_bit(bit, world_names):
    def judge(guess, _log):
        return {"won": guess == bit, "bit": bit, "guess": guess, "world": world_names[bit]}
    return judge


def distinguishing(budget, method, parse, real, random_world, extra=None, lr=False):
    """real(x) is the construction; random_world(x, length) the random answer."""
    bit = _bit()

    def run(argument):
        x = parse(argument)
        if lr:
            return real(x, bit)
        answer = real(x)
        return answer if bit == 1 else random_world(x, len(answer))

    methods = {method: Method(run)}
    methods.update(extra or {})
    names = {1: "right message M1" if lr else "real construction", 0: "left message M0" if lr else "random"}
    return Game(methods, budget, _judge_bit(bit, names), read_guess)


def prf(budget, f, rule, extra=None):
    table = {}

    def random_function(x, length):
        if x not in table:
            table[x] = random_bytes(length)
        return table[x]

    return distinguishing(budget, "f", lambda a: read_bytes(a, "oracle.f(M)", **rule), f, random_function, extra)


def collision(tools, hash_function, rule):
    def judge(answer, _log):
        x1 = read_bytes(answer["x1"], "x1", **rule)
        x2 = read_bytes(answer["x2"], "x2", **rule)
        same = x1 == x2
        return {"won": (not same) and hash_function(x1) == hash_function(x2), "identical": same}
    return Game(tools, 0, judge, lambda raw: read_record(raw, ["x1", "x2"]), public_limit=64)


def _pair(argument, name, n=N):
    if not isinstance(argument, list) or len(argument) != 2:
        raise GameError(f"oracle.{name} needs two values.")
    return read_bytes(argument[0], "first value", exact=n), read_bytes(argument[1], "second value", exact=n)


PUBLIC_PERMUTATION = {
    "pi": Method(lambda a: pi(read_bytes(a, "oracle.pi(x)", exact=N)), counted=False),
    "piInverse": Method(lambda a: pi_inverse(read_bytes(a, "oracle.piInverse(y)", exact=N)), counted=False),
}

BLOCKS = dict(multiple_of=N, minimum=N, maximum=8 * N)
DCM_BLOCKS = dict(multiple_of=N, minimum=N, maximum=6 * N)

GF_TOOLS = {
    "mulT": Method(lambda a: mul_t(read_bytes(a, "oracle.mulT(x)", exact=N)), counted=False),
    "gfMul": Method(lambda a: gf_mul(*_pair(a, "gfMul")), counted=False),
    "gfInv": Method(lambda a: gf_inv(read_bytes(a, "oracle.gfInv(a)", exact=N)), counted=False),
}


def feistel(keys, block):
    left, right = block[:8], block[8:]
    for key in keys:
        left, right = right, xor_bytes(left, aes_encrypt(key, right + bytes(8))[:8])
    return left + right


def md_hash(compress, message):
    chain = bytes(N)
    for block in split_blocks(message):
        chain = compress(block, chain)
    return chain


def _dm(x, v):
    return xor_bytes(aes_encrypt(x, v), v)


DM_ZERO = _dm(bytes(N), bytes(N))


def planted_compress(x, v):
    return xor_bytes(_dm(x, v), DM_ZERO)


def _digits(value, width):
    return [int(c) for c in str(value).zfill(width)]


# --- the games -----------------------------------------------------------------

def h1(variant="weak"):
    key = random_bytes(N)
    return prf(2, lambda m: xor_bytes(m, key) if variant == "weak" else aes_encrypt(key, m), dict(exact=N))


def h2(variant="weak"):
    key = random_bytes(N)
    return prf(2, lambda m: pi(xor_bytes(m, key)) if variant == "weak" else aes_encrypt(key, m), dict(exact=N), PUBLIC_PERMUTATION)


def h3(variant="weak"):
    key, mac_key = random_bytes(N), random_bytes(32)
    return prf(2, lambda m: aes_encrypt(key, m) + aes_encrypt(key, complement(m)) if variant == "weak" else hmac_sha256(mac_key, m), dict(exact=N))


def h4(variant="weak"):
    keys = [random_bytes(N) for _ in range(2 if variant == "weak" else 4)]
    return prf(2, lambda m: feistel(keys, m), dict(exact=N))


def h5(variant="weak"):
    key = random_bytes(32)
    return prf(1, lambda m: hmac_sha256(key, m) + bytes(1) if variant == "weak" else hmac_sha256(key, m), dict(maximum=64))


def h6(variant="weak"):
    width = 6 if variant == "weak" else 15
    key, bit, table = random_bytes(16), _bit(), {}
    domain = 10 ** width

    def real(x):
        return int("".join(map(str, ff1_encrypt(key, 10, _digits(x, width)))))

    def random_value(x):
        if x not in table:
            table[x] = secrets.randbelow(domain)
        return table[x]

    calls = [0]

    def run(argument):
        calls[0] += 1
        if calls[0] > FF1_CALLS:
            raise GameError(f"Too many calls: this game allows at most {FF1_CALLS} calls to oracle.f. "
                            "Put many inputs in one call, for example oracle.f([x1, x2, x3]).")
        if not isinstance(argument, list) or not argument:
            raise GameError("oracle.f(list) needs a non-empty list of whole numbers, e.g. oracle.f([0, 1, 2]).")
        if any(not isinstance(x, int) or isinstance(x, bool) or not 0 <= x < 10 ** 6 for x in argument):
            raise GameError("Every input to oracle.f must be a whole number from 0 to 999999.")
        # Both worlds compute FF1 and the table value for every input, so the
        # time a call takes does not tell the worlds apart.
        answers = []
        for x in argument:
            from_cipher, from_table = real(x), random_value(x)
            answers.append(from_cipher if bit == 1 else from_table)
        return answers

    methods = {"f": Method(run, cost=lambda a: len(a) if isinstance(a, list) else 1)}
    return Game(methods, FF1_QUERIES, _judge_bit(bit, {1: "real construction", 0: "random function"}), read_guess)


def h7(variant="weak"):
    key = random_bytes(N)

    def ecb(m):
        return b"".join(aes_encrypt(key, b) for b in split_blocks(m))

    def cbc(m):
        iv, out = random_bytes(N), []
        chain = iv
        for b in split_blocks(m):
            chain = aes_encrypt(key, xor_bytes(b, chain))
            out.append(chain)
        return iv + b"".join(out)

    def parse(argument):
        if not isinstance(argument, list) or len(argument) != 2:
            raise GameError("oracle.lr needs two messages: call oracle.lr(M0, M1).")
        m0, m1 = (read_bytes(a, name, **BLOCKS) for a, name in zip(argument, ("M0", "M1")))
        if len(m0) != len(m1):
            raise GameError("Rejected: M0 and M1 must have equal length.")
        return m0, m1

    return distinguishing(1, "lr", parse, lambda pair, bit: (ecb if variant == "weak" else cbc)(pair[bit]), None, lr=True)


def _cbc_random_iv(key, m, iv=None):
    iv = iv if iv is not None else random_bytes(N)
    out, chain = [iv], iv
    for b in split_blocks(m):
        chain = aes_encrypt(key, xor_bytes(b, chain))
        out.append(chain)
    return b"".join(out)


def h8(variant="weak"):
    key = random_bytes(N)

    def xor_chain(m):
        previous = random_bytes(N)
        out = [previous]
        for b in split_blocks(m):
            previous = xor_bytes(aes_encrypt(key, b), previous)
            out.append(previous)
        return b"".join(out)

    return distinguishing(1, "encrypt", lambda a: read_bytes(a, "oracle.encrypt(M)", **BLOCKS),
                          xor_chain if variant == "weak" else (lambda m: _cbc_random_iv(key, m)), lambda _m, n: random_bytes(n))


def h9(variant="weak"):
    key, state = random_bytes(N), {"chain": None}

    def chained(m):
        if variant == "sound":
            return _cbc_random_iv(key, m)
        first = state["chain"] is None
        out = _cbc_random_iv(key, m, state["chain"])
        state["chain"] = out[-N:]
        return out if first else out[N:]

    return distinguishing(2, "encrypt", lambda a: read_bytes(a, "oracle.encrypt(M)", **BLOCKS), chained, lambda _m, n: random_bytes(n))


def h10(variant="weak"):
    def h(m):
        return md_hash(lambda b, c: pi(xor_bytes(c, b)), m) if variant == "weak" else sha256(m)
    tools = dict(PUBLIC_PERMUTATION)
    tools["hash"] = Method(lambda a: h(read_bytes(a, "oracle.hash(X)", **BLOCKS)), counted=False)
    return collision(tools, h, BLOCKS)


def h11(variant="weak"):
    def h(m):
        return md_hash(planted_compress, m) if variant == "weak" else sha256(m)
    tools = {
        "hash": Method(lambda a: h(read_bytes(a, "oracle.hash(X)", **BLOCKS)), counted=False),
        "compress": Method(lambda a: planted_compress(*_pair(a, "compress")), counted=False),
    }
    return collision(tools, h, BLOCKS)


def h12(variant="weak"):
    def h(xv):
        return aes_encrypt(xv[:N], xv[N:]) if variant == "weak" else sha256(xv)
    tools = {
        "encrypt": Method(lambda a: aes_encrypt(*_pair(a, "encrypt")), counted=False),
        "decrypt": Method(lambda a: aes_decrypt(*_pair(a, "decrypt")), counted=False),
    }
    return collision(tools, h, dict(exact=2 * N))


def h13(variant="weak"):
    def h(xv):
        return xor_bytes(des_encrypt(xv[:8], xv[8:]), xv[8:]) if variant == "weak" else sha256(xv)
    tools = {
        "des": Method(lambda a: des_encrypt(*_pair(a, "des", 8)), counted=False),
        "hash": Method(lambda a: h(read_bytes(a, "oracle.hash(xv)", exact=N)), counted=False),
    }
    return collision(tools, h, dict(exact=N))


def h14(variant="weak"):
    key, origin_key, x0 = random_bytes(N), random_bytes(N), random_bytes(N)

    def encrypt(m):
        return dcm_v1_encrypt(key, x0, m) if variant == "weak" else dcm_fresh_encrypt(key, origin_key, m)

    return distinguishing(2, "encrypt", lambda a: read_bytes(a, "oracle.encrypt(M)", **DCM_BLOCKS), encrypt, lambda _m, n: random_bytes(n))


def h15(variant="weak"):
    key, origin_key, x0, used = random_bytes(N), random_bytes(N), random_bytes(N), set()

    def parse(argument):
        if not isinstance(argument, list) or len(argument) != 2:
            raise GameError("oracle.encrypt needs a sequence number and a message: call oracle.encrypt(seq, M).")
        seq = argument[0]
        if not isinstance(seq, int) or isinstance(seq, bool) or not 0 <= seq <= 0xFFFFFFFF:
            raise GameError("seq must be a whole number from 0 to 4294967295.")
        if seq in used:
            raise GameError(f"Rejected: sequence number {seq} was already used.")
        used.add(seq)
        return seq, read_bytes(argument[1], "M", **DCM_BLOCKS)

    def encrypt(packet):
        seq, m = packet
        return dcm_v2_encrypt(key, x0, DCM_SPI, seq, m) if variant == "weak" else dcm_fresh_encrypt(key, origin_key, m)

    return distinguishing(2, "encrypt", parse, encrypt, lambda _p, n: random_bytes(n), GF_TOOLS)


# ref -> (id, kind, factory). kind is "distinguishing" or "collision".
EXERCISES = {
    "H1": ("prf-xor-key", "distinguishing", h1),
    "H2": ("prf-public-perm", "distinguishing", h2),
    "H3": ("prf-complement-pair", "distinguishing", h3),
    "H4": ("prf-feistel-2", "distinguishing", h4),
    "H5": ("prf-mac-not-prf", "distinguishing", h5),
    "H6": ("prf-ff1-small-domain", "distinguishing", h6),
    "H7": ("lr-ecb", "distinguishing", h7),
    "H8": ("ror-xor-chain", "distinguishing", h8),
    "H9": ("ror-cbc-chained-iv", "distinguishing", h9),
    "H10": ("cr-md-public-perm", "collision", h10),
    "H11": ("cr-md-fixed-point", "collision", h11),
    "H12": ("cr-cipher-as-hash", "collision", h12),
    "H13": ("cr-dm-des", "collision", h13),
    "H14": ("ror-dcm-v1", "distinguishing", h14),
    "H15": ("ror-dcm-v2", "distinguishing", h15),
}

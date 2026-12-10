"""Block-cipher primitives for the take-home games.

AES and DES come from the `cryptography` package (pip install cryptography),
never from hand-rolled code. FF1, the GF(2^128) arithmetic and Dual Counter
Mode are short and written out here from their specifications; the tests in
python/tests check each against published vectors and against the browser
lab's own outputs (python/fixtures/vectors.json).
"""

import hashlib
import hmac
import secrets

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

try:  # cryptography >= 43 keeps DES under "decrepit"
    from cryptography.hazmat.decrepit.ciphers.algorithms import TripleDES
except ImportError:  # pragma: no cover - older cryptography
    TripleDES = algorithms.TripleDES

N = 16


def random_bytes(n):
    return secrets.token_bytes(n)


_ECB = {}


def _ecb(key, direction):
    """A cached ECB context per key: ECB has no state between blocks, so it can be reused."""
    entry = _ECB.get((bytes(key), direction))
    if entry is None:
        if len(_ECB) > 4096:
            _ECB.clear()
        cipher = Cipher(algorithms.AES(bytes(key)), modes.ECB())
        entry = _ECB[(bytes(key), direction)] = cipher.encryptor() if direction == "e" else cipher.decryptor()
    return entry


def aes_encrypt(key, block):
    """One AES call E_K(block): 16-byte key (AES-128), 16-byte block."""
    if len(key) != 16 or len(block) != 16:
        raise ValueError("AES-128 needs a 16-byte key and a 16-byte block.")
    return _ecb(key, "e").update(bytes(block))


def aes_decrypt(key, block):
    if len(key) != 16 or len(block) != 16:
        raise ValueError("AES-128 needs a 16-byte key and a 16-byte block.")
    return _ecb(key, "d").update(bytes(block))


def des_encrypt(key, block):
    """Single DES: TripleDES with K1 = K2 = K3 is exactly DES."""
    if len(key) != 8 or len(block) != 8:
        raise ValueError("DES needs an 8-byte key and an 8-byte block.")
    enc = Cipher(TripleDES(bytes(key) * 3), modes.ECB()).encryptor()
    return enc.update(bytes(block)) + enc.finalize()


def sha256(data):
    return hashlib.sha256(bytes(data)).digest()


def hmac_sha256(key, data):
    return hmac.new(bytes(key), bytes(data), hashlib.sha256).digest()


def xor_bytes(*parts):
    out = bytearray(len(parts[0]))
    for part in parts:
        for i, byte in enumerate(part):
            out[i] ^= byte
    return bytes(out)


def split_blocks(data, size=N):
    return [bytes(data[i:i + size]) for i in range(0, len(data), size)]


def complement(data):
    return bytes(b ^ 0xFF for b in data)


# --- FF1 (NIST SP 800-38G, Algorithm 7) with AES -------------------------------

def _num(digits, radix):
    value = 0
    for d in digits:
        value = value * radix + d
    return value


def _str(value, radix, length):
    out = [0] * length
    for i in range(length - 1, -1, -1):
        value, out[i] = divmod(value, radix)
    return out


def ff1_encrypt(key, radix, digits, tweak=b""):
    """FF1 encryption of a list of digits (each 0..radix-1)."""
    n = len(digits)
    u, v = n // 2, n - n // 2
    a, b_digits = list(digits[:u]), list(digits[u:])
    t = len(tweak)
    b = ((radix ** v - 1).bit_length() + 7) // 8  # ceil(ceil(v*log2(radix))/8)
    d = 4 * ((b + 3) // 4) + 4
    p = bytes([1, 2, 1]) + radix.to_bytes(3, "big") + bytes([10, u % 256]) + n.to_bytes(4, "big") + t.to_bytes(4, "big")
    for i in range(10):
        q = bytes(tweak) + bytes((-t - b - 1) % 16) + bytes([i]) + _num(b_digits, radix).to_bytes(b, "big")
        r = bytes(16)
        for block in split_blocks(p + q):  # PRF = CBC-MAC with a zero IV
            r = aes_encrypt(key, xor_bytes(r, block))
        s = r
        j = 1
        while len(s) < d:
            s += aes_encrypt(key, xor_bytes(r, j.to_bytes(16, "big")))
            j += 1
        y = int.from_bytes(s[:d], "big")
        m = u if i % 2 == 0 else v
        c = (_num(a, radix) + y) % (radix ** m)
        a, b_digits = b_digits, _str(c, radix, m)
    return a + b_digits


# --- GF(2^128), p(t) = t^128 + t^7 + t^2 + t + 1, big-endian blocks ----------

_MASK = (1 << 128) - 1


def to_int(block):
    return int.from_bytes(bytes(block), "big")


def to_block(value):
    return (value & _MASK).to_bytes(16, "big")


def mul_t(block):
    """f(x) = t*x: shift left one bit; if a bit falls off the top, XOR in 0x87."""
    x = to_int(block)
    y = (x << 1) & _MASK
    return to_block(y ^ 0x87 if x >> 127 else y)


def gf_mul(a, b):
    x, y, product = to_int(a), to_int(b), 0
    while y:
        if y & 1:
            product ^= x
        y >>= 1
        x = ((x << 1) & _MASK) ^ 0x87 if x >> 127 else (x << 1) & _MASK
    return to_block(product)


def gf_inv(a):
    if to_int(a) == 0:
        raise ValueError("Zero has no inverse in GF(2^128).")
    result, base, exponent = to_block(1), bytes(a), (1 << 128) - 2
    while exponent:
        if exponent & 1:
            result = gf_mul(result, base)
        base = gf_mul(base, base)
        exponent >>= 1
    return result


# --- Dual Counter Mode (Donescu, Gligor and Wagner, 2001) ---------------------

def dcm_header(seq, spi):
    """H = <SEQ, SPI, padding>, padding = complement of the 64-bit <SEQ, SPI>."""
    return (seq.to_bytes(4, "big") + spi.to_bytes(4, "big")
            + ((~seq) & 0xFFFFFFFF).to_bytes(4, "big") + ((~spi) & 0xFFFFFFFF).to_bytes(4, "big"))


def add_words(a, b):
    """Four independent 32-bit big-endian additions; carries do not cross words."""
    return b"".join(((int.from_bytes(a[i:i + 4], "big") + int.from_bytes(b[i:i + 4], "big")) & 0xFFFFFFFF).to_bytes(4, "big")
                    for i in range(0, 16, 4))


def _seal(encrypt_block, plain, origin, final, start):
    out, checksum, offset = [], start, origin
    for block in plain:
        offset = mul_t(offset)
        out.append(xor_bytes(encrypt_block(xor_bytes(block, offset)), offset))
        checksum = xor_bytes(checksum, block)
    offset = mul_t(offset)
    out.append(xor_bytes(encrypt_block(xor_bytes(checksum, offset)), final))
    return b"".join(out)


def _open(decrypt_block, blocks, origin, final, start):
    plain, checksum, offset = [], start, origin
    for block in blocks[:-1]:
        offset = mul_t(offset)
        value = xor_bytes(decrypt_block(xor_bytes(block, offset)), offset)
        plain.append(value)
        checksum = xor_bytes(checksum, value)
    offset = mul_t(offset)
    if xor_bytes(decrypt_block(xor_bytes(blocks[-1], final)), offset) != checksum:
        return None
    return b"".join(plain)


def dcm_v1_encrypt(key, x0, message):
    return _seal(lambda b: aes_encrypt(key, b), split_blocks(message), x0, x0, bytes(16))


def dcm_v1_decrypt(key, x0, ciphertext):
    return _open(lambda b: aes_decrypt(key, b), split_blocks(ciphertext), x0, x0, bytes(16))


def dcm_v2_encrypt(key, x0, spi, seq, message):
    header = dcm_header(seq, spi)
    y0 = add_words(x0, header)
    return _seal(lambda b: aes_encrypt(key, b), split_blocks(message), y0, y0, header)


def dcm_v2_decrypt(key, x0, spi, seq, ciphertext):
    header = dcm_header(seq, spi)
    y0 = add_words(x0, header)
    return _open(lambda b: aes_decrypt(key, b), split_blocks(ciphertext), y0, y0, header)


def dcm_fresh_encrypt(key, origin_key, message, header=bytes(16)):
    """The note's repair: a fresh secret x0 = E_K'(N) per message, N sent first."""
    nonce = random_bytes(16)
    x0 = aes_encrypt(origin_key, nonce)
    return nonce + _seal(lambda b: aes_encrypt(key, b), split_blocks(message), x0, x0, header)


def dcm_fresh_decrypt(key, origin_key, ciphertext, header=bytes(16)):
    blocks = split_blocks(ciphertext)
    if len(blocks) < 2:
        return None
    x0 = aes_encrypt(origin_key, blocks[0])
    return _open(lambda b: aes_decrypt(key, b), blocks[1:], x0, x0, header)

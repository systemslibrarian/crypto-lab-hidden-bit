#!/usr/bin/env python3
"""Independent derivation of the Blum-Micali fixed vectors used by Exhibit 10.

Blum and Micali (SIAM J. Comput. 13(4), 1984) publish no numeric test vectors, and
no textbook worked example with numbers was found for this construction. The
values pinned in src/proofs/blumMicaliVectors.ts are therefore derived HERE, by a
separate program in a separate language that shares no code with the TypeScript
implementation. Run it with `python3 -I tools/derive-blum-micali-vectors.py`; the
output is JSON, and src/proofs/blumMicali.test.ts compares the TypeScript results
with the values copied from it.

Definitions follow the paper:
  * B_{p,g}(x) = 1 iff x is the g-principal square root of x^2, i.e. iff the index
    s of x (x = g^s, s in [1, p-1]) satisfies s <= (p-1)/2 (Section 3.3, Remark 1).
  * f(x) = g^x mod p, and B(f(x)) = [x <= (p-1)/2] (proof of Theorem 4).
  * The generator computes x, f(x), ..., and emits the bits last-first (Theorem 2).
"""
import hashlib
import json

# RFC 3526, section 3: the 2048-bit MODP group (group 14) prime.
RFC3526_2048 = int(
    "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD1"
    "29024E088A67CC74020BBEA63B139B22514A08798E3404DD"
    "EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245"
    "E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED"
    "EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3D"
    "C2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F"
    "83655D23DCA3AD961C62F356208552BB9ED529077096966D"
    "670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B"
    "E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9"
    "DE2BCBF6955817183995497CEA956AE515D2261898FA0510"
    "15728E5A8AACAA68FFFFFFFFFFFFFFFF",
    16,
)

SMALL_PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71]


def miller_rabin(n: int) -> bool:
    if n < 2:
        return False
    for prime in SMALL_PRIMES:
        if n % prime == 0:
            return n == prime
    d, r = n - 1, 0
    while d % 2 == 0:
        d //= 2
        r += 1
    for a in SMALL_PRIMES:  # 20 fixed bases; enough for a published, well-studied prime
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(r - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


def trial_division_prime(n: int) -> bool:
    if n < 2:
        return False
    i = 2
    while i * i <= n:
        if n % i == 0:
            return False
        i += 1
    return True


def smallest_primitive_root_safe_prime(p: int) -> int:
    q = (p - 1) // 2
    g = 2
    while pow(g, 2, p) == 1 or pow(g, q, p) == 1:
        g += 1
    return g


def half(x: int, p: int) -> int:
    assert 1 <= x <= p - 1
    return 1 if x <= (p - 1) // 2 else 0


def main() -> None:
    p = RFC3526_2048
    q = (p - 1) // 2
    g = smallest_primitive_root_safe_prime(p)
    label = b"crypto-lab-hidden-bit:blum-micali:fixed-seed:v1"
    seed = int(hashlib.sha256(label).hexdigest(), 16) % (p - 1) + 1
    states = [seed]
    for _ in range(31):
        states.append(pow(g, states[-1], p))
    chain_bits = "".join(str(half(x, p)) for x in states)
    lsb_bits = "".join(str(x & 1) for x in states)

    # The BM section 2.1 counter example: f(x) = x + 1 on [1, p-1] (wrapping), same predicate.
    counter = [seed]
    for _ in range(31):
        counter.append(counter[-1] % (p - 1) + 1)
    counter_bits = "".join(str(half(x, p)) for x in counter)

    # Toy group for the reduction: the largest safe prime below 2^20.
    toy = 2**20 - 1
    while not (trial_division_prime(toy) and trial_division_prime((toy - 1) // 2)):
        toy -= 1
    toy_g = smallest_primitive_root_safe_prime(toy)
    toy_index = 777777
    toy_y = pow(toy_g, toy_index, toy)
    # Lemma 1 with a perfect principal-square-root oracle, written from the paper's steps.
    index_of = {}
    value = 1
    for s in range(1, toy):
        value = value * toy_g % toy
        index_of[value] = s
    # Exponents are read in [0, p-2]; the element 1 = g^0 ends the loop. Its check also
    # runs after Step 3, because the principal root of 1 is -1 = g^((p-1)/2), not 1.
    element, recovered_bits = toy_y, ""
    steps = 0
    while element != 1:
        steps += 1
        if pow(element, (toy - 1) // 2, toy) == 1:
            recovered_bits = "0" + recovered_bits
        else:
            recovered_bits = "1" + recovered_bits
            element = element * pow(toy_g, toy - 2, toy) % toy
            if element == 1:
                break
        root = pow(element, (toy + 1) // 4, toy)
        other = toy - root
        element = root if index_of[root] <= (toy - 1) // 2 else other
    print(json.dumps({
        "rfc3526_2048": {
            "pBits": p.bit_length(),
            "pPrime": miller_rabin(p),
            "qPrime": miller_rabin(q),
            "twoIsSquare": pow(2, q, p) == 1,
            "smallestPrimitiveRoot": g,
        },
        "fixedSeed": {
            "label": label.decode(),
            "seedHex": format(seed, "x"),
            "x1Hex": format(states[1], "x"),
            "chainBits": chain_bits,
            "emitted8": chain_bits[:8][::-1],
            "emitted32": chain_bits[::-1],
            "lsbChainBits": lsb_bits,
            "counterChainBits": counter_bits,
        },
        "toy": {
            "p": toy,
            "q": (toy - 1) // 2,
            "g": toy_g,
            "index": toy_index,
            "y": toy_y,
            "lemma1Bits": recovered_bits,
            "lemma1Value": int(recovered_bits, 2),
            "lemma1Steps": steps,
        },
    }, indent=2))


if __name__ == "__main__":
    main()

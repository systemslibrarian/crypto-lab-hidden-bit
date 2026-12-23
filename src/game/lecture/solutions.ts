/**
 * Worked solutions for the lecture-note exercises (H1–H15), in JavaScript and
 * Python, with the reasoning a student is expected to write down.
 *
 * These ship in the page on purpose. Until December 2026 they lived only in
 * the tests, while the question was open; Prof. Hoang's answer (10 Dec 2026)
 * was that the exercises are done in class for no credit and "revealing
 * solutions is fine". The page shows them behind a "Show solution" disclosure,
 * and the printable instructor worksheet prints them.
 *
 * The tests run these exact programs through the page (e2e/lecture/) and in
 * Python (python/tests/), and compare them with each card's stated value.
 */
export interface LectureSolution {
  readonly title: string;
  /** The stated value, as the card gives it. */
  readonly prediction: string;
  readonly explanation: string;
  readonly js: string;
  readonly python: string;
}

const real = (adv: string, success: string): string => `Advantage ${adv} (success probability ${success}).`;

export const LECTURE_SOLUTIONS: Readonly<Record<string, LectureSolution>> = {
  'prf-xor-key': {
    title: 'H1 · TWO QUERIES, ONE XOR',
    prediction: real('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹'),
    explanation: 'F(M) = M ⊕ K, so F(0ⁿ) ⊕ F(1ⁿ) = 0ⁿ ⊕ K ⊕ 1ⁿ ⊕ K = 1ⁿ for every key. A random function gives two independent uniform outputs, whose XOR is 1ⁿ with probability 2⁻¹²⁸. Answer "real" exactly when the XOR is 1ⁿ.',
    js: `async function attack(oracle) {
  // F(0) xor F(1^n) = 1^n for M xor K, whatever K is
  const y0 = await oracle.f(bytes(16));
  const y1 = await oracle.f(bytes(16, 255));
  return equal(xor(y0, y1), bytes(16, 255)) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # F(0) xor F(1^n) = 1^n for M xor K, whatever K is
    y0 = oracle.f(bytes(16))
    y1 = oracle.f(fill(16, 0xFF))
    return 1 if xor(y0, y1) == fill(16, 0xFF) else 0
`,
  },
  'prf-public-perm': {
    title: 'H2 · RECOVER THE KEY THROUGH THE PUBLIC π',
    prediction: real('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹'),
    explanation: 'Because π is public and invertible, one query gives K = π⁻¹(F(M)) ⊕ M. A second query checks that key on a fresh input: F(M′) = π(M′ ⊕ K) always holds for the real construction, and holds for a random function with probability 2⁻¹²⁸.',
    js: `async function attack(oracle) {
  // recover K' = piInverse(F(M)) xor M, then check a fresh M'
  const m = bytes(16);
  const k = xor(await oracle.piInverse(await oracle.f(m)), m);
  const m2 = bytes(16, 7);
  return equal(await oracle.f(m2), await oracle.pi(xor(m2, k))) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # recover K = piInverse(F(M)) xor M, then check a fresh M'
    m = bytes(16)
    k = xor(oracle.piInverse(oracle.f(m)), m)
    m2 = fill(16, 7)
    return 1 if oracle.f(m2) == oracle.pi(xor(m2, k)) else 0
`,
  },
  'prf-complement-pair': {
    title: 'H3 · THE HALVES SWAP',
    prediction: real('1 − 2⁻²⁵⁶', '1 − 2⁻²⁵⁷'),
    explanation: 'F(M) = E(M) ‖ E(M̄) and F(M̄) = E(M̄) ‖ E(M): the two halves trade places. For a random function the second 32-byte output would have to equal the first with its halves swapped, probability 2⁻²⁵⁶.',
    js: `async function attack(oracle) {
  // the halves of F(M) and F(complement M) swap
  const m = bytes(16);
  const [a0, a1] = blocks(await oracle.f(m));
  const [b0, b1] = blocks(await oracle.f(complement(m)));
  return equal(a0, b1) && equal(a1, b0) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # the halves of F(M) and F(complement M) swap
    m = bytes(16)
    a0, a1 = blocks(oracle.f(m))
    b0, b1 = blocks(oracle.f(complement(m)))
    return 1 if a0 == b1 and a1 == b0 else 0
`,
  },
  'prf-feistel-2': {
    title: 'H4 · SAME RIGHT HALF, DIFFERENT LEFT HALVES',
    prediction: real('1 − 2⁻⁶⁴', '1 − 2⁻⁶⁵'),
    explanation: 'After two Feistel rounds the left output half is L ⊕ F₁(R). Keep R fixed and change L: the left halves of the two outputs XOR to L ⊕ L′, because F₁(R) cancels. A random function matches that 64-bit relation with probability 2⁻⁶⁴.',
    js: `async function attack(oracle) {
  // same R, different L; left output halves xor to L xor L'
  const r = bytes(8), l1 = bytes(8), l2 = bytes(8, 1);
  const y1 = await oracle.f(concat(l1, r));
  const y2 = await oracle.f(concat(l2, r));
  return equal(xor(y1.slice(0, 8), y2.slice(0, 8)), xor(l1, l2)) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # same R, different L; left output halves xor to L xor L'
    r, l1, l2 = bytes(8), bytes(8), fill(8, 1)
    y1 = oracle.f(l1 + r)
    y2 = oracle.f(l2 + r)
    return 1 if xor(y1[:8], y2[:8]) == xor(l1, l2) else 0
`,
  },
  'prf-mac-not-prf': {
    title: 'H5 · A GOOD MAC NEED NOT BE A PRF',
    prediction: real('1 − 2⁻⁸', '1 − 2⁻⁹'),
    explanation: 'The construction always ends in the byte 0x00. A random function’s last byte is 0x00 with probability 1/256. The tag is still unforgeable — the zero byte gives no forgery — so this separates the two notions.',
    js: `async function attack(oracle) {
  // the last byte is always zero
  const y = await oracle.f(bytes(0));
  return y[y.length - 1] === 0 ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # the last byte is always zero
    y = oracle.f(b"")
    return 1 if y[-1] == 0 else 0
`,
  },
  'prf-ff1-small-domain': {
    title: 'H6 · A PERMUTATION NEVER COLLIDES',
    prediction: 'Advantage ≈ 0.865 (exactly 1 − ∏_{i<2000}(1 − i/10⁶)).',
    explanation: 'FF1 is a permutation of the 10⁶ six-digit numbers, so 2,000 distinct inputs give 2,000 distinct outputs. A random function on 10⁶ points repeats an output among 2,000 inputs with the birthday probability 1 − ∏(1 − i/10⁶) ≈ 0.865. Answer "real" when there is no repeat. The attack is generic: it works against any permutation on so small a domain.',
    js: `async function attack(oracle) {
  // a permutation never maps two distinct inputs to one output
  const xs = [];
  for (let i = 0; i < 2000; i++) xs.push(i);
  const ys = await oracle.f(xs);
  return new Set(ys).size === ys.length ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # a permutation never maps two distinct inputs to one output
    ys = oracle.f(list(range(2000)))
    return 1 if len(set(ys)) == len(ys) else 0
`,
  },
  'lr-ecb': {
    title: 'H7 · EQUAL BLOCKS GIVE AWAY ECB',
    prediction: real('1', '1'),
    explanation: 'Submit M0 = A ‖ A and M1 = A ‖ B with A ≠ B. ECB encrypts equal blocks to equal blocks, so the two ciphertext blocks are equal exactly when M0 was encrypted. AES is a permutation, so A ‖ B can never give equal blocks.',
    js: `async function attack(oracle) {
  // (A||A, A||B); equal ciphertext blocks mean M0
  const a = bytes(16), b = bytes(16, 1);
  const [c1, c2] = blocks(await oracle.lr(concat(a, a), concat(a, b)));
  return equal(c1, c2) ? 0 : 1;
}`,
    python: `def adversary(oracle) -> int:
    # (A||A, A||B); equal ciphertext blocks mean M0
    a, b = bytes(16), fill(16, 1)
    c = blocks(oracle.lr(a + a, a + b))
    return 0 if c[0] == c[1] else 1
`,
  },
  'ror-xor-chain': {
    title: 'H8 · REPEAT A BLOCK',
    prediction: real('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹'),
    explanation: 'C_i ⊕ C_{i−1} = E_K(M_i). Encrypt two equal blocks and C1 ⊕ C0 = C2 ⊕ C1 = E_K(M). A random 48-byte string satisfies that 128-bit relation with probability 2⁻¹²⁸.',
    js: `async function attack(oracle) {
  // M1 = M2, so C1 xor C0 = C2 xor C1
  const m = bytes(32);
  const [c0, c1, c2] = blocks(await oracle.encrypt(m));
  return equal(xor(c1, c0), xor(c2, c1)) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # M1 = M2, so C1 xor C0 = C2 xor C1
    c0, c1, c2 = blocks(oracle.encrypt(bytes(32)))
    return 1 if xor(c1, c0) == xor(c2, c1) else 0
`,
  },
  'ror-cbc-chained-iv': {
    title: 'H9 · PREDICT THE NEXT IV',
    prediction: real('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹'),
    explanation: 'The next IV is the last ciphertext block C1, which you already know. Choose M2 = M1 ⊕ C0 ⊕ C1: then the first block of the second encryption is E_K(M2 ⊕ C1) = E_K(M1 ⊕ C0) = C1 again. A random answer repeats C1 with probability 2⁻¹²⁸. This is the BEAST-style flaw of SSL 3.0 and TLS 1.0.',
    js: `async function attack(oracle) {
  // next IV is C1, so M2 = M1 xor C0 xor C1 repeats C1
  const m1 = bytes(16);
  const [c0, c1] = blocks(await oracle.encrypt(m1));
  const second = blocks(await oracle.encrypt(xor(m1, c0, c1)));
  return equal(second[0], c1) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # next IV is C1, so M2 = M1 xor C0 xor C1 repeats C1
    m1 = bytes(16)
    c0, c1 = blocks(oracle.encrypt(m1))
    second = blocks(oracle.encrypt(xor(m1, c0, c1)))
    return 1 if second[0] == c1 else 0
`,
  },
  'cr-md-public-perm': {
    title: 'H10 · CANCEL THE CHAIN WITH THE PUBLIC π',
    prediction: 'Success probability 1.',
    explanation: 'Two blocks: H(A ‖ B) = π(π(A) ⊕ B). Pick any A′ ≠ A and set B′ = B ⊕ π(A) ⊕ π(A′). Then π(A′) ⊕ B′ = π(A) ⊕ B, so both inputs reach the same final π call. Anyone can compute π, so no secret is involved.',
    js: `async function attack(oracle) {
  // (A, B) vs (A', B xor pi(A) xor pi(A'))
  const a = bytes(16), b = bytes(16, 1), a2 = bytes(16, 2);
  const b2 = xor(b, await oracle.pi(a), await oracle.pi(a2));
  return { x1: concat(a, b), x2: concat(a2, b2) };
}`,
    python: `def attack(oracle) -> dict[str, bytes]:
    # (A, B) vs (A', B xor pi(A) xor pi(A'))
    a, b, a2 = bytes(16), fill(16, 1), fill(16, 2)
    b2 = xor(b, oracle.pi(a), oracle.pi(a2))
    return {"x1": a + b, "x2": a2 + b2}
`,
  },
  'cr-md-fixed-point': {
    title: 'H11 · RIDE THE FIXED POINT',
    prediction: 'Success probability 1.',
    explanation: 'v0 = 0ⁿ and h(0ᵇ ‖ 0ⁿ) = 0ⁿ, so every all-zero block leaves the chain at 0ⁿ. H(0ᵇ) = H(0ᵇ ‖ 0ᵇ) = 0ⁿ. A length block (MD strengthening) would separate the two inputs; this construction has none.',
    js: `async function attack(oracle) {
  // 0^b vs 0^b || 0^b through the fixed point
  return { x1: bytes(16), x2: bytes(32) };
}`,
    python: `def attack(oracle) -> dict[str, bytes]:
    # 0^b vs 0^b || 0^b through the fixed point
    return {"x1": bytes(16), "x2": bytes(32)}
`,
  },
  'cr-cipher-as-hash': {
    title: 'H12 · DECRYPT UNDER A SECOND KEY',
    prediction: 'Success probability 1.',
    explanation: 'h(x ‖ v) = E_x(v), and the key x is the attacker’s to choose. Compute y = E_x(v), pick any other key x′ and set v′ = D_{x′}(y). Then E_{x′}(v′) = y: a collision for every choice.',
    js: `async function attack(oracle) {
  // v' = D_x'(E_x(v))
  const x = bytes(16), v = bytes(16, 1), x2 = bytes(16, 2);
  const v2 = await oracle.decrypt(x2, await oracle.encrypt(x, v));
  return { x1: concat(x, v), x2: concat(x2, v2) };
}`,
    python: `def attack(oracle) -> dict[str, bytes]:
    # v' = D_x'(E_x(v))
    x, v, x2 = bytes(16), fill(16, 1), fill(16, 2)
    v2 = oracle.decrypt(x2, oracle.encrypt(x, v))
    return {"x1": x + v, "x2": x2 + v2}
`,
  },
  'cr-dm-des': {
    title: 'H13 · DES COMPLEMENTATION',
    prediction: 'Success probability 1.',
    explanation: 'DES has the complementation property DES_{x̄}(v̄) = complement(DES_x(v)). In Davies–Meyer, h(x̄ ‖ v̄) = DES_{x̄}(v̄) ⊕ v̄ = complement(DES_x(v)) ⊕ complement(v) = DES_x(v) ⊕ v = h(x ‖ v). Any input and its bitwise complement collide. A second, simpler collision also exists: DES ignores the lowest bit of each key byte (the parity bits), so changing only those bits of x gives the same h. The game counts both, because both are collisions.',
    js: `async function attack(oracle) {
  // complementation, (x, v) vs (complement x, complement v)
  const xv = hex('0123456789abcdeffedcba9876543210');
  return { x1: xv, x2: complement(xv) };
}`,
    python: `def attack(oracle) -> dict[str, bytes]:
    # complementation, (x, v) vs (complement x, complement v)
    xv = bytes.fromhex("0123456789abcdeffedcba9876543210")
    return {"x1": xv, "x2": complement(xv)}
`,
  },
  'ror-dcm-v1': {
    title: 'H14 · DCM VARIANT 1: THE SAME FIRST BLOCK',
    prediction: real('1 − 2⁻¹²⁸', '1 − 2⁻¹²⁹'),
    explanation: 'Variant 1 reuses the secret x0 for every message under the key, so x1 = f(x0) is the same every time and C1 = E(P1 ⊕ x1) ⊕ x1 depends only on P1. Encrypt ⟨0⟩ and ⟨0, 0⟩ (the note’s pair): the first blocks are equal in the real world, and equal with probability 2⁻¹²⁸ for random strings. Encryption is deterministic, which real-or-random security forbids. The attack never uses how x1 is computed.',
    js: `async function attack(oracle) {
  // x0 is reused: C1 = E(x1) xor x1 for both <0> and <0,0>
  const c = blocks(await oracle.encrypt(bytes(16)));
  const d = blocks(await oracle.encrypt(bytes(32)));
  return equal(c[0], d[0]) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # x0 is reused: C1 = E(x1) xor x1 for both <0> and <0,0>
    c = blocks(oracle.encrypt(bytes(16)))
    d = blocks(oracle.encrypt(bytes(32)))
    return 1 if c[0] == d[0] else 0
`,
  },
  'ror-dcm-v2': {
    title: 'H15 · DCM VARIANT 2: A CONTROLLED DIFFERENCE IN y0',
    prediction: real('at least 1/4 − 2⁻¹²⁸', 'at least 5/8 − 2⁻¹²⁹'),
    explanation: 'Variant 2 only adds the packet header to x0. With the note’s SEQ_P = 100…0 and SEQ_Q = 110…0, the headers differ (word by word) by c = ⟨010…0, 0, 110…0, 0⟩. When that addition happens to act like XOR, y0_Q = y0_P ⊕ c, and because f is linear y1_Q = y1_P ⊕ f(c). Then encrypting P1 under SEQ_P and P1 ⊕ f(c) under SEQ_Q gives D1 = C1 ⊕ f(c). The note says the relation holds when three bits of y0_P are zero (probability 1/8). That condition is sufficient but not necessary: a carry out of bit 31 is discarded modulo 2³², so only two bits matter and the header alignment occurs with probability exactly 1/4. This alignment guarantees the test passes, but off-alignment coincidences are possible. Real-world acceptance is at least one quarter; uniform random strings pass with probability 2⁻¹²⁸. These give lower bounds for success and advantage, not exact AES attack probabilities.',
    js: `async function attack(oracle) {
  // The note's pair: SEQ_P = 0x80000000, SEQ_Q = 0xC0000000, c = H_Q - H_P word by word
  const c = hex('40000000' + '00000000' + 'c0000000' + '00000000');
  const fc = await oracle.mulT(c);
  const p1 = bytes(16);
  const [c1] = blocks(await oracle.encrypt(0x80000000, p1));
  const [d1] = blocks(await oracle.encrypt(0xc0000000, xor(p1, fc)));
  return equal(d1, xor(c1, fc)) ? 1 : 0;
}`,
    python: `def adversary(oracle) -> int:
    # The note's pair: SEQ_P = 0x80000000, SEQ_Q = 0xC0000000, c = H_Q - H_P word by word
    c = bytes.fromhex("40000000" "00000000" "c0000000" "00000000")
    fc = oracle.mulT(c)
    p1 = bytes(16)
    c1 = blocks(oracle.encrypt(0x80000000, p1))[0]
    d1 = blocks(oracle.encrypt(0xC0000000, xor(p1, fc)))[0]
    return 1 if d1 == xor(c1, fc) else 0
`,
  },
};

/** Python versions of the three original exercises' worked attacks. */
export const ORIGINAL_PYTHON_WORKED: Readonly<Record<string, string>> = {
  'aes-ecb': `def adversary(oracle) -> int:
    # One query: two identical 16-byte blocks.
    c = oracle.encrypt(bytes(32))
    return 1 if c[:16] == c[16:32] else 0
`,
  'toy-ecb': `def adversary(oracle) -> int:
    # Each element is one 4-bit block, from 0 to 15.
    c = oracle.encrypt([0, 0])
    return 1 if c[0] == c[1] else 0
`,
  'leaked-bit': `def adversary(oracle) -> int:
    # One-query strategy: test only the exposed low bit.
    c = oracle.encrypt([0])
    return 1 if c[0] & 1 == 0 else 0
`,
};

export const EXPOSED_BIT_EXTENSION_PYTHON = `def adversary(oracle) -> int:
    # Eight queries, within this game's public query limit.
    all_low_bits_zero = True
    for _ in range(8):
        c = oracle.encrypt([0])
        if c[0] & 1:
            all_low_bits_zero = False
    return 1 if all_low_bits_zero else 0
`;

export const ORIGINAL_PYTHON_STARTER = `def adversary(oracle) -> int:
    # Return 1 for real encryption, or 0 for random output.
    # TODO: choose a message and inspect oracle.encrypt(message).
    # This starter guesses without making an oracle query.
    import secrets
    return secrets.randbelow(2)
`;

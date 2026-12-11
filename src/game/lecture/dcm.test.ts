import { describe, expect, it } from 'vitest';
import {
  addWords, bigIntToBlock, blockToBigInt, dcmFreshDecrypt, dcmFreshEncrypt, dcmHeader, dcmV1Decrypt, dcmV1Encrypt,
  dcmV2Decrypt, dcmV2Encrypt, gfInv, gfMul, mulT, mulTPower, splitDcmBlocks, type DcmFreshKey, type DcmV1Key, type DcmV2Key,
} from './dcm';
import { aesDecrypt, aesEncrypt, randomBytes } from './primitives';

const hex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g)!, (pair) => Number.parseInt(pair, 16));
const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const xor = (...parts: Uint8Array[]): Uint8Array => parts.reduce((acc, part) => acc.map((byte, index) => byte ^ part[index]!), new Uint8Array(16));
const concat = (...parts: Uint8Array[]): Uint8Array => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const one = bigIntToBlock(1n);
const t = bigIntToBlock(2n);

const v1Key = (): DcmV1Key => { const k = randomBytes(16); return { x0: randomBytes(16), encryptBlock: (b) => aesEncrypt(k, b), decryptBlock: (b) => aesDecrypt(k, b) }; };
const v2Key = (spi = 0x1001): DcmV2Key => { const k = randomBytes(16); return { x0: randomBytes(16), spi, encryptBlock: (b) => aesEncrypt(k, b), decryptBlock: (b) => aesDecrypt(k, b) }; };
const freshKey = (): DcmFreshKey => { const k = randomBytes(16); const k2 = randomBytes(16); return { encryptBlock: (b) => aesEncrypt(k, b), decryptBlock: (b) => aesDecrypt(k, b), originCipher: (b) => aesEncrypt(k2, b), nonce: () => randomBytes(16) }; };

describe('f = multiplication by t in GF(2^128)', () => {
  it('matches the RFC 4493 §4 CMAC subkeys: K1 = L·t and K2 = K1·t', () => {
    // RFC 4493 §4: K = 2b7e1516…, L = AES-128(K, 0^128).
    const key = hex('2b7e151628aed2a6abf7158809cf4f3c');
    const L = aesEncrypt(key, new Uint8Array(16));
    expect(toHex(L)).toBe('7df76b0c1ab899b33e42f047b91b546f');
    expect(toHex(mulT(L))).toBe('fbeed618357133667c85e08f7236a8de');
    expect(toHex(mulT(mulT(L)))).toBe('f7ddac306ae266ccf90bc11ee46d513b');
  });

  it('is linear: f(a ⊕ b) = f(a) ⊕ f(b)', () => {
    for (let i = 0; i < 200; i += 1) {
      const a = randomBytes(16), b = randomBytes(16);
      expect(mulT(xor(a, b))).toEqual(xor(mulT(a), mulT(b)));
    }
  });

  it('gfMul agrees with repeated doubling and with t·a; gfInv inverts', () => {
    for (let i = 0; i < 50; i += 1) {
      const a = randomBytes(16);
      expect(gfMul(a, t)).toEqual(mulT(a));
      expect(gfMul(a, bigIntToBlock(1n << 5n))).toEqual(mulTPower(a, 5));
      expect(gfMul(a, gfInv(a))).toEqual(one);
    }
  });

  it('1 + t^2 is invertible, so x0 = (x0 ⊕ x2)·(1 + t^2)^(−1) always recovers x0', () => {
    const factor = xor(one, mulTPower(one, 2));
    expect(blockToBigInt(factor)).toBe(5n);
    for (let i = 0; i < 50; i += 1) {
      const x0 = randomBytes(16);
      expect(gfMul(xor(x0, mulTPower(x0, 2)), gfInv(factor))).toEqual(x0);
    }
  });
});

describe('DCM round trips (expected outcomes from the note’s definitions)', () => {
  it('Variant 1: j data blocks give j + 1 ciphertext blocks, and decryption returns the message, for j = 1..4', async () => {
    const key = v1Key();
    for (let j = 1; j <= 4; j += 1) {
      const m = randomBytes(16 * j);
      const c = await dcmV1Encrypt(key, m);
      expect(c.length).toBe(16 * (j + 1));
      expect(await dcmV1Decrypt(key, c)).toEqual(m);
    }
  });

  it('Variant 1 block 1 is E(P1 ⊕ x1) ⊕ x1 and the checksum block is E(Σ ⊕ x_{j+1}) ⊕ x0', async () => {
    const k = randomBytes(16); const x0 = randomBytes(16);
    const key: DcmV1Key = { x0, encryptBlock: (b) => aesEncrypt(k, b), decryptBlock: (b) => aesDecrypt(k, b) };
    const p1 = randomBytes(16), p2 = randomBytes(16);
    const [c1, c2, c3] = splitDcmBlocks(await dcmV1Encrypt(key, concat(p1, p2)));
    const x1 = mulT(x0), x2 = mulT(x1), x3 = mulT(x2);
    expect(c1).toEqual(xor(aesEncrypt(k, xor(p1, x1)), x1));
    expect(c2).toEqual(xor(aesEncrypt(k, xor(p2, x2)), x2));
    expect(c3).toEqual(xor(aesEncrypt(k, xor(p1, p2, x3)), x0));
  });

  it('Variant 2: round trip for j = 1..4 under any SEQ, and the wrong SEQ is rejected', async () => {
    const key = v2Key();
    for (let j = 1; j <= 4; j += 1) {
      const m = randomBytes(16 * j);
      const seq = 1000 + j;
      const c = await dcmV2Encrypt(key, seq, m);
      expect(c.length).toBe(16 * (j + 1));
      expect(await dcmV2Decrypt(key, seq, c)).toEqual(m);
      expect(await dcmV2Decrypt(key, seq + 1, c)).toBeNull();
    }
  });

  it('Variant 2 header: padding is the complement of ⟨SEQ, SPI⟩, and y0 adds word by word', () => {
    expect(toHex(dcmHeader(0x80000000, 0x1001))).toBe('80000000000010017fffffffffffeffe');
    expect(toHex(addWords(hex('ffffffff00000001ffffffff7fffffff'), hex('00000001000000010000000200000001')))).toBe('00000000000000020000000180000000');
  });

  it('the fresh-x0 repair round-trips for j = 1..4', async () => {
    const key = freshKey();
    for (let j = 1; j <= 4; j += 1) {
      const m = randomBytes(16 * j);
      expect(await dcmFreshDecrypt(key, await dcmFreshEncrypt(key, m))).toEqual(m);
    }
  });
});

describe('the designers’ claim: corrupting one ciphertext block fails the integrity check', () => {
  const corruptOne = async (accept: (c: Uint8Array) => Promise<boolean>, encrypt: (m: Uint8Array) => Promise<Uint8Array>): Promise<number> => {
    let accepted = 0;
    for (let i = 0; i < 400; i += 1) {
      const m = randomBytes(16 * (1 + (i % 4)));
      const c = await encrypt(m);
      const index = Math.floor(Math.random() * c.length);
      c[index] = c[index]! ^ (1 + Math.floor(Math.random() * 255));
      if (await accept(c)) accepted += 1;
    }
    return accepted;
  };

  it('Variant 1 and Variant 2 reject every one of 400 random single-byte corruptions', async () => {
    const k1 = v1Key();
    expect(await corruptOne(async (c) => (await dcmV1Decrypt(k1, c)) !== null, (m) => dcmV1Encrypt(k1, m))).toBe(0);
    const k2 = v2Key();
    expect(await corruptOne(async (c) => (await dcmV2Decrypt(k2, 7, c)) !== null, (m) => dcmV2Encrypt(k2, 7, m))).toBe(0);
  });

  it('MUTATION: with the checksum comparison removed, the same corruptions are all accepted', async () => {
    const k1 = v1Key();
    expect(await corruptOne(async (c) => (await dcmV1Decrypt(k1, c, { checkChecksum: false })) !== null, (m) => dcmV1Encrypt(k1, m))).toBe(400);
  });
});

describe('the note’s attacks (expected outcomes derived from its algebra, not from this code)', () => {
  it('Variant 1 secrecy: ⟨0⟩ and ⟨0,0⟩ share their first ciphertext block, always', async () => {
    for (let i = 0; i < 50; i += 1) {
      const key = v1Key();
      const c = splitDcmBlocks(await dcmV1Encrypt(key, new Uint8Array(16)));
      const d = splitDcmBlocks(await dcmV1Encrypt(key, new Uint8Array(32)));
      expect(c[0]).toEqual(d[0]);
    }
  });

  it('Variant 1 splicing: ⟨C1..C_{n−1}, D_n⟩ decrypts to the truncation ⟨P1..P_{n−1}⟩', async () => {
    for (let i = 0; i < 50; i += 1) {
      const key = v1Key();
      const a = randomBytes(16);
      const p = concat(a, a, randomBytes(16)); // P1 ⊕ P2 = 0, n = 3
      const c = splitDcmBlocks(await dcmV1Encrypt(key, p));
      const d = splitDcmBlocks(await dcmV1Encrypt(key, new Uint8Array(32))); // Q = ⟨0, 0⟩
      const forged = concat(c[0]!, c[1]!, d[2]!);
      expect(await dcmV1Decrypt(key, forged)).toEqual(p.slice(0, 32));
    }
  });

  it('Variant 1 x0 recovery from C2 ⊕ C′2 = x0 ⊕ x2, then the note’s forgery ⟨C1, C2 ⊕ x0 ⊕ x2⟩', async () => {
    const factor = gfInv(bigIntToBlock(5n)); // (1 + t^2)^(−1)
    for (let i = 0; i < 50; i += 1) {
      const key = v1Key();
      const c = splitDcmBlocks(await dcmV1Encrypt(key, new Uint8Array(16)));
      const d = splitDcmBlocks(await dcmV1Encrypt(key, new Uint8Array(32)));
      const x0 = gfMul(xor(c[1]!, d[1]!), factor);
      expect(x0).toEqual(key.x0);
      const a = randomBytes(16);
      const e = splitDcmBlocks(await dcmV1Encrypt(key, concat(a, a)));
      const forged = concat(e[0]!, xor(e[1]!, x0, mulTPower(x0, 2)));
      expect(await dcmV1Decrypt(key, forged)).toEqual(a);
    }
  });

  // Variant 2 with the note's SEQ_P = 100…0 and SEQ_Q = 110…0. c is the
  // note's constant ⟨010…0, 0…0, 110…0, 0…0⟩, the word-wise difference of the
  // two headers. The note bounds success below by 1/8 (three bits of y0 zero);
  // the exact alignment probability is 1/4, because a carry out of bit 31 is discarded mod 2^32.
  const SEQ_P = 0x80000000, SEQ_Q = 0xc0000000;
  const c = hex('40000000' + '00000000' + 'c0000000' + '00000000');

  // All 16 assignments of bits 31 and 30 in words 0 and 2 of y0_P.
  // Lower bits and the other words may vary freely: adding c cannot carry out
  // of a lower position because all its lower 30 bits are zero in each word.
  const topBitClasses = Array.from({ length: 16 }, (_, bits) => bits);
  const x0ForTopBitClass = (bits: number, spi = 0x1001): Uint8Array => {
    const yp = randomBytes(16);
    yp[0] = (yp[0]! & 0x3f) | ((bits >>> 2) << 6);
    yp[8] = (yp[8]! & 0x3f) | ((bits & 3) << 6);
    const x0 = new Uint8Array(16);
    const y = new DataView(yp.buffer), h = new DataView(dcmHeader(SEQ_P, spi).buffer), x = new DataView(x0.buffer);
    // Independent word-wise subtraction constructs x0 with the desired y0_P.
    for (let offset = 0; offset < 16; offset += 4) x.setUint32(offset, (y.getUint32(offset) - h.getUint32(offset)) >>> 0);
    return x0;
  };

  it('the note’s c is the word-wise difference H_Q − H_P', () => {
    const diff = new Uint8Array(16);
    const hq = new DataView(dcmHeader(SEQ_Q, 0x1001).buffer), hp = new DataView(dcmHeader(SEQ_P, 0x1001).buffer), out = new DataView(diff.buffer);
    for (let o = 0; o < 16; o += 4) out.setUint32(o, (hq.getUint32(o) - hp.getUint32(o)) >>> 0);
    expect(diff).toEqual(c);
  });

  it('Variant 2: y0_Q = y0_P ⊕ c holds exactly when bit 30 of words 0 and 2 of y0_P are zero (probability 1/4)', () => {
    let hits = 0, predicted = 0;
    for (const bits of topBitClasses) {
      const x0 = x0ForTopBitClass(bits);
      const yp = addWords(x0, dcmHeader(SEQ_P, 0x1001));
      const yq = addWords(x0, dcmHeader(SEQ_Q, 0x1001));
      const holds = toHex(yq) === toHex(xor(yp, c));
      const view = new DataView(yp.buffer);
      expect(((view.getUint32(0) >>> 30) << 2) | (view.getUint32(8) >>> 30)).toBe(bits);
      const condition = (view.getUint32(0) & 0x40000000) === 0 && (view.getUint32(8) & 0x40000000) === 0;
      expect(holds).toBe(condition);
      hits += Number(holds);
      predicted += Number(condition);
    }
    expect(topBitClasses).toHaveLength(16);
    expect(predicted).toBe(4);
    expect(hits).toBe(4);
  });

  it('Variant 2 secrecy and forgery succeed whenever the sufficient alignment relation holds', async () => {
    let aligned = 0, distinguishes = 0, forges = 0;
    for (const bits of topBitClasses) {
      const base = v2Key();
      const key: DcmV2Key = { ...base, x0: x0ForTopBitClass(bits, base.spi) };
      const p1 = randomBytes(16), p2 = randomBytes(16);
      const fc = mulT(c), f2c = mulT(fc);
      const C = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_P, concat(p1, p2)));
      const q1 = randomBytes(16);
      const q2 = xor(p1, p2, fc, f2c, q1);
      const D = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_Q, concat(q1, q2)));
      const holds = toHex(addWords(key.x0, dcmHeader(SEQ_Q, key.spi))) === toHex(xor(addWords(key.x0, dcmHeader(SEQ_P, key.spi)), c));
      aligned += Number(holds);
      // Secrecy test on the one-block pair ⟨P1⟩, ⟨P1 ⊕ f(c)⟩.
      const s = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_P, p1));
      const u = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_Q, xor(p1, fc)));
      const test = toHex(u[0]!) === toHex(xor(s[0]!, fc));
      if (holds) expect(test).toBe(true);
      distinguishes += Number(test);
      const forged = concat(xor(C[0]!, fc), xor(C[1]!, f2c), D[2]!);
      const accepted = (await dcmV2Decrypt(key, SEQ_Q, forged)) !== null;
      if (holds) expect(accepted).toBe(true);
      forges += Number(accepted);
    }
    expect(aligned).toBe(4);
    expect(distinguishes).toBeGreaterThanOrEqual(aligned);
    expect(forges).toBeGreaterThanOrEqual(aligned);
    expect(forges).toBeLessThanOrEqual(topBitClasses.length); // stronger success is compatible with a lower bound
  });

  it('alignment is sufficient, not necessary: an explicit non-AES permutation counterexample', async () => {
    // Independently derived: identity cancels both whitening masks. This
    // disproves a universal converse, not AES security, and never ships.
    const key: DcmV2Key = { x0: new Uint8Array(16), spi: 0x1001, encryptBlock: (b) => b.slice(), decryptBlock: (b) => b.slice() };
    const yp = addWords(key.x0, dcmHeader(SEQ_P, key.spi));
    const yq = addWords(key.x0, dcmHeader(SEQ_Q, key.spi));
    expect(toHex(yp)).toBe('80000000000010017fffffffffffeffe');
    expect(toHex(yq)).toBe('c0000000000010013fffffffffffeffe');
    expect(yq).not.toEqual(xor(yp, c));
    const fc = hex('80000000000000018000000000000000');
    const f2c = hex('00000000000000030000000000000087');
    expect(mulT(c)).toEqual(fc);
    expect(mulT(fc)).toEqual(f2c);
    const S = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_P, new Uint8Array(16)));
    const U = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_Q, fc));
    expect(U[0]).toEqual(xor(S[0]!, fc));
    const p1 = new Uint8Array(16).fill(1), p2 = new Uint8Array(16).fill(2);
    const C = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_P, concat(p1, p2)));
    const q2 = xor(p2, fc, f2c);
    const D = splitDcmBlocks(await dcmV2Encrypt(key, SEQ_Q, concat(p1, q2)));
    const forged = concat(xor(C[0]!, fc), xor(C[1]!, f2c), D[2]!);
    expect(toHex(forged)).toBe('810101010101010081010101010101010202020202020201020202020202028583030303030383087cfcfcfcfcfc7f66');
    expect(forged).not.toEqual(concat(...D));
    expect(await dcmV2Decrypt(key, SEQ_Q, forged)).toEqual(concat(xor(p1, fc), xor(p2, f2c)));
  });

  it('MUTATION: a fresh x0 per message (the note’s repair) defeats the splicing and secrecy attacks', async () => {
    let splices = 0, equalFirst = 0;
    for (let i = 0; i < 200; i += 1) {
      const key = freshKey();
      const a = randomBytes(16);
      const p = concat(a, a, randomBytes(16));
      const cAll = splitDcmBlocks(await dcmFreshEncrypt(key, p));
      const dAll = splitDcmBlocks(await dcmFreshEncrypt(key, new Uint8Array(32)));
      // Same splice, under either nonce.
      for (const nonce of [cAll[0]!, dAll[0]!]) {
        if ((await dcmFreshDecrypt(key, concat(nonce, cAll[1]!, cAll[2]!, dAll[3]!))) !== null) splices += 1;
      }
      const s = splitDcmBlocks(await dcmFreshEncrypt(key, new Uint8Array(16)));
      const u = splitDcmBlocks(await dcmFreshEncrypt(key, new Uint8Array(32)));
      if (toHex(s[1]!) === toHex(u[1]!)) equalFirst += 1;
    }
    expect(splices).toBe(0);
    expect(equalFirst).toBe(0);
  });
});

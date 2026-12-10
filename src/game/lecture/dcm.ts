/**
 * Dual Counter Mode (DCM), as defined in
 *   P. Donescu, V. D. Gligor and D. Wagner, "A Note on NSA's Dual Counter Mode
 *   of Encryption", 28 September 2001,
 *   https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf
 * which analyses the mode M. Boyle and C. Salter (NSA) submitted to NIST in
 * August 2001. Both variants, and both of the note's attack families, are
 * exercises in Hidden Bit (secrecy) and MAC Race (integrity).
 *
 * Variant 1. A key is (K, x0): K for the block cipher E and a secret x0 that
 * stays the same for every message under the key.
 *   x_i = f(x_{i−1}),  C_i = E(P_i ⊕ x_i) ⊕ x_i  (i = 1..j),
 *   C_{j+1} = E(checksum ⊕ x_{j+1}) ⊕ x0,  checksum = P_1 ⊕ … ⊕ P_j.
 * Variant 2 (IPsec-oriented). For a packet with 32-bit SEQ and SPI, let
 * H = ⟨SEQ, SPI, padding⟩ where padding is the complement of the 64-bit
 * ⟨SEQ, SPI⟩. Then y0 = x0 + H as a vector of four 32-bit additions,
 *   y_i = f(y_{i−1}),  C_i = E(P_i ⊕ y_i) ⊕ y_i,
 *   C_{j+1} = E(H ⊕ P_1 ⊕ … ⊕ P_j ⊕ y_{j+1}) ⊕ y0.
 * Decryption inverts each block and accepts only when the last block decrypts
 * to the checksum of the others.
 *
 * THIS LAB'S CHOICES, which the note does not fix:
 *  - f is multiplication by t in GF(2^128) modulo p(t) = t^128 + t^7 + t^2 + t + 1,
 *    the "doubling" of CMAC, XTS and OCB. The note requires a primitive LFSR of
 *    degree W; these exercises need only that f is linear and invertible.
 *  - Blocks are 16 bytes read big-endian: the first bit of byte 0 is the
 *    coefficient of t^127. The 32-bit words of Variant 2 are big-endian too.
 *  - E = AES-128.
 */

export const DCM_BLOCK = 16;

export type BlockFunction = (block: Uint8Array) => Uint8Array | Promise<Uint8Array>;

export interface DcmCipher {
  readonly encryptBlock: BlockFunction;
  readonly decryptBlock: BlockFunction;
}

// ─── GF(2^128) with p(t) = t^128 + t^7 + t^2 + t + 1 ───────────────────────

const MASK = (1n << 128n) - 1n;
const REDUCTION = 0x87n;

export const blockToBigInt = (block: Uint8Array): bigint => {
  if (block.length !== DCM_BLOCK) throw new Error('GF(2^128) values are 16-byte blocks.');
  let value = 0n;
  for (const byte of block) value = (value << 8n) | BigInt(byte);
  return value;
};

export const bigIntToBlock = (value: bigint): Uint8Array => {
  const out = new Uint8Array(DCM_BLOCK);
  let rest = value & MASK;
  for (let index = DCM_BLOCK - 1; index >= 0; index -= 1) { out[index] = Number(rest & 0xffn); rest >>= 8n; }
  return out;
};

/** f(x) = t·x mod p(t): shift left one bit; if a bit falls off the top, XOR in 0x87. */
export function mulT(block: Uint8Array): Uint8Array {
  const value = blockToBigInt(block);
  const shifted = (value << 1n) & MASK;
  return bigIntToBlock(value >> 127n ? shifted ^ REDUCTION : shifted);
}

/** a·b in GF(2^128). */
export function gfMul(a: Uint8Array, b: Uint8Array): Uint8Array {
  let x = blockToBigInt(a);
  let y = blockToBigInt(b);
  let product = 0n;
  while (y) {
    if (y & 1n) product ^= x;
    y >>= 1n;
    x = x >> 127n ? ((x << 1n) & MASK) ^ REDUCTION : (x << 1n) & MASK;
  }
  return bigIntToBlock(product);
}

/** a^(−1) = a^(2^128 − 2) in GF(2^128); zero has no inverse. */
export function gfInv(a: Uint8Array): Uint8Array {
  if (blockToBigInt(a) === 0n) throw new Error('Zero has no inverse in GF(2^128).');
  let result = bigIntToBlock(1n);
  let base: Uint8Array = a.slice();
  let exponent = (1n << 128n) - 2n;
  while (exponent) {
    if (exponent & 1n) result = gfMul(result, base);
    base = gfMul(base, base);
    exponent >>= 1n;
  }
  return result;
}

/** f applied i times: x_i = t^i · x0. */
export function mulTPower(block: Uint8Array, power: number): Uint8Array {
  let out: Uint8Array = block.slice();
  for (let index = 0; index < power; index += 1) out = mulT(out);
  return out;
}

// ─── byte helpers ──────────────────────────────────────────────────────────

const xorBlocks = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(DCM_BLOCK);
  for (const part of parts) for (let index = 0; index < DCM_BLOCK; index += 1) out[index] = out[index]! ^ part[index]!;
  return out;
};

export const splitDcmBlocks = (data: Uint8Array): Uint8Array[] => {
  if (data.length % DCM_BLOCK) throw new Error('DCM works on whole 16-byte blocks.');
  const out: Uint8Array[] = [];
  for (let start = 0; start < data.length; start += DCM_BLOCK) out.push(data.slice(start, start + DCM_BLOCK));
  return out;
};

const join = (parts: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.length * DCM_BLOCK);
  parts.forEach((part, index) => out.set(part, index * DCM_BLOCK));
  return out;
};

const equalBlocks = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, index) => byte === b[index]);

// ─── the shared core: whiten, encrypt, whiten; checksum block last ──────────

interface Offsets {
  /** y_1 … y_{j+1} (Variant 1: x_1 … x_{j+1}). */
  readonly steps: readonly Uint8Array[];
  /** What whitens the checksum block on the way out: x0, or y0. */
  readonly final: Uint8Array;
  /** The checksum's starting value: zero, or H. */
  readonly start: Uint8Array;
}

function offsets(origin: Uint8Array, final: Uint8Array, start: Uint8Array, count: number): Offsets {
  const steps: Uint8Array[] = [];
  let current = origin;
  for (let index = 0; index < count; index += 1) { current = mulT(current); steps.push(current); }
  return { steps, final, start };
}

async function seal(cipher: DcmCipher, plain: readonly Uint8Array[], o: Offsets): Promise<Uint8Array> {
  const out: Uint8Array[] = [];
  let checksum = o.start;
  for (const [index, block] of plain.entries()) {
    out.push(xorBlocks(await cipher.encryptBlock(xorBlocks(block, o.steps[index]!)), o.steps[index]!));
    checksum = xorBlocks(checksum, block);
  }
  out.push(xorBlocks(await cipher.encryptBlock(xorBlocks(checksum, o.steps[plain.length]!)), o.final));
  return join(out);
}

async function open(cipher: DcmCipher, cipherBlocks: readonly Uint8Array[], o: Offsets, checkChecksum: boolean): Promise<Uint8Array | null> {
  const data = cipherBlocks.slice(0, -1);
  const last = cipherBlocks[cipherBlocks.length - 1]!;
  const plain: Uint8Array[] = [];
  let checksum = o.start;
  for (const [index, block] of data.entries()) {
    const value = xorBlocks(await cipher.decryptBlock(xorBlocks(block, o.steps[index]!)), o.steps[index]!);
    plain.push(value);
    checksum = xorBlocks(checksum, value);
  }
  const recovered = xorBlocks(await cipher.decryptBlock(xorBlocks(last, o.final)), o.steps[data.length]!);
  if (checkChecksum && !equalBlocks(recovered, checksum)) return null;
  return join(plain);
}

// ─── Variant 1 ─────────────────────────────────────────────────────────────

export interface DcmV1Key extends DcmCipher {
  /** The shared secret x0, reused for every message under this key. */
  readonly x0: Uint8Array;
}

export async function dcmV1Encrypt(key: DcmV1Key, message: Uint8Array): Promise<Uint8Array> {
  const plain = splitDcmBlocks(message);
  return seal(key, plain, offsets(key.x0, key.x0, new Uint8Array(DCM_BLOCK), plain.length + 1));
}

/** The plaintext, or null (⊥) when the checksum block does not match. */
export async function dcmV1Decrypt(key: DcmV1Key, ciphertext: Uint8Array, options: { checkChecksum?: boolean } = {}): Promise<Uint8Array | null> {
  const blocks = splitDcmBlocks(ciphertext);
  if (blocks.length < 1) return null;
  return open(key, blocks, offsets(key.x0, key.x0, new Uint8Array(DCM_BLOCK), blocks.length), options.checkChecksum ?? true);
}

// ─── Variant 2 ─────────────────────────────────────────────────────────────

export interface DcmV2Key extends DcmCipher {
  readonly x0: Uint8Array;
  /** The 32-bit Security Parameter Index, public. */
  readonly spi: number;
}

const word = (value: number): number => {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw new Error('SEQ and SPI are 32-bit unsigned integers (0 to 4,294,967,295).');
  return value >>> 0;
};

/** H = ⟨SEQ, SPI, padding⟩ with padding = the complement of the 64-bit ⟨SEQ, SPI⟩. */
export function dcmHeader(seq: number, spi: number): Uint8Array {
  const out = new Uint8Array(DCM_BLOCK);
  const view = new DataView(out.buffer);
  view.setUint32(0, word(seq));
  view.setUint32(4, word(spi));
  view.setUint32(8, ~word(seq) >>> 0);
  view.setUint32(12, ~word(spi) >>> 0);
  return out;
}

/** a + b as four independent 32-bit big-endian additions (carries do not cross words). */
export function addWords(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(DCM_BLOCK);
  const left = new DataView(a.buffer, a.byteOffset, DCM_BLOCK);
  const right = new DataView(b.buffer, b.byteOffset, DCM_BLOCK);
  const view = new DataView(out.buffer);
  for (let offset = 0; offset < DCM_BLOCK; offset += 4) view.setUint32(offset, (left.getUint32(offset) + right.getUint32(offset)) >>> 0);
  return out;
}

/** y0 = x0 + H. */
export const dcmV2Origin = (key: DcmV2Key, seq: number): Uint8Array => addWords(key.x0, dcmHeader(seq, key.spi));

export async function dcmV2Encrypt(key: DcmV2Key, seq: number, message: Uint8Array): Promise<Uint8Array> {
  const plain = splitDcmBlocks(message);
  const y0 = dcmV2Origin(key, seq);
  return seal(key, plain, offsets(y0, y0, dcmHeader(seq, key.spi), plain.length + 1));
}

export async function dcmV2Decrypt(key: DcmV2Key, seq: number, ciphertext: Uint8Array, options: { checkChecksum?: boolean } = {}): Promise<Uint8Array | null> {
  const blocks = splitDcmBlocks(ciphertext);
  if (blocks.length < 1) return null;
  const y0 = dcmV2Origin(key, seq);
  return open(key, blocks, offsets(y0, y0, dcmHeader(seq, key.spi), blocks.length), options.checkChecksum ?? true);
}

// ─── the repair the note describes: a fresh x0 for every message ──────────

/**
 * The sound control for the DCM exercises. Each message gets a fresh public
 * nonce N, sent as the first block, and its own secret origin x0 = E_K′(N)
 * under an independent key K′. The note's conclusion is that a fresh x0 per
 * message is what removing the flaw requires, and that it costs DCM the speed
 * advantage it was designed for (one more block-cipher call and one more
 * block). It is a mutation control: the same reference attacks measure about
 * zero against it. It is not offered as a proven-secure mode.
 */
export interface DcmFreshKey extends DcmCipher {
  readonly originCipher: BlockFunction;
  readonly nonce: () => Uint8Array;
}

export async function dcmFreshEncrypt(key: DcmFreshKey, message: Uint8Array, header: Uint8Array = new Uint8Array(DCM_BLOCK)): Promise<Uint8Array> {
  const plain = splitDcmBlocks(message);
  const nonce = key.nonce();
  const x0 = await key.originCipher(nonce);
  return join([nonce, ...splitDcmBlocks(await seal(key, plain, offsets(x0, x0, header, plain.length + 1)))]);
}

export async function dcmFreshDecrypt(key: DcmFreshKey, ciphertext: Uint8Array, header: Uint8Array = new Uint8Array(DCM_BLOCK)): Promise<Uint8Array | null> {
  const blocks = splitDcmBlocks(ciphertext);
  if (blocks.length < 2) return null;
  const x0 = await key.originCipher(blocks[0]!);
  return open(key, blocks.slice(1), offsets(x0, x0, header, blocks.length - 1), true);
}

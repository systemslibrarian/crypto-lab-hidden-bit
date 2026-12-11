/*
 * Run: node tools/derive-independent-fixtures.mjs (only for reviewed fixture regeneration)
 * Prevents: production-derived expected answers masquerading as independent vectors.
 * Reads: literal NIST/RFC inputs and cited equations; no product code.
 * Independent fixture preparation. NO repository or Python-kit imports.
 * Published values below were transcribed directly from primary sources.
 * Lab-specific outputs use node:crypto/OpenSSL plus the cited equations.
 * This tool is evidence preparation; production tests should read frozen JSON.
 */
import assert from 'node:assert/strict';
import { createCipheriv, createHash, createHmac } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const hex = (x) => Buffer.from(x, 'hex');
const outHex = (x) => Buffer.from(x).toString('hex');
const join = (...x) => Buffer.concat(x);
const xor = (...x) => Buffer.from(x[0].map((_, i) => x.reduce((v, y) => v ^ y[i], 0)));
const chunks = (x, width = 16) => Array.from({ length: x.length / width }, (_, i) => x.subarray(i * width, (i + 1) * width));
const E = (key, input) => {
  const cipher = createCipheriv('aes-128-ecb', key, null);
  cipher.setAutoPadding(false);
  return join(cipher.update(input), cipher.final());
};
const CBC = (key, iv, input) => {
  const cipher = createCipheriv('aes-128-cbc', key, iv);
  cipher.setAutoPadding(false);
  return join(cipher.update(input), cipher.final());
};
const int = (b) => BigInt(`0x${outHex(b)}`);
const block = (n) => hex(n.toString(16).padStart(32, '0'));
const POLYNOMIAL = (1n << 128n) | (1n << 7n) | (1n << 2n) | (1n << 1n) | 1n;
// Polynomial long division: independently evaluates t^power * x modulo p(t).
// This is not the target's repeated-doubling implementation.
function offsetAt(origin, power) {
  let polynomial = int(origin) << BigInt(power);
  for (let degree = polynomial.toString(2).length - 1; degree >= 128; degree--) {
    if ((polynomial >> BigInt(degree)) & 1n) polynomial ^= POLYNOMIAL << BigInt(degree - 128);
  }
  return block(polynomial);
}
function header(seq, spi) {
  const pair = (BigInt(seq) << 32n) | BigInt(spi);
  return block((pair << 64n) | (pair ^ ((1n << 64n) - 1n)));
}
function fourWordAddition(a, b) {
  const aw = chunks(a, 4), bw = chunks(b, 4);
  return join(...aw.map((w, i) => hex(((int(w) + int(bw[i])) & 0xffffffffn).toString(16).padStart(8, '0'))));
}
function dcmReference(key, origin, message, initialChecksum) {
  const data = chunks(message);
  const checksum = xor(initialChecksum, ...data);
  const ciphertext = data.map((m, index) => {
    const offset = offsetAt(origin, index + 1);
    return xor(E(key, xor(m, offset)), offset);
  });
  ciphertext.push(xor(E(key, xor(checksum, offsetAt(origin, data.length + 1))), origin));
  return join(...ciphertext);
}

const SOURCE = {
  sp80038a: { title: 'NIST SP 800-38A (2001), Appendix F', url: 'https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38a.pdf', verified: '2026-12-10' },
  rfc4493: { title: 'RFC 4493 (2006), section 4', url: 'https://www.rfc-editor.org/rfc/rfc4493.html#section-4', verified: '2026-12-10' },
  rfc4231: { title: 'RFC 4231 (2005), section 4.8, test case 7', url: 'https://www.rfc-editor.org/rfc/rfc4231.html#section-4.8', verified: '2026-12-10' },
  ff1: { title: 'NIST FF1 sample calculations, samples 1 and 2', url: 'https://csrc.nist.gov/CSRC/media/Projects/Cryptographic-Standards-and-Guidelines/documents/examples/FF1samples.pdf', verified: '2026-12-10' },
  dcm: { title: 'Donescu, Gligor, Wagner, A Note on NSA’s Dual Counter Mode of Encryption (2001), sections 2.2–2.3', url: 'https://people.eecs.berkeley.edu/~daw/papers/dcm-prelim.pdf', verified: '2026-12-10', choices: 'AES-128; 16-byte big-endian blocks; p(t)=t^128+t^7+t^2+t+1; four separate big-endian 32-bit additions. These are the lab’s choices, not published NIST DCM vectors.' },
};
const K = hex('2b7e151628aed2a6abf7158809cf4f3c');
const IV = hex('000102030405060708090a0b0c0d0e0f');
const M = hex('6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e5130c81c46a35ce411e5fbc1191a0a52eff69f2445df4f9b17ad2b417be66c3710');
const ECB = hex('3ad77bb40d7a3660a89ecaf32466ef97f5d3d58503b9699de785895a96fdbaaf43b1cd7f598ece23881b00e3ed0306887b0c785e27e8ad3f8223207104725dd4');
const C = hex('7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b273bed6b8e3c1743b7116e69e222295163ff1caa1681fac09120eca307586e1a7');
// Validate source transcription with a third implementation before using it.
assert.deepEqual(E(K, M), ECB);
assert.deepEqual(CBC(K, IV, M), C);
const folded = join(xor(M.subarray(0, 16), IV), M.subarray(16));
assert.deepEqual(CBC(K, Buffer.alloc(16), folded), C);
const HMAC_KEY = Buffer.alloc(131, 0xaa);
const HMAC_MESSAGE = hex('5468697320697320612074657374207573696e672061206c6172676572207468616e20626c6f636b2d73697a65206b657920616e642061206c6172676572207468616e20626c6f636b2d73697a6520646174612e20546865206b6579206e6565647320746f20626520686173686564206265666f7265206265696e6720757365642062792074686520484d414320616c676f726974686d2e');
const HMAC_OUT = '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2';
assert.equal(createHmac('sha256', HMAC_KEY).update(HMAC_MESSAGE).digest('hex'), HMAC_OUT);
const cases = [
  { id: 'sp80038a-f1.1-aes128-ecb-64', op: 'aes128_ecb', key: outHex(K), message: outHex(M), expected: outHex(ECB), provenance: { kind: 'published', source: 'sp80038a', location: 'F.1.1, four blocks, printed page 24' } },
  { id: 'sp80038a-f2.1-aes128-cbc-64', op: 'aes128_cbc', key: outHex(K), iv: outHex(IV), message: outHex(M), expected: outHex(C), provenance: { kind: 'published', source: 'sp80038a', location: 'F.2.1, four blocks, printed page 27', output: 'ciphertext only; no IV prefix or padding block' } },
  { id: 'raw-cbc-mac-derived-f2.1-64', op: 'raw_cbc_mac', key: outHex(K), message: outHex(folded), expected: outHex(C.subarray(-16)), provenance: { kind: 'algebraic derivation from published vector', source: 'sp80038a', location: 'F.2.1', derivation: 'Replace P1 by P1 XOR IV and use zero IV; all CBC chaining values equal the published ciphertext blocks. Raw CBC-MAC is the last block. This is a derived raw-CBC-MAC check, not a published CBC-MAC vector.' } },
  ...[[0, 'bb1d6929e95937287fa37d129b756746'], [16, '070a16b46b4d4144f79bdd9dd04a287c'], [40, 'dfa66747de9ae63030ca32611497c827'], [64, '51f0bebf7e3b9d92fc49741779363cfe']].map(([n, expected], index) => ({ id: `rfc4493-example-${index + 1}`, op: 'cmac', key: outHex(K), message: outHex(M.subarray(0, n)), expected, provenance: { kind: 'published', source: 'rfc4493', location: `section 4, example ${index + 1}` } })),
  { id: 'rfc4231-case7-hmac-sha256-152', op: 'hmac_sha256', key: outHex(HMAC_KEY), message: outHex(HMAC_MESSAGE), expected: HMAC_OUT, provenance: { kind: 'published', source: 'rfc4231', location: 'section 4.8, key 131 bytes, message 152 bytes', scope: 'primitive adapter; Hidden Bit H5 currently caps messages at 64 bytes' } },
  { id: 'xor-mac-derived-f1.1-64', op: 'xor_mac', key: outHex(K), message: outHex(M), expected: outHex(xor(...chunks(ECB))), provenance: { kind: 'algebraic derivation from published vector', source: 'sp80038a', location: 'F.1.1', derivation: 'XOR the four published AES ciphertext blocks. This is a lab-construction fixture, not a standardized MAC.' } },
  { id: 'rfc4493-subkey-doubling-1', op: 'mul_t', input: '7df76b0c1ab899b33e42f047b91b546f', expected: 'fbeed618357133667c85e08f7236a8de', provenance: { kind: 'published', source: 'rfc4493', location: 'section 4, AES_K(0) -> K1' } },
  { id: 'rfc4493-subkey-doubling-2', op: 'mul_t', input: 'fbeed618357133667c85e08f7236a8de', expected: 'f7ddac306ae266ccf90bc11ee46d513b', provenance: { kind: 'published', source: 'rfc4493', location: 'section 4, K1 -> K2; exercises reduction by 0x87' } },
  { id: 'ff1-sample1', op: 'ff1', key: outHex(K), radix: 10, digits: [0,1,2,3,4,5,6,7,8,9], tweak: '', expected: [2,4,3,3,4,7,7,4,8,4], provenance: { kind: 'published', source: 'ff1', location: 'sample 1', scope: 'primitive adapter; H6 game itself uses six digits' } },
  { id: 'ff1-sample2', op: 'ff1', key: outHex(K), radix: 10, digits: [0,1,2,3,4,5,6,7,8,9], tweak: '39383736353433323130', expected: [6,1,2,4,2,0,0,7,7,3], provenance: { kind: 'published', source: 'ff1', location: 'sample 2', scope: 'primitive adapter; H6 game itself uses six digits' } },
];
const sequence = (start, n) => Buffer.from(Array.from({ length: n }, (_, i) => (start + i) & 255));
const key = sequence(0x10, 16), x0 = sequence(0x30, 16), message = sequence(0x40, 64);
const refProvenance = { kind: 'independent reference calculation', source: 'dcm', implementation: 'derive-independent-fixtures.mjs; node:crypto/OpenSSL AES-ECB; polynomial long division; independently built header and word additions. No lab implementation imports.' };
cases.push({ id: 'dcm-v1-independent-64', op: 'dcm_v1', key: outHex(key), x0: outHex(x0), message: outHex(message), expected: outHex(dcmReference(key, x0, message, Buffer.alloc(16))), provenance: refProvenance });
for (const seq of [0x80000000, 0xc0000000]) {
  const spi = 0x1001;
  const H = header(seq, spi);
  const origin = fourWordAddition(x0, H);
  cases.push({ id: `dcm-v2-independent-${seq.toString(16)}-64`, op: 'dcm_v2', key: outHex(key), x0: outHex(x0), spi, seq, message: outHex(message), expected: outHex(dcmReference(key, origin, message, H)), intermediate: { header: outHex(H), origin: outHex(origin), offsets: [1,2,3,4,5].map(i => outHex(offsetAt(origin, i))) }, provenance: refProvenance });
}
// H5's actual 32-byte-key / 64-byte-message constraints, derived independently.
const h5Key = sequence(1, 32);
cases.push({ id: 'h5-independent-hmac-zero-byte-64', op: 'hmac_zero_byte', key: outHex(h5Key), message: outHex(message), expected: createHmac('sha256', h5Key).update(message).digest('hex') + '00', provenance: { kind: 'independent reference calculation', implementation: 'node:crypto/OpenSSL HMAC-SHA256 plus one literal zero byte', scope: 'H5 construction; input exactly 64 bytes and key exactly 32 bytes' } });
// Long-message hash includes more than one compression block before padding.
const longMessage = sequence(0, 129);
cases.push({ id: 'sha256-independent-129', op: 'sha256', message: outHex(longMessage), expected: createHash('sha256').update(longMessage).digest('hex'), provenance: { kind: 'independent reference calculation', implementation: 'node:crypto/OpenSSL SHA-256', input: 'the byte sequence 00,01,...,80 (129 bytes)' } });

const corpus = { schema: 1, prepared: '2026-12-10', sources: SOURCE, independence: 'Literal published expected bytes or this independent reference, never either lab output. Imported lab code is used only by separate verification scripts.', cases };
writeFileSync(new URL('../python/fixtures/independent-oracles.json', import.meta.url), JSON.stringify(corpus, null, 2) + '\n');
console.log(JSON.stringify({ cases: cases.length, node: process.version, openssl: process.versions.openssl, file: 'independent-oracle-fixtures.json', independent: true }));

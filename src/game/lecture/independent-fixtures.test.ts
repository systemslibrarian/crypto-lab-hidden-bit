import { describe, expect, it } from 'vitest';
import { FF1 } from '@noble/ciphers/ff1.js';
import corpus from '../../../python/fixtures/independent-oracles.json';
import { aesEncrypt, cbcRandomIv, concatBytes, hmacSha256, sha256, splitBlocks } from './primitives';
import { dcmV1Encrypt, dcmV2Encrypt, mulT } from './dcm';

interface Fixture {
  id: string; op: string; expected: string | number[];
  key?: string; message?: string; iv?: string; input?: string;
  radix?: number; digits?: number[]; tweak?: string; x0?: string; spi?: number; seq?: number;
}
const supported = new Set(['aes128_ecb', 'aes128_cbc', 'hmac_sha256', 'mul_t', 'ff1', 'dcm_v1', 'dcm_v2', 'hmac_zero_byte', 'sha256']);
const cases = (corpus.cases as Fixture[]).filter((fixture) => supported.has(fixture.op));
const hex = (value: string): Uint8Array => Uint8Array.from(Buffer.from(value, 'hex'));

describe('independent source-anchored oracle fixtures, shared with python/oracle.py', () => {
  it('accounts for all twelve applicable adapters', () => { expect(cases).toHaveLength(12); });
  it.each(cases)('$id', async (fixture) => {
    const key = hex(fixture.key ?? ''), message = hex(fixture.message ?? '');
    let actual: Uint8Array | number[];
    switch (fixture.op) {
      case 'aes128_ecb': actual = concatBytes(...splitBlocks(message).map((block) => aesEncrypt(key, block))); break;
      case 'aes128_cbc': actual = cbcRandomIv(key, message, hex(fixture.iv!)).slice(16); break;
      case 'hmac_sha256': actual = await hmacSha256(key, message); break;
      case 'mul_t': actual = mulT(hex(fixture.input!)); break;
      case 'ff1': actual = FF1(fixture.radix!, key, hex(fixture.tweak!)).encrypt(fixture.digits!); break;
      case 'dcm_v1':
      case 'dcm_v2': {
        const config = { x0: hex(fixture.x0!), spi: fixture.spi!, encryptBlock: (block: Uint8Array) => aesEncrypt(key, block), decryptBlock: (block: Uint8Array) => block };
        actual = fixture.op === 'dcm_v1' ? await dcmV1Encrypt(config, message) : await dcmV2Encrypt(config, fixture.seq!, message);
        break;
      }
      case 'hmac_zero_byte': actual = concatBytes(await hmacSha256(key, message), new Uint8Array(1)); break;
      case 'sha256': actual = await sha256(message); break;
      default: throw new Error('Unaccounted independent fixture.');
    }
    expect(actual instanceof Uint8Array ? Buffer.from(actual).toString('hex') : actual).toEqual(fixture.expected);
  });
});

import { ecb } from '@noble/ciphers/aes.js';
import { bytesEqual, concatBytes, randomBytes, toArrayBuffer, xorBytes } from '../../schemes/utils';
import { encryptBlock as desEncryptBlock } from './des/des';

export { bytesEqual, concatBytes, randomBytes, xorBytes };

export const N = 16; // n = 128 bits, in bytes

/** One AES-128 block call, E_K(x). The key is the trial's secret or a public constant. */
export function aesEncrypt(key: Uint8Array, block: Uint8Array): Uint8Array {
  if (key.length !== 16 || block.length !== 16) throw new Error('AES-128 needs a 16-byte key and a 16-byte block.');
  return ecb(key, { disablePadding: true }).encrypt(block);
}

/** D_K(y), the inverse block call. */
export function aesDecrypt(key: Uint8Array, block: Uint8Array): Uint8Array {
  if (key.length !== 16 || block.length !== 16) throw new Error('AES-128 needs a 16-byte key and a 16-byte block.');
  return ecb(key, { disablePadding: true }).decrypt(block);
}

/** One DES block call under an 8-byte key, using the vendored Feistel Forge DES. */
export function desEncrypt(key: Uint8Array, block: Uint8Array): Uint8Array {
  return desEncryptBlock(key, block);
}

export async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(data)));
}

export async function hmacSha256(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey('raw', toArrayBuffer(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, toArrayBuffer(data)));
}

export const complementBytes = (value: Uint8Array): Uint8Array => Uint8Array.from(value, (byte) => byte ^ 0xff);

export function splitBlocks(value: Uint8Array, size = N): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let start = 0; start < value.length; start += size) out.push(value.slice(start, start + size));
  return out;
}

export const hexOf = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Random-IV CBC, the sound encryption used by the H7–H9 mutation controls. Returns IV ‖ C. */
export function cbcRandomIv(key: Uint8Array, message: Uint8Array, iv = randomBytes(N)): Uint8Array {
  const out: Uint8Array[] = [iv];
  let chain = iv;
  for (const block of splitBlocks(message)) {
    chain = aesEncrypt(key, xorBytes(block, chain));
    out.push(chain);
  }
  return concatBytes(...out);
}

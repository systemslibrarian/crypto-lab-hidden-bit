/**
 * "Share my solution" links. The program travels in the URL FRAGMENT only
 * (#share=…), which browsers never send to a server, so a student can open
 * their attack on a classroom machine without uploading it anywhere.
 */
export type StudentLanguage = 'python' | 'javascript';

export interface SharedProgram {
  readonly exercise: string;
  readonly language: StudentLanguage;
  readonly code: string;
}

/** Longest fragment payload this page writes or reads, in characters. */
export const SHARE_LIMIT = 8_000;
const PREFIX = '#share=';

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (text: string): Uint8Array => {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(text.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
};

/** Returns the fragment to append, or an error message when the program is too long to share. */
export function encodeShare(program: SharedProgram): { readonly fragment: string } | { readonly error: string } {
  const payload = toBase64Url(new TextEncoder().encode(JSON.stringify({ v: 1, e: program.exercise, l: program.language, c: program.code })));
  if (payload.length > SHARE_LIMIT) {
    return { error: `This program is too long to share as a link: it needs ${payload.length.toLocaleString('en-US')} characters and the limit is ${SHARE_LIMIT.toLocaleString('en-US')}. Use Export experiment JSON, or shorten the program.` };
  }
  return { fragment: `${PREFIX}${payload}` };
}

/** Whether a fragment claims to carry a program, damaged or not. */
export const isShareLink = (hash: string): boolean => hash.startsWith(PREFIX);

/** Reads a #share= fragment. Returns undefined for any other fragment, and throws for a damaged one. */
export function decodeShare(hash: string): SharedProgram | undefined {
  if (!isShareLink(hash)) return undefined;
  const payload = hash.slice(PREFIX.length);
  if (payload.length > SHARE_LIMIT) throw new Error('This shared link is longer than this page accepts, so it was not loaded.');
  let record: unknown;
  try { record = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(payload))); }
  catch { throw new Error('This shared link is damaged (it may have been cut off when it was copied), so it was not loaded.'); }
  const value = record as Record<string, unknown> | null;
  if (!value || value.v !== 1 || typeof value.e !== 'string' || typeof value.c !== 'string' || (value.l !== 'python' && value.l !== 'javascript')) {
    throw new Error('This shared link is not a Crypto Lab program, so it was not loaded.');
  }
  return { exercise: value.e, language: value.l, code: value.c };
}

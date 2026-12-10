/**
 * Source credit for the lecture-note exercises, in the wording Prof. Hoang
 * approved on 10 Dec 2026. It is kept in this one constant so a change is one edit.
 */
export const LECTURE_CREDIT = 'Adapted from V. T. Hoang, CIS 5371 lecture notes (FSU).';

/**
 * The lecture notes build on Mihir Bellare's public course materials (Prof.
 * Hoang asked for credit; no notification is needed). The link is Bellare's
 * teaching page, which lists CSE 207 with its lecture videos and the lecture notes.
 */
export const BELLARE_CREDIT = {
  text: 'The exercises build on Mihir Bellare’s public lecture notes and videos (UCSD CSE 207, Modern Cryptography).',
  href: 'https://cseweb.ucsd.edu/~mihir/teaching.html',
} as const;

/** AES-128 key for the public permutation π in two exercises (FIPS 197, Appendix C.1 key). */
export const PUBLIC_PI_KEY_HEX = '000102030405060708090a0b0c0d0e0f';

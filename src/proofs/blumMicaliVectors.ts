/**
 * Fixed Blum–Micali vectors, copied from the output of
 * `python3 -I tools/derive-blum-micali-vectors.py` (2027-01-01).
 *
 * Blum and Micali publish no numeric test vectors, so these are NOT published KATs:
 * they come from an independent Python program that shares no code with
 * src/proofs/blumMicali.ts. See docs/decisions-blum-micali.md.
 */
export const FIXED_SEED_LABEL = 'crypto-lab-hidden-bit:blum-micali:fixed-seed:v1';
/** SHA-256(label) read as an integer, reduced mod p - 1, plus 1. */
export const FIXED_SEED_HEX = '389470bfae093fb32ab6cd3aec8fa97840327c999779ac1140ca6b32f1595878';
export const FIXED_X1_HEX =
  '38efa3618b4c39b8d08fa57c579e80ebd8a1223fd71c2a301edb63069af377ad10d3a8aa73895b0f72c1c12722a7aabaa6dfadeaa77e529d9fa22789b5f34e087cfea03c5dc5a22519268306468ea2f82791e0915c55c16a7a9d9300c97f522ff6e2165adf04493535fb3abd62236afb6dc13d6b8939e3f469e9d1545f434f6e1ffea1411b49459e15cab4f09265ab3f1b76746b8ba377916dca58a5c563f047122f7b5dc1c38f0155a94cb7a9ec353ad42a0aa1114f32d99766547669450006c931be492107b81ceadbe380a22d737651fe94414bd268e042dfe92da8863daa35a83eb81b9c231af5c5dfe1d66ea3ab347d8c7005b9c874d62b71d35b07dc55';
/** halfPredicate(x_i) for i = 0 .. 31, in chain order. */
export const FIXED_CHAIN_BITS = '11000010011011110001000100111100';
/** The 32-bit generator output: the chain bits last-first. */
export const FIXED_EMITTED_32 = '00111100100010001111011001000011';
/** The 8-bit output from the same seed (a different c gives a different first bit). */
export const FIXED_EMITTED_8 = '01000011';
/** lsbPredicate(x_i) for the same chain. */
export const FIXED_LSB_CHAIN_BITS = '01001100100000001010000101000101';
/** Blum–Micali Section 2.1's counter f(x) = x + 1 from the same seed: one constant run. */
export const FIXED_COUNTER_CHAIN_BITS = '11111111111111111111111111111111';

export const TOY_VECTOR = {
  p: 1048343,
  q: 524171,
  g: 5,
  index: 777777,
  y: 917638,
  lemma1Bits: '10111101111000110001',
  lemma1Steps: 20,
} as const;

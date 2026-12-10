import { diagram } from '../../experiments/diagram';

/** Construction diagrams for the lecture-note exercises, drawn in this lab's own card style. */

export const xorKeyDiagram = diagram(420, 110, 'M and the key K enter an XOR; its output is F_K(M).')
  .text(30, 40, 'M').line([[45, 36], [190, 36]]).xor(200, 36)
  .box(160, 70, 80, 28, 'K', 'key').line([[200, 70], [200, 46]])
  .line([[209, 36], [330, 36]]).text(375, 40, 'F_K(M)').toString();

export const publicPermDiagram = diagram(460, 120, 'M is XORed with the key K, then passed through the public permutation pi; the output is F_K(M).')
  .text(25, 40, 'M').line([[40, 36], [120, 36]]).xor(130, 36)
  .box(90, 72, 80, 28, 'K', 'key').line([[130, 72], [130, 46]])
  .line([[139, 36], [210, 36]]).box(210, 18, 90, 36, 'π').line([[300, 36], [370, 36]]).text(415, 40, 'F_K(M)')
  .text(255, 80, 'π = AES under a PUBLIC key', { dim: true }).text(255, 96, 'anyone can compute π and π⁻¹', { dim: true }).toString();

export const complementPairDiagram = diagram(480, 150, 'M goes through E_K to give the left half; the complement of M goes through E_K to give the right half; the output is their concatenation.')
  .text(25, 44, 'M').line([[40, 40], [70, 40], [70, 30], [180, 30]]).box(180, 14, 80, 32, 'E_K')
  .line([[70, 40], [70, 100], [100, 100]]).box(100, 86, 60, 28, 'M̄').line([[160, 100], [180, 100]]).box(180, 84, 80, 32, 'E_K')
  .line([[260, 30], [330, 30], [330, 55]]).line([[260, 100], [330, 100], [330, 75]])
  .box(305, 55, 50, 20, '‖').line([[355, 65], [390, 65]]).text(430, 70, 'F_K(M)')
  .text(220, 140, '32-byte output: E_K(M) ‖ E_K(M̄)', { dim: true }).toString();

export function feistelDiagram(rounds: number): string {
  const d = diagram(440, 60 + rounds * 70, `A ${rounds}-round Feistel network on 64-bit halves L and R. Each round XORs the left half with a round function of the right half, then swaps.`);
  d.text(110, 22, 'L').text(310, 22, 'R');
  for (let round = 0; round < rounds; round += 1) {
    const y = 40 + round * 70;
    d.line([[110, y - 10], [110, y + 10]], false).line([[310, y - 10], [310, y + 15]], false)
      .line([[310, y + 15], [250, y + 15]]).box(170, y, 80, 30, `F${round + 1}`).line([[170, y + 15], [119, y + 15]]).xor(110, y + 15)
      .line([[110, y + 24], [110, y + 40], [310, y + 60]]).line([[310, y + 30], [310, y + 40], [110, y + 60]]);
  }
  const end = 40 + rounds * 70;
  d.text(110, end + 6, 'left out').text(310, end + 6, 'right out');
  d.text(220, end + 22, 'Fi(x) = first 8 bytes of AES_Ki(x ‖ 0⁶⁴); K1, K2, … independent', { dim: true });
  return d.toString();
}

export const macNotPrfDiagram = diagram(480, 100, "M goes through HMAC-SHA256 under K; a zero byte is appended; the output is F'_K(M).")
  .text(25, 44, 'M').line([[40, 40], [90, 40]]).box(90, 22, 150, 36, 'HMAC-SHA256_K').line([[240, 40], [280, 40]])
  .box(280, 25, 70, 30, '‖ 0x00').line([[350, 40], [390, 40]]).text(430, 44, "F'_K(M)")
  .text(240, 85, '33-byte output: a 32-byte tag, then one zero byte', { dim: true }).toString();

export const lrEcbDiagram = diagram(460, 110, 'The challenger chooses M0 or M1 according to the hidden bit b and encrypts it with AES-ECB under K.')
  .text(30, 30, 'M0').text(30, 70, 'M1').line([[50, 26], [120, 45]]).line([[50, 66], [120, 55]])
  .box(120, 32, 70, 36, 'pick b').line([[190, 50], [240, 50]]).box(240, 32, 100, 36, 'ECB_K').line([[340, 50], [390, 50]]).text(420, 54, 'C')
  .text(230, 100, 'every block encrypted separately, no IV', { dim: true }).toString();

export const xorChainDiagram = diagram(500, 150, 'C0 is random. Each block M_i goes through E_K and is XORed with the previous ciphertext block C_(i-1) to give C_i.')
  .text(30, 125, 'C0 (random)')
  .text(150, 22, 'M1').line([[150, 28], [150, 45]]).box(115, 45, 70, 30, 'E_K').line([[150, 75], [150, 116]])
  .line([[70, 125], [141, 125]]).xor(150, 125).line([[159, 125], [220, 125]]).text(240, 140, 'C1', { dim: true })
  .text(330, 22, 'M2').line([[330, 28], [330, 45]]).box(295, 45, 70, 30, 'E_K').line([[330, 75], [330, 116]])
  .line([[250, 125], [321, 125]]).xor(330, 125).line([[339, 125], [420, 125]]).text(450, 129, 'C2 …').toString();

export const chainedIvDiagram = diagram(520, 170, 'CBC encryption. The first message uses a random C0 that is sent. A later message uses the last ciphertext block of the previous message as its IV, and that IV is not sent again.')
  .text(60, 20, 'message 1', { dim: true }).text(40, 120, 'C0 (sent)')
  .text(140, 40, 'M1').line([[140, 46], [140, 71]]).line([[80, 80], [131, 80]]).xor(140, 80)
  .line([[140, 89], [140, 105]]).box(105, 105, 70, 30, 'E_K').line([[140, 135], [140, 155]]).text(140, 167, 'C1 (sent)', { dim: true })
  .line([[175, 120], [300, 120], [300, 89]]).text(240, 112, 'IV of next message', { dim: true })
  .text(360, 20, 'message 2: IV not sent', { dim: true })
  .text(300, 40, "M1'").line([[300, 46], [300, 71]]).xor(300, 80).line([[309, 80], [330, 80], [330, 105]]).box(330, 105, 70, 30, 'E_K').line([[365, 135], [365, 155]]).text(365, 167, "C1' (sent)", { dim: true }).toString();

export const mdPermDiagram = diagram(520, 120, 'Merkle–Damgård chain: v0 is zero. Each block M_i is XORed into the chaining value and passed through the public permutation pi. The last value is the hash.')
  .text(30, 64, 'v0 = 0ⁿ').line([[60, 60], [111, 60]]).text(120, 22, 'M1').line([[120, 28], [120, 51]]).xor(120, 60)
  .line([[129, 60], [160, 60]]).box(160, 44, 50, 32, 'π').line([[210, 60], [271, 60]]).text(240, 52, 'v1', { dim: true })
  .text(280, 22, 'M2').line([[280, 28], [280, 51]]).xor(280, 60).line([[289, 60], [320, 60]]).box(320, 44, 50, 32, 'π')
  .line([[370, 60], [420, 60]]).text(470, 64, 'H = v_m').text(260, 105, 'π = AES under the public key shown below', { dim: true }).toString();

export const mdFixedPointDiagram = diagram(520, 140, 'Merkle–Damgård chain without a length block: v0 is zero and each block M_i is compressed with the chaining value by h. h is built from Davies–Meyer so that h of all zeros is all zeros.')
  .text(30, 54, 'v0 = 0ⁿ').line([[60, 50], [150, 50]]).text(180, 18, 'M1').line([[180, 24], [180, 34]])
  .box(150, 34, 60, 32, 'h').line([[210, 50], [300, 50]]).text(255, 42, 'v1', { dim: true })
  .text(330, 18, 'M2').line([[330, 24], [330, 34]]).box(300, 34, 60, 32, 'h').line([[360, 50], [420, 50]]).text(470, 54, 'H = v_m')
  .text(260, 95, 'h(x ‖ v) = DM(x, v) ⊕ DM(0, 0),  DM(x, v) = AES_x(v) ⊕ v', { dim: true })
  .text(260, 115, 'no block encodes the message length', { dim: true }).toString();

export const cipherAsHashDiagram = diagram(420, 120, 'The compression function encrypts v under the key x: h(x ‖ v) = E_x(v).')
  .text(30, 64, 'v').line([[45, 60], [140, 60]]).box(140, 42, 90, 36, 'E').line([[230, 60], [300, 60]]).text(350, 64, 'h(x ‖ v)')
  .text(185, 20, 'x (as the AES key)', { dim: true }).line([[185, 26], [185, 42]]).text(210, 108, 'anyone can compute E_x and its inverse D_x', { dim: true }).toString();

export const dmDesDiagram = diagram(460, 130, 'Davies–Meyer on DES: v is encrypted with DES under the key x, and v is XORed into the result: h(x ‖ v) = DES_x(v) ⊕ v.')
  .text(30, 64, 'v').line([[45, 60], [130, 60]]).box(130, 42, 90, 36, 'DES').line([[220, 60], [291, 60]]).xor(300, 60)
  .line([[80, 60], [80, 100], [300, 100], [300, 69]]).line([[309, 60], [360, 60]]).text(405, 64, 'h(x ‖ v)')
  .text(175, 20, 'x (8-byte DES key)', { dim: true }).line([[175, 26], [175, 42]]).text(230, 122, '64-bit block: x and v are 8 bytes each', { dim: true }).toString();

export const ff1SmallDomainDiagram = diagram(520, 130, 'A six-digit number x goes through FF1 under the secret key K and comes out as a six-digit number y. The domain has one million values.')
  .text(40, 44, 'x').text(40, 62, '6 digits', { dim: true }).line([[70, 40], [170, 40]])
  .box(170, 20, 130, 40, 'FF1_K').text(235, 76, 'radix 10, AES-128', { dim: true })
  .line([[300, 40], [400, 40]]).text(440, 44, 'y').text(440, 62, '6 digits', { dim: true })
  .text(260, 112, 'domain = range = {000000, …, 999999}, N = 10⁶', { dim: true }).toString();

/**
 * Dual Counter Mode, both variants. Each data block is whitened by its offset,
 * encrypted, and whitened again; the checksum block is whitened on the way out
 * by the ORIGIN (x0 or y0) instead of its own offset.
 */
export function dcmDiagram(variant: 1 | 2): string {
  const v = variant === 1 ? 'x' : 'y';
  const label = variant === 1
    ? 'Dual Counter Mode Variant 1. Each block P_i is XORed with x_i, encrypted with E_K, and XORed with x_i again to give C_i. The checksum, the XOR of all message blocks, is XORed with x_(j+1), encrypted, and XORed with x0 to give the last block. x_i = f(x_(i-1)), and x0 is a secret that is the same for every message under the key.'
    : 'Dual Counter Mode Variant 2. y0 is x0 plus the packet header SEQ, SPI, padding, added as four 32-bit words. Each block P_i is XORed with y_i, encrypted with E_K, and XORed with y_i again. The checksum starts at the header, absorbs every message block, is XORed with y_(j+1), encrypted, and XORed with y0 to give the last block.';
  const column = (d: ReturnType<typeof diagram>, x: number, top: string, inOffset: string, outOffset: string, bottom: string): void => {
    d.text(x, 22, top).line([[x, 28], [x, 51]]).xor(x, 60).text(x - 34, 64, inOffset, { dim: true }).line([[x - 22, 60], [x - 9, 60]])
      .line([[x, 69], [x, 82]]).box(x - 32, 82, 64, 28, 'E_K').line([[x, 110], [x, 126]]).xor(x, 135)
      .text(x - 34, 139, outOffset, { dim: true }).line([[x - 22, 135], [x - 9, 135]]).line([[x, 144], [x, 160]]).text(x, 175, bottom);
  };
  const d = diagram(580, 215, label);
  column(d, 110, 'P1', `${v}1`, `${v}1`, 'C1');
  column(d, 250, 'P2', `${v}2`, `${v}2`, 'C2');
  d.text(330, 99, '…');
  column(d, 470, variant === 1 ? 'Σ = P1 ⊕ … ⊕ Pj' : 'Σ = H ⊕ P1 ⊕ … ⊕ Pj', `${v}j+1`, `${v}0`, 'C_{j+1}');
  d.text(290, 205, variant === 1
    ? 'x_i = f(x_{i−1}) = t·x_{i−1};  x0 is secret and REUSED for every message'
    : 'y0 = x0 + ⟨SEQ, SPI, padding⟩ (four 32-bit adds);  y_i = f(y_{i−1})', { dim: true });
  return d.toString();
}

import type { StudentHints } from '../../experiments/types';

/**
 * Three hints for every Hidden Bit exercise, by exercise id. `look` only points
 * at something on the card; `idea` names the property; `outline` gives the
 * method in words. No hint is code. Each leads to the worked solution's attack
 * (solutions.ts for H1–H15, real-random.ts for the original three).
 */
export const HINTS: Readonly<Record<string, StudentHints>> = {
  'prf-xor-key': {
    look: 'The key K is the same in both of your queries. Write down F(M) and F(M′) for two different inputs.',
    idea: 'XOR the two answers. K appears twice, so it cancels, and what is left depends only on the inputs you chose.',
    outline: 'Ask for two different inputs. XOR the two answers, and XOR the two inputs. In the real world the results are equal, so return 1 if they are. A random function almost never matches.',
  },
  'prf-public-perm': {
    look: 'π is public, and so is its inverse. What does oracle.piInverse tell you about an answer from oracle.f?',
    idea: 'Undoing π on an answer gives M ⊕ K, and you know M. So in the real world, one query is enough to find K.',
    outline: 'Use the first query to work out what K would have to be. With that K and oracle.pi, predict the answer for a different input. Make the second query, and return 1 if your prediction was right.',
  },
  'prf-complement-pair': {
    look: 'Each answer has two halves. Write down what each half encrypts, first for an input M and then for its complement M̄.',
    idea: 'The complement of M̄ is M again. So F(M) and F(M̄) hold the same two blocks, in the opposite order.',
    outline: 'Ask for M and for complement(M), and split both answers with blocks(). Return 1 if the first half of each answer equals the second half of the other.',
  },
  'prf-feistel-2': {
    look: 'Follow the left half of the output back through the two rounds. Which parts of the input does it depend on?',
    idea: 'The left half of the output is L ⊕ F1(R). If two inputs have the same R, the unknown value F1(R) is the same in both answers.',
    outline: 'Make two queries with the same right half and different left halves. XOR the left halves of the two answers, so that F1(R) cancels. Return 1 if the result equals the XOR of the two left halves you sent.',
  },
  'prf-mac-not-prf': {
    look: 'You have only one query, so one answer must be enough. Look at its length, and at how the construction reaches that length.',
    idea: 'The last byte is not random at all. The construction puts the same value there every time.',
    outline: 'Ask for any input and look at the last byte of the answer. Return 1 if it is 0x00. A random function also gives 0x00 there about once in 256 games, so your program will sometimes be wrong.',
  },
  'prf-ff1-small-domain': {
    look: 'FF1 is a cipher, so every answer can be decrypted again. What does that say about the answers to two different inputs?',
    idea: 'Two different inputs never give the same FF1 output. A random function can repeat an output, and with enough inputs it probably will. This is the birthday problem.',
    outline: 'Send as many different numbers as the budget allows, in one list. Count how many different answers came back. If no answer repeats, return 1. If any answer repeats, return 0.',
  },
  'lr-ecb': {
    look: 'ECB encrypts each 16-byte block on its own. What happens to two equal blocks inside one message?',
    idea: 'Equal plaintext blocks give equal ciphertext blocks, and different blocks give different ones. Choose your two messages so that this shows which one was encrypted.',
    outline: 'Make M0 from two equal blocks and M1 from two different blocks. Split the ciphertext and compare its two blocks. If they are equal, M0 was encrypted, so return 0. Otherwise return 1.',
  },
  'ror-xor-chain': {
    look: 'Each C_i is E_K(M_i) XORed with the block before it, and you can see that block too.',
    idea: 'C_i ⊕ C_{i−1} = E_K(M_i). You can remove the chaining yourself, and what is left is plain ECB.',
    outline: 'Encrypt a message of two equal blocks and split the answer into C0, C1 and C2. Return 1 if C1 ⊕ C0 equals C2 ⊕ C1.',
  },
  'ror-cbc-chained-iv': {
    look: 'Before you choose your second message, you have already seen the block that will be its IV. Which block is it?',
    idea: 'The cipher’s input is the message block XOR the IV. Because you know the next IV, you can choose a message that gives the cipher the same input as last time.',
    outline: 'Encrypt one block M1 and split the answer into C0 and C1. The cipher’s input was M1 ⊕ C0, and the next IV is C1. Choose M2 so that M2 ⊕ C1 equals M1 ⊕ C0. Return 1 if the second answer is C1 again.',
  },
  'cr-md-public-perm': {
    look: 'Write out H for a message of two blocks, A ‖ B. Which parts can you compute yourself?',
    idea: 'H(A ‖ B) = π(π(A) ⊕ B), and π is public. You can change A, and then choose a new B that repairs the change.',
    outline: 'Pick A, B and a different first block A′. Get π(A) and π(A′) from oracle.pi, and choose B′ so that π(A′) ⊕ B′ equals π(A) ⊕ B. Return A ‖ B and A′ ‖ B′.',
  },
  'cr-md-fixed-point': {
    look: 'The card gives one special value: h(0ᵇ ‖ 0ⁿ) = 0ⁿ. Compare it with the starting value v0.',
    idea: 'The chain starts at 0ⁿ, and a block of zeros leaves it there. Nothing in the hash records how long the message was.',
    outline: 'Take two messages made only of zero bytes, with different numbers of 16-byte blocks. Check with oracle.hash that their hashes are equal, and return them.',
  },
  'cr-cipher-as-hash': {
    look: 'In h(x ‖ v) = E_x(v), nothing is secret. You choose the key x yourself, and you can also decrypt.',
    idea: 'For any output y and any key, some v encrypts to y. You find it by decrypting y under that key.',
    outline: 'Compute y = E_x(v) for any x and v. Pick a different key x′ and decrypt y under it to get v′. Return x ‖ v and x′ ‖ v′.',
  },
  'cr-dm-des': {
    look: 'DES has a symmetry that AES does not have. Ask oracle.des for some key and block, then flip every bit of both and ask again. Compare the two answers.',
    idea: 'Flipping every bit of the key and of the block flips every bit of the DES output. The v in “⊕ v” is flipped too, and the two flips cancel.',
    outline: 'Take any 16-byte input x ‖ v, and make a second one with complement(). Check with oracle.hash that both give the same value, and return them.',
  },
  'ror-dcm-v1': {
    look: 'x0 is the same for every message under one key. Which offset does the first block of each message use?',
    idea: 'The first block of every message uses the same offset, x1. So two messages that start with the same block also get the same first ciphertext block.',
    outline: 'Encrypt two messages that start with the same block, for example one block of zeros and then two blocks of zeros. Return 1 if both answers start with the same 16 bytes.',
  },
  'ror-dcm-v2': {
    look: 'SEQ and SPI are public, so you know how the two headers differ. Follow that difference from y0 to y1.',
    idea: 'f is linear: f(a ⊕ c) = f(a) ⊕ f(c). If the headers change y0 by XORing c, they change y1 by XORing f(c), and oracle.mulT gives you f(c). With the card’s sequence numbers, the addition acts like XOR only some of the time, so this does not win every game.',
    outline: 'Use the card’s two sequence numbers and its c. Encrypt P1 under the first number, and P1 ⊕ f(c) under the second. When the cipher’s input is the same both times, the first ciphertext blocks differ by exactly f(c). Return 1 if they do. Expect to win about five games in eight.',
  },
  'aes-ecb': {
    look: 'AES-ECB encrypts every 16-byte block on its own, with the same key. What does that mean for two equal blocks?',
    idea: 'In the real world, equal blocks in give equal blocks out. In the random world, two blocks are almost never equal.',
    outline: 'Send one message made of two equal 16-byte blocks. Split the answer into two blocks. Return 1 if they are equal, and 0 if they are not.',
  },
  'toy-ecb': {
    look: 'The same secret permutation is applied to every block of your message. What does that mean for two equal blocks?',
    idea: 'In the real world, equal blocks always give equal answers. In the random world, two answers agree about once in 16.',
    outline: 'Send a list of equal block values. Return 1 if all the answers are equal. The more equal blocks you send, the rarer an accidental match becomes.',
  },
  'leaked-bit': {
    look: 'The key is combined with 254 before the XOR. Write 254 in binary.',
    idea: '254 is 11111110, so the lowest bit of the masked key is always 0. The lowest bit of your message comes out unchanged.',
    outline: 'Send one byte and check whether the lowest bit of the answer equals the lowest bit you sent. A random byte agrees half of the time, so ask several times, and return 1 only if it agrees every time.',
  },
};

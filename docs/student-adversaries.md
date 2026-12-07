# Write your own adversary

[Open the Hidden Bit student workspace](https://systemslibrarian.github.io/crypto-lab-hidden-bit/#student-adversary).

This worksheet connects a security-game definition, a short attack program, and a probability calculation. You will query an oracle, guess which world produced its answers, and compare repeated experiments with your mathematical prediction.

The first release accepts JavaScript. It includes three encryption games, a starter program that guesses blindly, and public worked answers. It does not require a student account or send results to a grading service.

## Learning goals

By the end of the exercise, you should be able to:

- identify what an adversary can query and observe in a stated game;
- write a program that tests a property whose probability differs between two worlds;
- derive the program's success probability and normalized advantage;
- explain sampling variation and the limits of an experimental result.

## The game contract

Each trial samples fresh secret state and a fair hidden bit $b$. If $b=1$, the oracle performs the selected real encryption. If $b=0$, each query receives fresh, independent uniform output of the same length and block alphabet.

The secret state and hidden bit remain fixed across all queries within that trial. The next trial starts with new secret state, a new bit, and fresh adversary state. Your program returns a guess $b'$. A completed trial is a win exactly when $b'=b$.

| Exercise | Accepted message | Real world | Random world |
| --- | --- | --- | --- |
| AES-ECB | 16–128 bytes, in multiples of 16 | AES-128 ECB encrypts each 16-byte block under the trial's secret key, with no padding | Fresh uniform bytes, exactly as many as the input |
| Toy ECB | 1–16 values, each from 0 to 15 | A fresh secret permutation of all 16 possible 4-bit values is applied separately to each block | Fresh independent uniform 4-bit values, one per input block |
| Leaked-bit toy | Exactly one byte, from 0 to 255 | $C=M\oplus(K\mathbin{\&}254)$ for a fresh secret byte $K$; the least significant plaintext bit survives | One fresh uniform byte |

For toy ECB, each array element encodes one 4-bit block. The byte or array representation does not turn it into an 8-bit block. Both worlds return values from 0 to 15.

Each trial permits at most **8 oracle queries** and **2 seconds** of execution. A run contains at most **1,000 trials**. Invalid inputs, invalid returned guesses, code errors, and timeouts are reported separately; they are not counted as cryptographic wins or losses.

This is a **real-encryption-versus-uniform-output** game. The original Hidden Bit IND-CPA exhibit has a different interface: it encrypts a chosen left or right message. Keep the definition beside any result you report.

## Your program

Provide a complete asynchronous function with this signature:

```js
async function attack(oracle) {
  // Return 1 for real encryption, or 0 for random output.
  // This starter guesses without making any oracle queries.
  const coin = crypto.getRandomValues(new Uint8Array(1))[0];
  return coin & 1;
}
```

Call `await oracle.encrypt(message)` with an array or `Uint8Array` satisfying the selected exercise's input rules. It returns a `Uint8Array`. Your function must return the number `0` or `1`.

The oracle interface does not give your program the key, permutation, or hidden bit. Use `crypto.getRandomValues` if your strategy needs its own random choices. Changing the message does not reset the key or create another trial.

For this starter, the guess is independent of the game. Its theoretical success probability is $1/2$, and its normalized advantage is $0$. A finite run will usually differ slightly from those values.

## Student worksheet

### 1. Predict before running

Choose an exercise and describe a property you could test. Identify:

1. the message or messages you will send;
2. the event that makes your program guess “real”;
3. that event's probability in the real world;
4. that event's probability in the random world;
5. the resulting success probability and normalized advantage.

State the number of oracle queries your strategy uses. Predictions belong to a particular program and query budget, not to the exercise name alone.

### 2. Implement and inspect

Write your adversary and run a small number of trials. Check the transcript and errors before running a larger batch. Your return value should follow the same rule as your written prediction.

For ECB, begin by asking whether a relationship between input blocks forces a relationship between output blocks. For the leaked-bit toy, identify which bit the real-world construction preserves.

### 3. Measure and explain

Record the exercise, source code, completed trial count, wins, measured advantage, and uncertainty interval. Then answer:

1. Is the measurement consistent with your prediction?
2. What could explain a difference: a coding error, the wrong game model, or ordinary sampling variation?
3. What changes when you increase the number of trials?
4. What changes if you reverse every guess your program returns?
5. What does this experiment establish about your particular adversary? What remains unestablished about the construction?

Submit the code, probability calculation, and a short explanation together. A high win rate by itself does not explain the attack.

## Reading the measurements

Let $N$ be the number of completed trials and $W$ the number of correct guesses. The measured win rate is

$$
\widehat p=\frac{W}{N}.
$$

The workspace uses the **signed normalized advantage estimate**

$$
\widehat{\operatorname{Adv}}=2\widehat p-1.
$$

An estimate near zero is consistent with chance-level guessing. An estimate of one means every completed guess was correct. A negative estimate means more guesses were wrong than right; a small negative value may be ordinary sampling noise. Reversing every guess reverses the sign of the estimate.

Some courses call $p-1/2$ the advantage. That convention is half the normalized value used here. State your convention when comparing results.

The Wilson 95% interval describes sampling uncertainty in the win rate; transforming its endpoints by $x\mapsto2x-1$ gives the displayed advantage interval. It does not establish the security of a construction. More trials usually narrow the interval, but no feasible classroom sample can resolve an event as rare as $2^{-128}$.

Use a trial count chosen before the run and complete it without errors when comparing a prediction with the measurement. A batch stops at its first error. Its completed counts are raw descriptive debugging output, not a confidence-interval or evidence claim. An abort that depends on observed data can select a biased set of completed trials. The same caution applies to deliberately stopping a run after a favorable result.

## Instructor notes and worked answers — public

These solutions are openly available. The page places them behind a disclosure for teaching convenience; this document contains them directly. They are not protected answer keys.

### AES-ECB: repeated blocks

Use two identical blocks, such as 32 zero bytes, and compare the two ciphertext blocks:

```js
async function attack(oracle) {
  const message = new Uint8Array(32);
  const ciphertext = await oracle.encrypt(message);
  for (let i = 0; i < 16; i++) {
    if (ciphertext[i] !== ciphertext[i + 16]) return 0;
  }
  return 1;
}
```

ECB applies the same permutation to each block under the same key. Two identical plaintext blocks therefore produce identical ciphertext blocks in the real world. Two independent uniform $n$-bit blocks match with probability $2^{-n}$ in the random world.

For this one-query strategy,

$$
\Pr[b'=1\mid b=1]=1,
\qquad
\Pr[b'=1\mid b=0]=2^{-n}.
$$

Because the hidden bit is fair,

$$
p=\tfrac12\cdot1+\tfrac12(1-2^{-n})=1-2^{-(n+1)},
\qquad
\operatorname{Adv}=1-2^{-n}.
$$

AES has 128-bit blocks, so $p=1-2^{-129}$ and normalized advantage $1-2^{-128}$. The attack will almost certainly win every trial in a classroom run. That observation does not make its theoretical error probability zero.

The formula describes this two-block comparison program. The interface also accepts other aligned message lengths; another strategy needs its own analysis.

### Toy ECB: observable accidental matches

The same idea works on two equal 4-bit blocks:

```js
async function attack(oracle) {
  const ciphertext = await oracle.encrypt(new Uint8Array([0, 0]));
  return ciphertext[0] === ciphertext[1] ? 1 : 0;
}
```

Here $n=4$, so the random-world match probability is $1/16$. The attack loses only when the world is random and its two blocks accidentally match:

$$
\Pr[\text{loss}]=\tfrac12\cdot\tfrac1{16}=\tfrac1{32},
\qquad
p=\frac{31}{32}=0.96875,
\qquad
\operatorname{Adv}=\frac{15}{16}=0.9375.
$$

In 1,000 trials, the expected number of losses is $1000/32=31.25$. A particular run need not produce that exact count. This toy makes the same calculation experimentally visible without changing AES's block size or claiming that the toy is AES.

### Leaked-bit toy: one query

Test whether the ciphertext retains the least significant bit of the chosen message:

```js
async function attack(oracle) {
  const message = new Uint8Array([0]);
  const ciphertext = await oracle.encrypt(message);
  return (ciphertext[0] & 1) === (message[0] & 1) ? 1 : 0;
}
```

The real construction clears the mask's low bit before XOR, so the test passes with probability one. A uniform random output byte matches the chosen low bit with probability $1/2$. Thus,

$$
p=\tfrac12\cdot1+\tfrac12\cdot\tfrac12=\tfrac34,
\qquad
\operatorname{Adv}=\tfrac12.
$$

The expected number of losses in 1,000 trials is 250. These figures apply to this **one-query** program. The game permits more queries, and its fixed mask also creates relations across responses. An improved strategy must include that extra power in its calculation.

### Discussion and common mistakes

- **Resampling the key on every query changes the game.** The stated construction retains it throughout a trial.
- **A ciphertext-looking output is not a security argument.** The attack tests a specific event with two different probabilities.
- **A 100% sample is not a zero-error theorem.** Compare the full AES and toy-ECB calculations.
- **The random world uses the same output alphabet.** Toy outputs have 4-bit values in both worlds, so checking for a value above 15 is not a legitimate signal.
- **A reference attack's formula does not grade arbitrary code.** Check its queries and return rule before comparing results.
- **A weak adversary does not establish a strong construction.** The blind starter can remain near chance even against all three deliberately vulnerable exercises.

## Classroom and execution boundaries

The workspace isolates the student's oracle access from the game's secret state and applies input, query, time, and trial-count limits. Its purpose is to make the stated experiment reproducible and inspectable. It is not a secure examination environment, a production cryptographic service, or a general-purpose hostile-code sandbox. A person controlling the browser can inspect or modify the page.

No account, class roster, protected solution store, or grade submission is part of this release. Instructors can collect the source code and explanation through their existing course system. Public worked answers should be planned into the assignment rather than treated as hidden.

## Sources

- NIST, [SP 800-38A: Recommendation for Block Cipher Modes of Operation](https://csrc.nist.gov/pubs/sp/800/38/a/final), §6.1, defines ECB block processing.
- NIST, [FIPS 197: Advanced Encryption Standard](https://csrc.nist.gov/pubs/fips/197/final), specifies AES and its 128-bit block size.
- The toy constructions and probability calculations above are defined and derived in this worksheet. They are teaching examples, not claims about the security of an unspecified deployed system.

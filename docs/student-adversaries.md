# Challenge: write your own adversary

[Open the Hidden Bit Challenge](https://systemslibrarian.github.io/crypto-lab-hidden-bit/#challenge).

This worksheet connects a security-game definition, a short attack program, and a probability calculation. The exercise is **real-vs-random-string (`IND$-CPA`)**: query an oracle, guess whether its answers are real ciphertexts or fresh uniform random strings, and compare a preset batch with your mathematical prediction.

The workspace accepts Python and includes these three original encryption exercises plus fifteen lecture-note exercises. This worksheet develops the original three; [Lecture-note exercises](lecture-exercises.md) gives the other contracts. Starters have no attack logic, worked answers are public, and completed experiments can be downloaded as JSON. There is no account, grade submission or instructor exercise-authoring form.

## Learning goals

By the end of the exercise, you should be able to:

- identify what an adversary can query and observe in a stated game;
- write a program that tests a property whose probability differs between two worlds;
- derive the program's success probability and normalized advantage;
- explain sampling variation and the limits of an experimental result.

## The game contract

Each trial samples fresh secret state and a fair hidden bit $b$. If $b=1$, the oracle performs the selected real encryption. If $b=0$, each query receives fresh, independent uniform output of the same length and block alphabet.

The secret state and hidden bit remain fixed across all queries within that trial. The next trial starts with new secret state, a new bit, and a fresh Python namespace inside the isolated worker. Your program returns a guess $b'$. A completed trial is a win exactly when $b'=b$. The host records the result only after that guess has been committed; the student program does not receive the post-game reveal.

| Exercise | Accepted message | Real world | Random world |
| --- | --- | --- | --- |
| AES-ECB | 16–128 bytes, in multiples of 16 | AES-128 ECB encrypts each 16-byte block under the trial's secret key, with no padding | Fresh uniform bytes, exactly as many as the input |
| Toy ECB | 1–16 values, each from 0 to 15 | A fresh secret permutation of all 16 possible 4-bit values is applied separately to each block | Fresh independent uniform 4-bit values, one per input block |
| Leaked-bit toy | Exactly one byte, from 0 to 255 | $C=M\oplus(K\mathbin{\&}254)$ for a fresh secret byte $K$; the least significant plaintext bit survives | One fresh uniform byte |

For toy ECB, each array element encodes one 4-bit block. The byte or array representation does not turn it into an 8-bit block. Both worlds return values from 0 to 15.

Each trial permits at most **8 oracle queries** and has a **4-second Python runtime limit**. Choose **10–1,000 trials** before a batch; the default is 200. **Step one** runs one diagnostic game without a batch estimate. Invalid inputs, invalid returned guesses, code errors, timeouts, and cancellation invalidate the whole preset batch, as described under rule (b) below. The ledger keeps their counts separate from wins and losses.

In this **real-vs-random-string (`IND$-CPA`)** contract, the random world samples a new string independently for every query, including a repeated message. It does not cache a random answer for each input. The original Hidden Bit IND-CPA exhibit has a different interface: its bit selects a chosen left or right message, and both worlds return real ciphertexts. Keep the exact oracle contract beside any result you report.

## Your program

Provide a complete synchronous Python function with this signature:

```python
import secrets

def adversary(oracle) -> int:
    # Return 1 for real encryption, or 0 for random output.
    # This starter guesses without making any oracle queries.
    return secrets.randbelow(2)
```

Call `oracle.encrypt(message)` with bytes or a list of integers satisfying the selected exercise’s input rules. It returns bytes after the actual parent-side oracle finishes. Your function must return `0` or `1`. The quick reference describes `hex`, `bytes`, `xor`, `blocks`, `concat`, `equal`, `complement` and `fill`.

The oracle interface does not give your program the key, permutation, or hidden bit. Use Python’s `secrets` module if your strategy needs its own random choices. Changing the message does not reset the key or create another trial.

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

Write your adversary and use **Step one** to inspect its committed guess and oracle transcript. Correct input or code errors before choosing the size of a batch. Your return value should follow the same rule as your written prediction. Each new game compiles your source into a fresh namespace; variables defined by that source begin again.

For ECB, begin by asking whether a relationship between input blocks forces a relationship between output blocks. For the leaked-bit toy, identify which bit the real-world construction preserves.

### 3. Measure and explain

Record the exercise, source code, requested and completed trial counts, wins, failures or stops, measured advantage, uncertainty interval, per-world table, and same-code batch history. Then answer:

1. Is the measurement consistent with your prediction?
2. What could explain a difference: a coding error, the wrong game model, or ordinary sampling variation?
3. What changes when you increase the number of trials?
4. What changes if you reverse every guess your program returns?
5. What does this experiment establish about your particular adversary? What remains unestablished about the construction?

Use **Export experiment JSON** after a completed batch or a completed single game. The download contains the source code, selected exercise and settings, trial counts, session batch counts for that same code and construction, the last completed transcript, and any eligible statistics. A single-game download has no batch statistics. Editing the code or settings retires the result and disables its export.

Submit that record with your probability calculation and a short explanation. Explain any failed or stopped attempts as well. The export describes the latest completed run and the number of earlier attempts; it is not a full archive of every earlier transcript or result. A high win rate by itself does not explain the attack.

## Fixed batches and failures: rule (b)

**Rule (b): any error, timeout, invalid input or returned guess, or cancellation invalidates the whole preset batch.** The run stops at its first failed game. Completed games and their wins remain visible as diagnostic counts; the page does not report a success-rate estimate, advantage estimate, or confidence interval for that incomplete batch. A caught invalid oracle call still fails the game. A failed game is never silently dropped or treated as a cryptographic loss.

When a run has ended, its accounting satisfies:

$$
\text{attempted}=\text{completed}+\text{errors}+\text{interrupted}.
$$

During a run, one attempted game may still be in progress. Stopping a run records that unfinished game as interrupted; it does not convert the completed prefix into the requested experiment.

### Why the rule matters: an abstaining program

Consider this program for the leaked-bit exercise:

```python
def adversary(oracle) -> int:
    c = oracle.encrypt(bytes([0]))
    if (c[0] & 1) == 0:
        raise ValueError('I abstain')
    return 0
```

Every real-world response has low bit zero, so this program refuses to answer in every real game. It answers only when a random-world byte has low bit one. Every completed guess is then correct. Reporting wins divided by just those completed games would manufacture a 100% result by excluding precisely the observations on which the program abstains.

Choose a preset batch of **1,000 games**. The regression fixture deliberately schedules 20 completed random-world games followed by an abstention. The correct displayed ledger is **21 attempted, 20 completed, 20 wins, and 1 error**, followed by **no batch estimate**. If those 20 selected wins were incorrectly treated as a complete sample, their Wilson success interval would have lower endpoint

$$
\frac{20}{20+1.959963984540054^2}\approx0.839>0.75.
$$

That apparently strong interval would describe a selected subset. The fixture is a deterministic checker test, not a random sample used to support an attack prediction. Replacing the thrown error with an invalid query, even inside `try`/`catch`, or with an infinite loop must invalidate the same batch. A student can repair the program and run a new experiment; the failed attempt stays in its session history.

## Reading the measurements

For a **complete preset batch**, let $N$ be the number of trials and $W$ the number of correct guesses. The measured win rate is

$$
\widehat p=\frac{W}{N}.
$$

The workspace uses the **signed normalized advantage estimate**

$$
\widehat{\operatorname{Adv}}=2\widehat p-1.
$$

An estimate near zero is close to the blind-guess baseline for this program. An estimate of one means every guess in this completed batch was correct. A negative estimate means more guesses were wrong than right; a small negative value may be ordinary sampling noise. For the same recorded games, reversing every guess reverses the sign of the estimate. The page does not take the absolute value.

Some courses call $p-1/2$ the advantage. That convention is half the normalized value used here. State your convention when comparing results.

The Wilson 95% interval describes sampling uncertainty in the win rate; transforming its endpoints by $x\mapsto2x-1$ gives the displayed advantage interval. It does not establish the security of a construction. More trials usually narrow the interval, but no feasible classroom sample can resolve an event as rare as $2^{-128}$.

### Read each world separately

Let $n_{b,g}$ count completed games with hidden bit $b$ and guess $g$:

| Actual world | Guess 0 | Guess 1 | Denominator |
| --- | ---: | ---: | ---: |
| Bit 1: real ciphertext | $n_{1,0}$ | $n_{1,1}$ | $N_1=n_{1,0}+n_{1,1}$ |
| Bit 0: uniform random strings | $n_{0,0}$ | $n_{0,1}$ | $N_0=n_{0,0}+n_{0,1}$ |

The correct-guess count is $W=n_{1,1}+n_{0,0}$. The displayed conditional rates and their **signed conditional gap** are

$$
\widehat q_1=\frac{n_{1,1}}{N_1},\qquad
\widehat q_0=\frac{n_{0,1}}{N_0},\qquad
\widehat\Delta=\widehat q_1-\widehat q_0.
$$

Each rate uses its own displayed denominator. With a fair hidden bit, the population identity is $2p-1=q_1-q_0$. A finite batch need not contain equally many games from each world, so its two sample estimates can differ. For example, an always-one guesser in a batch with 13 real games and 7 random games has $\widehat p=13/20$, signed normalized advantage $0.3$, and conditional gap $1-1=0$. The table makes that distinction visible.

The gap needs at least one sampled game in each world; a missing denominator is shown explicitly. The page retains raw counts for debugging an incomplete run but suppresses its conditional estimates. The displayed Wilson interval belongs to the normalized win-rate statistic, not to this difference of two conditional rates.

### Repeated batches and selection

The session records **attempted, completed, failed, and stopped batches** keyed by the exact source text and selected construction. Changing the trial count or prediction does not reset that history. Editing away and returning to the same source and construction restores its counts; Step one is excluded from them.

After a second attempt, the page warns about selecting a favorable rerun. A nominal 95% interval for one preselected batch does not account for searching across many runs, choosing the best result, or stopping when the result looks favorable. Report all batch attempts and decide the trial count before running.

The history belongs to the current page session. Reloading clears it, and even a whitespace or comment change creates a different exact source text. It is a visible teaching aid, not a durable record of all experiments a person has performed or a verification of independent authorship.

## Instructor notes and worked answers — public

These solutions are openly available. The page places them behind a disclosure for teaching convenience; this document contains them directly. They are not protected answer keys.

### AES-ECB: repeated blocks

Use two identical blocks, such as 32 zero bytes, and compare the two ciphertext blocks:

```python
def adversary(oracle) -> int:
    ciphertext = oracle.encrypt(bytes(32))
    return 1 if ciphertext[:16] == ciphertext[16:32] else 0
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

```python
def adversary(oracle) -> int:
    ciphertext = oracle.encrypt(bytes([0, 0]))
    return 1 if ciphertext[0] == ciphertext[1] else 0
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

```python
def adversary(oracle) -> int:
    message = bytes([0])
    ciphertext = oracle.encrypt(message)
    return 1 if (ciphertext[0] & 1) == (message[0] & 1) else 0
```

The real construction clears the mask's low bit before XOR, so the test passes with probability one. A uniform random output byte matches the chosen low bit with probability $1/2$. Thus,

$$
p=\tfrac12\cdot1+\tfrac12\cdot\tfrac12=\tfrac34,
\qquad
\operatorname{Adv}=\tfrac12.
$$

The expected number of losses in 1,000 trials is 250. These figures apply to this **one-query** program. The game permits more queries, and its fixed mask also creates relations across responses. An improved strategy must include that extra power in its calculation.

### Leaked-bit toy: two queries using the fixed mask

The one-query success of $3/4$ is not an upper bound for an adversary allowed more queries. Write $S=K\mathbin{\&}254$. The real world uses the same mask for both responses, so

$$
C_1\oplus C_2=(M_1\oplus S)\oplus(M_2\oplus S)=M_1\oplus M_2.
$$

Test that full-byte relation:

```python
def adversary(oracle) -> int:
    first = oracle.encrypt(bytes([0]))
    second = oracle.encrypt(bytes([255]))
    return 1 if (first[0] ^ second[0]) == 255 else 0
```

The relation always holds in the real world. In the random world, two independent uniform bytes have a uniform XOR, so it equals the chosen value with probability $1/256$. This particular two-query strategy therefore has

$$
p=\frac12+\frac12\left(1-\frac1{256}\right)
 =1-2^{-9}=\frac{511}{512},\qquad
\operatorname{Adv}=1-2^{-8}=\frac{255}{256}.
$$

This calculation uses the fixed mask within one game. Resampling the real key between queries would describe a different construction.

### Leaked-bit toy: eight low-bit checks

The page's extended worked attack uses the full eight-query budget:

```python
def adversary(oracle) -> int:
    all_low_bits_zero = True
    for _ in range(8):
        c = oracle.encrypt(bytes([0]))
        if (c[0] & 1) != 0:
            all_low_bits_zero = False
    return 1 if all_low_bits_zero else 0
```

All eight low bits are zero in the real world. In the random world, the eight independent low bits are all zero with probability $(1/2)^8=1/256$. Thus this different strategy has the same $p=511/512$ and normalized advantage $255/256$ as the two-query XOR test above.

These are predictions for two specified programs, not optimal bounds. The one-query reference remains $p=3/4$, advantage $1/2$. Compare the observable event and the query count before comparing the numbers.

### Discussion and common mistakes

- **Resampling the key on every query changes the game.** The stated construction retains it throughout a trial.
- **A ciphertext-looking output is not a security argument.** The attack tests a specific event with two different probabilities.
- **A 100% sample is not a zero-error theorem.** Compare the full AES and toy-ECB calculations.
- **The random world uses the same output alphabet.** Toy outputs have 4-bit values in both worlds, so checking for a value above 15 is not a legitimate signal.
- **A reference attack's formula does not grade arbitrary code.** Check its queries and return rule before comparing results.
- **A weak adversary does not establish a strong construction.** The blind starter can remain near chance even against all three deliberately vulnerable exercises.

## Classroom and execution boundaries

This is a **practice workspace**. Public worked answers and post-game reveals are teaching aids; a local result does not verify independent authorship or provide private assessment. No account, class roster, protected solution store, or grade submission is part of this release. Instructors can collect the JSON, mathematical reasoning, and explanation through their existing course system.

The host owns the challenger, key, permutation and hidden bit. Python runs in a worker inside an opaque-origin iframe with `sandbox="allow-scripts"` and no `allow-same-origin`. Each game compiles the program into a fresh namespace. The same worker is reused after successful games to avoid restarting CPython, and an error, timeout or cancellation terminates it. The next run starts a clean worker. The student transport carries public oracle requests and replies; it does not expose the post-game world, key or scoring capabilities.

The frame’s Content Security Policy disables network connections. Its one inline script is the same on every load, because the session token is a `data-session` attribute on `<html>`, so the policy allows that script by its SHA-256 hash and needs neither `'unsafe-inline'` nor `'unsafe-eval'`. A page with a strict policy of its own can allow the runner by the same hash, `PYTHON_SANDBOX_SCRIPT_HASH`. Python browser tests exercise both its worker fetch wrapper and the underlying browser fetch and check that no external request leaves. The retained JavaScript runtime tests also exercise fetch, importScripts and WebSocket. See the [Python runtime](../src/student/python/runtime.ts), [sandbox policy](../src/student/python/sandbox.ts) and [browser tests](../e2e/python-runtime.spec.ts).

These execution controls support the stated classroom experiment. A person controlling the browser can still inspect or modify the host page; the page is not an authenticity check for a submitted result. Plan public solutions into the assignment and assess the student's explanation alongside their code and measurements.

## Shared implementation and current scope

The editor, run controller, accounting, transcript rendering, and runtime have one canonical implementation in this repository. The **root** `crypto-lab-hidden-bit` package exports `crypto-lab-hidden-bit/experiments` and `crypto-lab-hidden-bit/experiments/style.css`; Hidden Bit supplies its eighteen exercise adapters to that workspace. See [Shared student workspace package](shared-package.md) for the interface, source-package installation, and version pinning.

This reuse does not add an instructor authoring interface to the page. Besides AES-ECB, toy 4-bit ECB and the one-byte exposed-bit construction, the menu holds fifteen lecture-note exercises (H1–H15), adapted from V. T. Hoang, CIS 5371 lecture notes (FSU). They include public worked answers behind Show solution; their contracts, measurements and limits are in [Lecture-note exercises](lecture-exercises.md).

## Sources

- NIST, [SP 800-38A: Recommendation for Block Cipher Modes of Operation](https://csrc.nist.gov/pubs/sp/800/38/a/final), §6.1, defines ECB block processing.
- NIST, [FIPS 197: Advanced Encryption Standard](https://csrc.nist.gov/pubs/fips/197/final), specifies AES and its 128-bit block size.
- The toy constructions and probability calculations above are defined and derived in this worksheet. They are teaching examples, not claims about the security of an unspecified deployed system.

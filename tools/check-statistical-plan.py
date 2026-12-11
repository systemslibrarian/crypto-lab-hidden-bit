"""Reproduce the fixed Hidden Bit regression plan using only Python's stdlib.

No production code, observations, random sampling, or external packages are read.
Run: python -B tools/check-statistical-plan.py docs/evidence/statistical-plan.json
Prevents: unreliable random acceptance and undocumented model/threshold changes.
Reads: no product code, observations or external files; constants are derived below.

The exact discrete binomial model is evaluated at 90 decimal digits. A second
implementation using log-gamma floating-point summation checks each probability.
"""

import json
import math
import sys
from decimal import Decimal, localcontext
from pathlib import Path


def pmf(n, k, p):
    return Decimal(math.comb(n, k)) * p ** k * (1 - p) ** (n - k)


def probability_between(n, p, low, high):
    """Sum the finite binomial distribution on an inclusive integer interval."""
    if low > high:
        return Decimal(0)
    current = pmf(n, low, p)
    result = current
    for k in range(low, high):
        current *= Decimal(n - k) * p / (Decimal(k + 1) * (1 - p))
        result += current
    return result


def rejection_probability(n, p, low, high):
    # Sum the rejected tails directly; do not subtract a near-one CDF.
    return probability_between(n, p, 0, low - 1) + probability_between(n, p, high + 1, n)


def log_gamma_rejection(n, p, low, high):
    p = float(p)
    return math.fsum(
        math.exp(math.lgamma(n + 1) - math.lgamma(k + 1) - math.lgamma(n - k + 1)
                 + k * math.log(p) + (n - k) * math.log1p(-p))
        for k in range(n + 1) if k < low or k > high
    )


def birthday(domain, queries=2000):
    no_collision = Decimal(1)
    for i in range(1, queries):
        no_collision *= 1 - Decimal(i) / domain
    return 1 - no_collision


def event(n, p, low, high, model):
    exact = rejection_probability(n, p, low, high)
    alternate = log_gamma_rejection(n, p, low, high)
    relative = abs(float(exact) - alternate) / float(exact) if exact else 0
    if relative > 1e-9:
        raise AssertionError(f"Independent summations disagree: {relative}")
    return {"trials": n, "minimumWins": low, "maximumWins": high,
            "modelSuccessProbability": str(p), "model": model,
            "falseRejectionProbability": float(exact), "falseRejectionDecimal": str(exact),
            "independentLogGammaProbability": alternate, "relativeDifference": relative}


def weighted_family(events, counts, near_certain_trials):
    terms = []
    total = Decimal(0)
    comparisons = 0
    for name, count in counts.items():
        contribution = Decimal(events[name]["falseRejectionDecimal"]) * count
        total += contribution
        comparisons += count
        terms.append({"event": name, "comparisons": count, "unionContribution": float(contribution)})
    # Eight other distinguishing references are exact or near-certain. Bound
    # every one by the weakest stated success bound, H4's 1-2^-65. This is
    # deliberately conservative even when a unit gate tolerates several losses.
    near_comparisons = len(near_certain_trials)
    near_bound = sum(Decimal(n) for n in near_certain_trials) * Decimal(2) ** -65
    comparisons += near_comparisons
    total += near_bound
    terms.append({"event": "eight other reference attacks", "comparisons": near_comparisons,
                  "unionContribution": float(near_bound),
                  "bound": "Sum of N*2^-65, using the weakest stated per-game bound for all eight"})
    return {"distinguishingComparisons": comparisons, "terms": terms,
            "conditionalFamilyFalseRejectionBound": float(total), "boundDecimal": str(total)}


def main():
    with localcontext() as ctx:
        ctx.prec = 90
        p6 = (1 + birthday(Decimal(1_000_000))) / 2
        p6_sound = (1 + birthday(Decimal(10) ** 15)) / 2
        p15_lower = Decimal(5) / 8 - Decimal(2) ** -129
        p5 = 1 - Decimal(2) ** -9
        events = {
            "h6_reference_browser_kit": event(600, p6, 525, 588, "Exact birthday model; q=2000, domain=10^6"),
            "h6_reference_unit": event(900, p6, 795, 884, "Same exact birthday model; retain strict advantage tolerance +/-0.1"),
            "h15_reference": event(3000, p15_lower, 1726, 3000, "Supremum lower-tail error at the stated lower success bound; no upper rejection"),
            "h5_reference": event(400, p5, 391, 400, "Real world always succeeds; random last byte equals zero with probability1/256"),
            "null600": event(600, Decimal(1) / 2, 226, 374, "Independent fair guessing or oracle-independent constant bit; strict |advantage|<0.25"),
            "sound600": event(600, Decimal(1) / 2, 226, 374, "Ideal/pseudorandom sound-control approximation; this is not an unconditional AES/HMAC theorem"),
            "h6_sound500": event(500, p6_sound, 188, 312, "Ideal FF1 PRP versus random function on10^15; exact residual birthday effect"),
            "h15_sound3000": event(3000, Decimal(1) / 2, 1276, 1724, "Sound control with strict |advantage|<0.15 by integer count; ideal/pseudorandom approximation"),
        }
        browser_counts = {"h6_reference_browser_kit": 2, "h15_reference": 2, "h5_reference": 2,
                          "null600": 22, "sound600": 18, "h6_sound500": 2, "h15_sound3000": 2}
        unit_counts = {"h6_reference_unit": 1, "h15_reference": 1, "h5_reference": 1,
                       "null600": 11, "sound600": 9, "h6_sound500": 1, "h15_sound3000": 1}
        kit_counts = {"h6_reference_browser_kit": 1, "h15_reference": 1, "h5_reference": 1,
                      "null600": 11, "sound600": 9, "h6_sound500": 1, "h15_sound3000": 1}
        families = {
            "browser": weighted_family(events, browser_counts, [200] * 16),
            "typescriptUnit": weighted_family(events, unit_counts, [400] * 8),
            "pythonKit": weighted_family(events, kit_counts, [200] * 8),
            "pythonCli": weighted_family(events, {
                "h6_reference_browser_kit": 1, "h15_reference": 1,
                "h5_reference": 1,
            }, [200] * 8),
        }
        total = sum(Decimal(row["boundDecimal"]) for row in families.values())
        if total >= Decimal("0.000001"):
            raise AssertionError("Predeclared family budget exceeded")
        power = {
            "h6ReferenceAcceptsNullAttack": float(probability_between(600, Decimal(1) / 2, 525, 588)),
            "h15ReferenceAcceptsNullAttack": float(probability_between(3000, Decimal(1) / 2, 1726, 3000)),
            "h15CommonSoundGateAcceptsWeakLowerBound": float(probability_between(600, p15_lower, 226, 374)),
            "h15SoundGateAcceptsWeakLowerBound": float(probability_between(3000, p15_lower, 1276, 1724)),
        }
        old = {
            "h6UnitN400": event(400, p6, 353, 392, "Previous strict +/-0.1 unit tolerance"),
            "h5KitN200": event(200, p5, 198, 200, "Previous four-standard-error kit limit; normal approximation is poor near p=1"),
            "h6KitN40": event(40, p6, 31, 40, "Previous four-standard-error kit limit"),
            "h15KitN600": event(600, p15_lower, 328, 600, "Previous one-sided four-standard-error kit limit"),
            "nullKitN40": event(40, Decimal(1) / 2, 8, 32, "Previous strict four-standard-error null limit"),
            "nullKitN200": event(200, Decimal(1) / 2, 72, 128, "Previous strict four-standard-error null limit"),
            "nullKitN600": event(600, Decimal(1) / 2, 252, 348, "Previous strict four-standard-error null limit"),
        }
        result = {
            "schema": "hidden-bit-predeclared-statistical-plan/v1",
            "calculation": "90-digit Decimal finite binomial sums, checked independently against log-gamma summation; Python standard library only",
            "scope": "143 distinguishing decisions:66 browser,33 TypeScript unit,33 Python kit,11 actual CLI references; functional and cryptographic vector gates remain separate",
            "qualification": "Conditional sampling-risk calculation for independent Bernoulli trials under the listed model. Sound AES/HMAC/Feistel/CBC controls use an ideal or pseudorandom comparison model. This is not a proof of their cryptographic security or an unconditional theorem about implementation behavior.",
            "rules": ["Counts and integer boundaries are fixed before observing data", "No failed random batch is retried to obtain a pass", "No optional stopping or data-dependent sample extension", "Student-facing Wilson intervals remain95%; interval arithmetic is checked independently and interval containment is not the regression gate", "H15 browser reference and sound control each use exactly three1000-trial batches with one aggregate acceptance decision; every displayed batch is checked"],
            "events": events, "families": families,
            "combinedConditionalFamilyFalseRejectionBound": float(total),
            "combinedBoundDecimal": str(total), "familyBudget": 1e-6,
            "powerDiagnostics": power,
            "oldPlanDiagnostics": old,
        }
        output = json.dumps(result, indent=2) + "\n"
        if len(sys.argv) > 1:
            Path(sys.argv[1]).write_text(output)
        else:
            print(output, end="")


if __name__ == "__main__":
    main()

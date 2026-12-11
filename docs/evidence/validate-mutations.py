#!/usr/bin/env python3
"""Read captured mutation receipts and logs after both stages have finished.

This performs no build, test, browser launch, or source write. It verifies the
actual recorded owner/cause and hash chain. Existing verdict receipts contain a
short excerpt; the report states that limitation instead of inventing full logs.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ANSI = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1b\\))")
HEADLINE = re.compile(r"^\s*\d+\)\s+(.+?)(?:\s*[─-]{3,})?\s*$", re.M)
ASSERTION = re.compile(r"^\s*(?:AssertionError\b[^\r\n]*|(?:Error:\s*)?expect\([^\r\n]*\)\.[^\r\n]+)", re.M)
INFRA = re.compile(
    r"error TS\d+|Build failed|Transform failed|Could not resolve|"
    r"Test timeout|TimeoutError|Timeout .* exceeded while running \"beforeAll\"|"
    r"webServer.*(?:did not start|exited|failed)|Process from config\.webServer|"
    r"ERR_CONNECTION_(?:REFUSED|CLOSED|RESET)|ECONNRESET|EPIPE|"
    r"page crashed|TargetClosedError|Target closed|Target (?:page, context or browser|page/context/browser).*closed|"
    r"browser.*(?:disconnected|has been closed)|browserType\.launch:|Executable doesn't exist",
    re.I,
)
SHA = re.compile(r"^[0-9a-f]{64}$")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def clean(text):
    return ANSI.sub("", text or "")


def require(condition, description):
    if not condition:
        raise ValueError(description)


def read_json(file):
    return json.loads(file.read_text())


def validate_bundle(bundle, label):
    require(isinstance(bundle, dict), f"{label}: missing bundle record")
    files = bundle.get("files")
    require(isinstance(files, dict) and files, f"{label}: no asset hashes")
    require(any(re.fullmatch(r"index-[^.]+\.js", name) for name in files), f"{label}: no production entry")
    require(all(isinstance(value, str) and SHA.fullmatch(value) for value in files.values()), f"{label}: malformed asset hash")
    # The driver writes Object.fromEntries of sorted filenames. These asset
    # names are ASCII, so compact JSON reproduces its JSON.stringify bytes.
    require(list(files) == sorted(files), f"{label}: asset order differs from the driver")
    serialized = json.dumps(files, ensure_ascii=False, separators=(",", ":")).encode()
    require(digest(serialized) == bundle.get("digest"), f"{label}: aggregate digest does not match recorded assets")
    return bundle["digest"]


def validate_hashes(row, sources, source_hash_at_commit, expected_mutated_hashes, label):
    for file, values in sources.items():
        require(isinstance(values, dict), f"{label}: missing source hash record for {file}")
        require(all(isinstance(values.get(stage), str) and SHA.fullmatch(values[stage]) for stage in ["before", "mutated", "restored"]), f"{label}: malformed source hash for {file}")
        require(values["before"] == source_hash_at_commit(file), f"{label}: source baseline differs from the committed clean source: {file}")
        require(values["mutated"] != values["before"], f"{label}: no source mutation: {file}")
        require(values["mutated"] == expected_mutated_hashes[file], f"{label}: mutated source hash differs from the exact committed patch: {file}")
        require(values["restored"] == values["before"], f"{label}: source was not restored: {file}")
    bundles = row.get("bundleHashes", {})
    b = {stage: validate_bundle(bundles.get(stage), f"{label} {stage}") for stage in ["baseline", "mutated", "restored"]}
    require(b["mutated"] != b["baseline"], f"{label}: production bundle did not change")
    require(b["restored"] == b["baseline"], f"{label}: production bundle was not restored")
    return b["baseline"]


def assertion_from(text, label):
    require(not INFRA.search(text), f"{label}: captured infrastructure/crash/timeout diagnostic")
    match = ASSERTION.search(text)
    require(match is not None, f"{label}: captured failure does not contain an assertion message")
    return match.group(0).strip()


def verdict_segments(log):
    starts = list(re.finditer(r"^MUTATION ([a-z0-9-]+)\s+marker=([^\s]+)\s*$", log, re.M))
    segments = {}
    for index, match in enumerate(starts):
        require(match[1] not in segments, f"duplicate verdict log section: {match[1]}")
        end = starts[index + 1].start() if index + 1 < len(starts) else len(log)
        segments[match[1]] = log[match.start():end]
    return segments


def apply_verdict_patch(source, patch, label):
    """Verdict driver uses split(find).join(replace): global and literal."""
    needle, replacement = patch["find"], patch["replace"]
    expected = patch.get("occurrences", 1)
    require(isinstance(needle, str) and needle and isinstance(replacement, str), f"{label}: invalid patch strings")
    require(type(expected) is int and expected >= 1, f"{label}: invalid required occurrence count")
    require(source.count(needle) == expected, f"{label}: committed verdict patch anchor count differs")
    return source.replace(needle, replacement)


def apply_challenger_patch(source, patch, label):
    """Challenger uses String.replace(string, string), with no captures."""
    needle, replacement = patch["find"], patch["replace"]
    require(isinstance(needle, str) and needle and isinstance(replacement, str), f"{label}: invalid patch strings")
    require(source.count(needle) == 1, f"{label}: committed patch anchor is not unique")
    index = source.index(needle)
    before, after = source[:index], source[index + len(needle):]
    tokens = {"$": "$", "&": needle, "`": before, "'": after}
    expanded = re.sub(r"\$(\$|&|`|')", lambda match: tokens[match[1]], replacement)
    return before + expanded + after


def check_package_change(before, after, label):
    old, new = json.loads(before), json.loads(after)
    old_script = old.get("scripts", {}).pop("test:mutations", None)
    new_script = new.get("scripts", {}).pop("test:mutations", None)
    require(old_script == "node mutations/run.mjs", f"{label}: unexpected original mutation script")
    require(new_script == "node mutations/check-classification.mjs && " + old_script, f"{label}: package change is not the approved parser prefix")
    require(old == new, f"{label}: package metadata, dependencies, or another script changed")


def check_workflow_change(before, after, label):
    """Allow only retained evidence paths and nondecreasing existing timeouts."""
    old, new = before.decode(), after.decode()
    single = "          path: test-results/challenger-mutations.json\n"
    retained = "          path: |\n            test-results/challenger-mutations.json\n            mutation-results/verdict-mutations.json\n"
    if single in old and retained in new:
        require(old.count(single) == 1 and new.count(retained) == 1, f"{label}: evidence upload change is not the approved retained path")
        new = new.replace(retained, single, 1)
    timeout = re.compile(r"^([ \t]*timeout-minutes:[ \t]*)([0-9]+)([ \t]*(?:#.*)?)$", re.M)
    old_timeouts = [int(match[2]) for match in timeout.finditer(old)]
    new_timeouts = [int(match[2]) for match in timeout.finditer(new)]
    require(len(old_timeouts) == len(new_timeouts) and all(b >= a for a, b in zip(old_timeouts, new_timeouts)), f"{label}: workflow timeout was removed, added, or reduced")
    normalize = lambda text: timeout.sub(lambda match: match[1] + "<approved-timeout>" + match[3], text)
    require(normalize(old) == normalize(new), f"{label}: workflow jobs, gates, needs, conditions, or commands changed")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--verdict-commit", required=True)
    parser.add_argument("--challenger-commit", required=True)
    parser.add_argument("--final-commit", required=True)
    parser.add_argument("--verdict-receipt", type=Path, required=True)
    parser.add_argument("--verdict-log", type=Path, required=True)
    parser.add_argument("--challenger-receipt", type=Path, required=True)
    parser.add_argument("--challenger-log", type=Path, required=True)
    parser.add_argument("--earlier-challenger-receipt", type=Path)
    parser.add_argument("--earlier-challenger-log", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    stages = {"verdict": args.verdict_commit, "challenger": args.challenger_commit}
    for label, commit in {**stages, "final": args.final_commit}.items():
        require(re.fullmatch(r"[0-9a-f]{40}", commit), f"{label}: expected a full Git commit ID")
    require(bool(args.earlier_challenger_receipt) == bool(args.earlier_challenger_log), "supply both earlier-attempt files, or neither")
    cache = {}

    def committed(file, commit):
        require(not Path(file).is_absolute() and ".." not in Path(file).parts, "invalid committed source path")
        key = (commit, file)
        if key not in cache:
            cache[key] = subprocess.check_output(["git", "show", f"{commit}:{file}"], cwd=args.repo)
        return cache[key]

    def source_hash_for_stage(file, stage):
        raw = committed(file, stages[stage])
        require(raw == committed(file, args.final_commit), f"{stage}: recorded source differs from final source: {file}")
        return digest(raw)

    registry_files = {"verdict": "mutations/registry.json", "challenger": "mutations/challenger-registry.json"}
    registries = {}
    changes_by_stage = {}
    for stage, file in registry_files.items():
        raw = committed(file, stages[stage])
        require(raw == committed(file, args.final_commit), f"{stage}: its actual registry differs from the final registry")
        registries[stage] = json.loads(raw)["mutations"]
        # Exhaust the entire Git diff: an omitted root asset/configuration file
        # must not slip through a hand-picked list of production directories.
        changed = subprocess.check_output(["git", "diff", "--name-only", stages[stage], args.final_commit, "--"], cwd=args.repo, text=True).splitlines()
        changes_by_stage[stage] = changed
        for path in changed:
            if path.startswith("docs/") or path.startswith("mutations/") or path == ".gitignore":
                continue
            if path == "package.json":
                check_package_change(committed(path, stages[stage]), committed(path, args.final_commit), stage)
            elif path == ".github/workflows/deploy.yml":
                check_workflow_change(committed(path, stages[stage]), committed(path, args.final_commit), stage)
            else:
                require(False, f"{stage}: non-approved changed file since that stage: {path}")
    verdict_registry = registries["verdict"]
    challenger_registry = registries["challenger"]
    require(len(verdict_registry) == 62 and len(challenger_registry) == 20, "expected exactly 62 verdict and 20 challenger cases")
    vreceipt = read_json(args.verdict_receipt)
    creceipt = read_json(args.challenger_receipt)
    vlog = clean(args.verdict_log.read_text())
    clog = clean(args.challenger_log.read_text())
    vsegments = verdict_segments(vlog)
    failures = []
    observations = []
    baselines = set()
    for name, receipt, registry in [("verdict", vreceipt, verdict_registry), ("challenger", creceipt, challenger_registry)]:
        expected_ids = [entry["id"] for entry in registry]
        require(receipt.get("cleanCommit") == stages[name], f"{name}: receipt belongs to a different clean commit")
        require(receipt.get("selected") == expected_ids, f"{name}: selected case list differs from the complete committed registry")
        require(receipt.get("allKilled") is True, f"{name}: driver did not claim a completed successful stage")
        rows = receipt.get("records", [])
        actual_ids = [row.get("entry", {}).get("id") if name == "verdict" else row.get("id") for row in rows]
        require(actual_ids == expected_ids, f"{name}: missing, duplicate, reordered, or extra records")
        for entry, row in zip(registry, rows):
            label = f"{name}/{entry['id']}"
            try:
                expected_mutated = {}
                patches = [entry] if name == "verdict" else entry["patches"]
                for patch in patches:
                    file = patch["file"]
                    source = expected_mutated.get(file, committed(file, stages[name]).decode())
                    apply_patch = apply_verdict_patch if name == "verdict" else apply_challenger_patch
                    expected_mutated[file] = apply_patch(source, patch, label)
                expected_mutated_hashes = {file: digest(source.encode()) for file, source in expected_mutated.items()}
                require(row.get("baselinePassed") is True and row.get("restoredPassed") is True, f"{label}: passing baseline/restoration is absent")
                if name == "verdict":
                    require(row.get("entry") == entry, f"{label}: concrete patch/owner differs from committed registry")
                    require(row.get("verdict") == "KILLED" and row.get("notKill") is None, f"{label}: driver did not count an owning kill")
                    baseline = clean(row.get("baseline"))
                    require(entry["grep"] in baseline and entry["spec"] in baseline and re.search(r"\b1 passed\b", baseline), f"{label}: captured baseline is not the passing owner")
                    body = clean(row.get("failure"))
                    text = clean(row.get("mutatedOutput")) or body
                    titles = [match[1].strip() for match in HEADLINE.finditer(text)]
                    require(len(titles) == 1 and entry["grep"] in titles[0] and f"{entry['spec']}:" in titles[0], f"{label}: wrong or ambiguous failing owner")
                    proc = row.get("mutatedProcess", {})
                    require(not proc.get("signal") and not proc.get("errorCode"), f"{label}: test child terminated or did not complete")
                    assertion = assertion_from(text, label)
                    segment = vsegments.get(entry["id"], "")
                    require(segment, f"{label}: no captured log section")
                    require(body in segment and baseline in segment, f"{label}: receipt failure/baseline is absent from its captured log section")
                    require(f">>> {entry['id']}: KILLED by its own assertion." in segment, f"{label}: captured log does not record a kill")
                    require(f"--- restored: {entry['spec']} --grep \"{entry['grep']}\"" in segment, f"{label}: captured log does not identify the same restored owner")
                    require(not INFRA.search(segment), f"{label}: captured stage log contains an infrastructure failure")
                    sources = {entry["file"]: row.get("sourceHashes")}
                    coverage = "complete-mutant-output" if row.get("mutatedOutput") else "captured-failure-excerpt"
                else:
                    require(row.get("owner") == entry["owner"] and row.get("patches") == entry["patches"], f"{label}: owner/patch differs from committed registry")
                    require(row.get("mutantBuilt") is True and row.get("killed") is True and row.get("retries") == 0, f"{label}: missing build/kill or unexpected retries")
                    assertion = assertion_from(clean(row.get("assertionFailure")), label)
                    sources = row.get("sourceHashes", {})
                    require(set(sources) == {patch["file"] for patch in entry["patches"]}, f"{label}: source hash file set differs from patch")
                    require(len(re.findall(rf"^Challenger mutation: {re.escape(entry['id'])}$", clog, re.M)) == 1, f"{label}: missing or duplicate log start")
                    require(len(re.findall(rf"^Killed {re.escape(entry['id'])}; exact source restored; owning assertion green\.$", clog, re.M)) == 1, f"{label}: missing or duplicate successful log finish")
                    coverage = "structured-owning-assertion-messages"
                baselines.add(validate_hashes(row, sources, lambda file: source_hash_for_stage(file, name), expected_mutated_hashes, label))
                observations.append({"stage": name, "cleanCommit": stages[name], "id": entry["id"], "capturedAssertion": assertion, "failureCoverage": coverage, "recordedSourceMatchesFinal": True, "verified": True})
            except (ValueError, KeyError, TypeError) as error:
                failures.append({"stage": name, "id": entry["id"], "reason": str(error)})
    require(set(vsegments) == {entry["id"] for entry in verdict_registry}, "captured verdict log scope differs from the complete registry")
    require(re.search(r"^62/62 killed\.$", vlog, re.M), "captured verdict log has no complete 62/62 summary")
    require(re.search(r"^20/20 challenger mutations killed\.", clog, re.M), "captured challenger log has no complete 20/20 summary")
    require(not INFRA.search(clog), "captured final challenger log contains an infrastructure/crash/timeout diagnostic")
    require(len(baselines) == 1, "recorded clean production bundle differs between cases/stages")
    inputs = [args.verdict_receipt, args.verdict_log, args.challenger_receipt, args.challenger_log]
    earlier = None
    if args.earlier_challenger_receipt:
        prior = read_json(args.earlier_challenger_receipt)
        original_challenger = json.loads(committed(registry_files["challenger"], stages["verdict"]))["mutations"]
        prior_selected = [entry["id"] for entry in original_challenger]
        prior_rows = prior.get("records", [])
        require(prior.get("cleanCommit") == stages["verdict"], "the retained earlier challenger attempt has a different actual clean commit")
        require(prior.get("selected") == prior_selected, "the retained earlier attempt does not select its actual committed registry")
        require([row.get("id") for row in prior_rows] == prior_selected[:len(prior_rows)] and len(prior_rows) <= len(prior_selected), "the retained earlier attempt is not a prefix of its actual registry")
        require(prior.get("allKilled") is False, "the retained earlier challenger attempt is not the failed/incomplete attempt")
        require(args.earlier_challenger_receipt.resolve() != args.challenger_receipt.resolve(), "the earlier attempt must remain a separate receipt")
        require(args.earlier_challenger_log.resolve() != args.challenger_log.resolve(), "the earlier attempt must remain a separate log")
        inputs += [args.earlier_challenger_receipt, args.earlier_challenger_log]
        earlier = {"receipt": str(args.earlier_challenger_receipt), "log": str(args.earlier_challenger_log),
            "cleanCommit": prior.get("cleanCommit"), "allKilled": prior.get("allKilled"),
            "recordedCases": len(prior_rows),
            "recordedKilledAndRestored": sum(row.get("killed") is True and row.get("restoredPassed") is True for row in prior_rows),
            "recordedUnfinishedIds": [row.get("id") for row in prior_rows if not (row.get("killed") is True and row.get("restoredPassed") is True)],
            "notCountedTowardFinalAcceptance": True}
    report = {
        "scope": {"verdict": 62, "challenger": 20, "total": 82},
        "stageCommits": stages,
        "finalCommit": args.final_commit,
        "exhaustiveChangedPathsByStage": changes_by_stage,
        "eachStageRegistryAndApplicationSourceMatchesFinal": True,
        "earlierFailedAttempt": earlier,
        "method": "Read and independently validate captured machine-generated receipts/logs against committed registry/source; no experiment rerun.",
        "inputSha256": {str(file): digest(file.read_bytes()) for file in inputs},
        "validatorSha256": digest(Path(__file__).read_bytes()),
        "allRecordedOwnersHaveProvenAssertions": len(observations) == 82 and not failures,
        "limitations": ["The two stages may have different actual clean commits. Each receipt stays intact and is compared to its own committed registry/source and final source; no earlier incomplete challenger records are merged into the full challenger stage.", "An older verdict receipt supplies only its captured first 28 failure lines. An accepted excerpt proves the recorded owning assertion and excludes infrastructure diagnostics in those captured lines/log section; it does not certify omitted output. The strengthened driver retains complete mutant output."],
        "observations": observations,
        "failures": failures,
    }
    text = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.write_text(text)
    else:
        print(text, end="")
    return 0 if report["allRecordedOwnersHaveProvenAssertions"] else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, KeyError, TypeError, OSError, subprocess.CalledProcessError) as error:
        print(json.dumps({"allRecordedOwnersHaveProvenAssertions": False, "failure": str(error)}, indent=2), file=sys.stderr)
        sys.exit(1)

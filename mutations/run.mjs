#!/usr/bin/env node
/**
 * §4.1c mutation driver.
 *
 * Every rendered verdict in this lab has a mutation that forces it false. A
 * mutation counts as a KILL only when ALL THREE of these hold:
 *
 *   1. the UNMUTATED baseline PASSED in the same run — recorded, not assumed;
 *   2. the failure is that verdict's OWN assertion, not a build error, a blank
 *      page, a timeout, or the whole suite going red;
 *   3. the run used a server serving THE MUTATED CODE.
 *
 * (3) is why every run below sets CI=1. playwright.config.ts uses
 * `reuseExistingServer: !process.env.CI`, so CI=1 forces a fresh
 * `npm run build && npm run preview` on this lab's own pinned port (4667,
 * recorded in crypto-lab/tools/playwright-ports.json). A reused server — or a
 * port shared with another lab — would answer from an unmutated checkout and
 * turn a real kill into a survivor, or answer for a different lab entirely and
 * turn a survivor into a false kill.
 *
 * Usage:
 *   node mutations/run.mjs             # every mutation
 *   node mutations/run.mjs <id> [...]  # named mutations only
 *   node mutations/run.mjs --list
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REGISTRY = JSON.parse(readFileSync(join(ROOT, 'mutations', 'registry.json'), 'utf8'));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const cleanCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();

function bundleHashes() {
  const scripts = readdirSync(join(ROOT, 'dist/assets')).filter((file) => file.endsWith('.js'));
  if (!scripts.some((file) => /^index-[^.]+\.js$/.test(file))) throw new Error('Expected index-<hash>.js production entry.');
  // The built page is part of the bundle too: a claim written in index.html changes no script.
  const paths = Object.fromEntries([...scripts.map((file) => [file, join(ROOT, 'dist/assets', file)]), ['index.html', join(ROOT, 'dist/index.html')]]);
  const hashes = Object.fromEntries(Object.keys(paths).sort().map((file) => [file, sha256(readFileSync(paths[file]))]));
  return { digest: sha256(JSON.stringify(hashes)), files: hashes };
}

/** Failure shapes that are NOT a kill, however red they look. */
const NOT_A_KILL = [
  { pattern: /error TS\d+|Build failed|Transform failed|Could not resolve/i, label: 'build error' },
  { pattern: /Timeout .* exceeded while running "beforeAll"|webServer.*did not start/i, label: 'server never started' },
  { pattern: /net::ERR_CONNECTION_(?:REFUSED|CLOSED|RESET)|ECONNRESET|EPIPE/i, label: 'connection failure' },
  { pattern: /page crashed|TargetClosedError|Target closed|Target (?:page, context or browser|page\/context\/browser).*closed|browser.*(?:disconnected|has been closed)|browserType\.launch:|Executable doesn't exist/i, label: 'browser or page crash/closure' },
  { pattern: /Process from config\.webServer|webServer.*(?:exited|failed)/i, label: 'server process failure' },
  { pattern: /Test timeout|TimeoutError/i, label: 'test or interaction timeout' },
];

function run(command, args, env = {}) {
  try {
    const stdout = execFileSync(command, args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
      maxBuffer: 64 * 1024 * 1024,
    });
    return { ok: true, output: stdout };
  } catch (error) {
    return { ok: false, output: `${error.stdout ?? ''}${error.stderr ?? ''}`, signal: error.signal ?? null, errorCode: error.code ?? null };
  }
}

function playwright(spec, grep) {
  return run('npx', ['playwright', 'test', spec, '--grep', grep, '--reporter=list', '--retries=0'], {
    CI: '1',
  });
}

function applyMutation(entry) {
  const path = join(ROOT, entry.file);
  const original = readFileSync(path, 'utf8');
  const expected = entry.occurrences ?? 1;
  const seen = original.split(entry.find).length - 1;
  if (seen !== expected) {
    throw new Error(
      `mutation "${entry.id}": expected ${expected} occurrence(s) of its find string in ${entry.file}, found ${seen}. ` +
        'The source moved; update mutations/registry.json rather than loosening the match.',
    );
  }
  writeFileSync(path, original.split(entry.find).join(entry.replace));
  return () => writeFileSync(path, original);
}

function classify(output) {
  for (const { pattern, label } of NOT_A_KILL) {
    if (pattern.test(output)) return label;
  }
  return null;
}

function failingTests(output) {
  // The trailing rule is OPTIONAL. Playwright pads a short failure headline out
  // to the terminal width with box-drawing dashes and leaves a long one bare,
  // so requiring them silently dropped every failure whose test title happened
  // to be long — and a dropped failure is reported as "wrong assertion", which
  // reads as a defect in the mutation rather than in this parser.
  return [...output.matchAll(/^\s*\d+\)\s+(.+?)(?:\s*[─-]{3,})?\s*$/gm)].map((match) => match[1].trim());
}

function assertionHeading(output) {
  // Require the failure's assertion message, not an expect() call quoted in a
  // source-code frame. A custom Playwright expect message prints its matcher on
  // the next line (for example, `expect(locator).toContainText(...) failed`).
  const start = output.search(/^\s*\d+\)\s/m);
  if (start === -1) return null;
  return output.slice(start).match(/^\s*(?:AssertionError\b[^\r\n]*|(?:Error:\s*)?expect\([^\r\n]*\)\.[^\r\n]+)/m)?.[0].trim() ?? null;
}

function excerpt(output, grep) {
  const lines = output.split('\n');
  const start = lines.findIndex((line) => /^\s*\d+\)\s/.test(line));
  if (start === -1) return output.trim().split('\n').slice(-25).join('\n');
  return lines.slice(start, start + 28).join('\n');
}

const args = process.argv.slice(2);
if (args.includes('--list')) {
  for (const entry of REGISTRY.mutations) {
    console.log(`${entry.id.padEnd(34)} marker=${entry.marker.padEnd(16)} ${entry.spec}`);
  }
  process.exit(0);
}

const selected = args.length > 0
  ? REGISTRY.mutations.filter((entry) => args.includes(entry.id) || args.includes(entry.marker))
  : REGISTRY.mutations;

if (selected.length === 0) {
  console.error(`No mutation matched ${args.join(', ')}. Try --list.`);
  process.exit(2);
}

const results = [];
function writeEvidence() {
  const receipt = JSON.stringify({
    schemaVersion: 2, generatedAt: new Date().toISOString(), cleanCommit,
    selected: selected.map((entry) => entry.id),
    allKilled: results.length === selected.length && results.every((row) => row.verdict === 'KILLED' && row.restoredPassed),
    records: results,
  }, null, 2) + '\n';
  // Keep the historical path, plus a copy outside Playwright's cleared output.
  // Serialize once so both locations contain the same recorded observation.
  for (const directory of ['mutation-results', 'test-results']) {
    mkdirSync(join(ROOT, directory), { recursive: true });
    writeFileSync(join(ROOT, directory, 'verdict-mutations.json'), receipt);
  }
}
// A new attempt must not leave a previous durable allKilled receipt in place.
writeEvidence();
for (const entry of selected) {
  console.log(`\n${'='.repeat(78)}\nMUTATION ${entry.id}   marker=${entry.marker}\n${'='.repeat(78)}`);

  // 1. BASELINE, unmutated, same command, same run.
  console.log(`--- baseline: ${entry.spec} --grep "${entry.grep}"`);
  const baseline = playwright(entry.spec, entry.grep);
  const baselineTail = baseline.output.trim().split('\n').slice(-6).join('\n');
  console.log(baselineTail);
  if (!baseline.ok) {
    results.push({ entry, verdict: 'NO BASELINE', baseline: baselineTail, failure: null, notKill: null });
    console.log(`\n>>> ${entry.id}: NOT A KILL — the unmutated baseline did not pass.`);
    continue;
  }
  const sourcePath = join(ROOT, entry.file);
  const sourceBefore = sha256(readFileSync(sourcePath));
  const baselineBundle = bundleHashes();

  // 2. MUTATE and rerun exactly the same command.
  const restore = applyMutation(entry);
  let mutated;
  let mutatedBundle;
  let restored;
  let restoredBundle;
  const sourceMutated = sha256(readFileSync(sourcePath));
  try {
    console.log(`--- mutated: ${entry.file}`);
    mutated = playwright(entry.spec, entry.grep);
    mutatedBundle = bundleHashes();
  } finally {
    restore();
    if (sha256(readFileSync(sourcePath)) !== sourceBefore) throw new Error(`${entry.id}: source restoration hash mismatch.`);
    console.log(`--- restored: ${entry.spec} --grep "${entry.grep}"`);
    restored = playwright(entry.spec, entry.grep);
    restoredBundle = bundleHashes();
  }
  const evidence = {
    entry, baseline: baselineTail, baselinePassed: true,
    sourceHashes: { before: sourceBefore, mutated: sourceMutated, restored: sha256(readFileSync(sourcePath)) },
    bundleHashes: { baseline: baselineBundle, mutated: mutatedBundle, restored: restoredBundle },
    restoredPassed: restored.ok,
    // Preserve the complete captured failure, including harness/crash messages
    // outside the short display excerpt, for independent post-validation.
    mutatedOutput: stripVTControlCharacters(mutated.output),
    mutatedProcess: { signal: mutated.signal ?? null, errorCode: mutated.errorCode ?? null },
  };
  if (!restored.ok || restoredBundle.digest !== baselineBundle.digest || mutatedBundle.digest === baselineBundle.digest) {
    results.push({ ...evidence, verdict: 'NOT A KILL (build change or restoration failed)', failure: restored.output.slice(-6000), notKill: 'bundle/restoration' });
    writeEvidence();
    continue;
  }

  if (mutated.ok) {
    results.push({ ...evidence, verdict: 'SURVIVED', failure: null, notKill: null });
    writeEvidence();
    console.log(`\n>>> ${entry.id}: SURVIVED — the verdict did not branch on the mutated value.`);
    continue;
  }

  const output = evidence.mutatedOutput;
  const notKill = mutated.signal || mutated.errorCode ? 'test process terminated or could not complete' : classify(output);
  const failed = failingTests(output);
  const body = excerpt(output, entry.grep);
  console.log(body);

  if (notKill) {
    results.push({ ...evidence, verdict: `NOT A KILL (${notKill})`, failure: body, notKill });
    writeEvidence();
    console.log(`\n>>> ${entry.id}: NOT A KILL — ${notKill}.`);
    continue;
  }
  if (failed.length !== 1 || !failed[0].includes(entry.grep) || !failed[0].includes(`${entry.spec}:`)) {
    results.push({ ...evidence, verdict: 'NOT A KILL (wrong assertion)', failure: body, notKill: 'wrong assertion' });
    writeEvidence();
    console.log(`\n>>> ${entry.id}: NOT A KILL — failed tests were ${failed.join('; ')}, not the marker's own.`);
    continue;
  }
  const assertion = assertionHeading(output);
  if (!assertion) {
    results.push({ ...evidence, verdict: 'NOT A KILL (no owning assertion)', failure: body, notKill: 'no owning assertion' });
    writeEvidence();
    console.log(`\n>>> ${entry.id}: NOT A KILL — the owning failure has no assertion message.`);
    continue;
  }
  results.push({ ...evidence, verdict: 'KILLED', failure: body, assertionFailure: assertion, notKill: null });
  writeEvidence();
  console.log(`\n>>> ${entry.id}: KILLED by its own assertion.`);
}

console.log(`\n${'='.repeat(78)}\nSUMMARY\n${'='.repeat(78)}`);
for (const { entry, verdict } of results) {
  console.log(`${verdict.padEnd(30)} ${entry.marker.padEnd(16)} ${entry.id}`);
}
const bad = results.filter((result) => result.verdict !== 'KILLED');
writeEvidence();
console.log(`\n${results.length - bad.length}/${results.length} killed.`);
process.exit(bad.length === 0 ? 0 : 1);

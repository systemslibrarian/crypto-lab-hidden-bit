#!/usr/bin/env node
/**
 * §4.1c challenger gate. A changed label or an arbitrary red command is not a
 * kill: each concrete fault must build, fail its own named assertion, restore
 * the exact original source, and pass that same assertion again. Every case
 * records a fresh passing baseline and the actual assertion failure text.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const registry = JSON.parse(readFileSync(join(root, 'mutations/challenger-registry.json'), 'utf8'));
const args = process.argv.slice(2);
if (args.includes('--list')) {
  for (const entry of registry.mutations) console.log(`${entry.id}: ${entry.owner.kind} — ${entry.owner.title}`);
  process.exit(0);
}
const ids = args.filter((argument) => !argument.startsWith('--'));
const selected = registry.mutations.filter((entry) =>
  (!ids.length || ids.includes(entry.id)) &&
  (!args.includes('--unit') || entry.owner.kind === 'unit') &&
  (!args.includes('--browser') || entry.owner.kind === 'browser'));
if (!selected.length || ids.some((id) => !registry.mutations.some((entry) => entry.id === id))) {
  throw new Error('No matching challenger mutations, or an unknown mutation id. Use --list.');
}
const scratch = mkdtempSync(join(tmpdir(), 'hidden-bit-challenger-'));
const evidencePath = join(root, 'test-results/challenger-mutations.json');
const records = [];
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const cleanCommit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();

function bundleHashes() {
  const files = readdirSync(join(root, 'dist/assets')).filter((file) => file.endsWith('.js')).sort();
  if (!files.some((file) => /^index-[^.]+\.js$/.test(file))) throw new Error('Expected index-<hash>.js production entry.');
  const hashes = Object.fromEntries(files.map((file) => [file, sha256(readFileSync(join(root, 'dist/assets', file)))]));
  return { digest: sha256(JSON.stringify(hashes)), files: hashes };
}

function run(command, commandArgs, extra = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    encoding: 'utf8',
    // Fresh browser startup may use 120s and the longest current owner allows 360s.
    // Give the structured report time to finish; timeouts remain NOT A KILL.
    timeout: command === 'npx' && commandArgs[0] === 'playwright' ? 600_000 : 180_000,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, CI: '1', ...extra },
  });
  return {
    status: result.status,
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
    error: result.error?.message,
    signal: result.signal,
  };
}

function requireBuild(label) {
  const result = run('npm', ['run', 'build']);
  if (result.status !== 0 || result.error || result.signal) throw new Error(`${label}: build failed; not a mutation kill.\n${result.output}`);
}

function ownAssertions(report, owner) {
  if (owner.kind === 'unit') {
    return (report.testResults ?? []).flatMap((file) => file.assertionResults ?? [])
      .filter((test) => test.title === owner.title)
      .map((test) => ({ status: test.status, messages: test.failureMessages ?? [] }));
  }
  const rows = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      if (spec.title !== owner.title) continue;
      for (const test of spec.tests ?? []) {
        for (const result of test.results ?? []) {
          const errors = result.errors?.length ? result.errors : result.error ? [result.error] : [];
          rows.push({ status: result.status, messages: errors.map((error) => error.message ?? error.stack ?? String(error)) });
        }
      }
    }
    for (const nested of suite.suites ?? []) walk(nested);
  };
  for (const suite of report.suites ?? []) walk(suite);
  return rows;
}

function owning(entry, stage) {
  const reportPath = join(scratch, `${entry.id}-${stage}.json`);
  const escapedTitle = entry.owner.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const result = entry.owner.kind === 'unit'
    ? run('npx', ['vitest', 'run', entry.owner.file, '-t', escapedTitle, '--reporter=json', `--outputFile=${reportPath}`])
    : run('npx', ['playwright', 'test', entry.owner.file, '--grep', escapedTitle, '--retries=0', '--reporter=json'], {
      PLAYWRIGHT_JSON_OUTPUT_NAME: reportPath,
    });
  if (!existsSync(reportPath)) throw new Error(`${entry.id} ${stage}: test produced no structured report.\n${result.output}`);
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  const assertions = ownAssertions(report, entry.owner);
  if (assertions.length !== 1) throw new Error(`${entry.id} ${stage}: expected exactly one owning assertion, found ${assertions.length}.`);
  return { ...result, assertion: assertions[0], harnessErrors: report.errors ?? [] };
}

function requirePass(result, label) {
  if (result.status !== 0 || result.error || result.signal || result.assertion.status !== 'passed' || result.harnessErrors.length) {
    throw new Error(`${label}: owning assertion did not pass.\n${result.output}\n${result.assertion.messages.join('\n')}`);
  }
}

function assertKilled(result, label) {
  const failure = stripVTControlCharacters(result.assertion.messages.join('\n'));
  const assertionFailure = /^\s*(?:AssertionError\b[^\r\n]*|(?:Error:\s*)?expect\([^\r\n]*\)\.[^\r\n]+)/m.test(failure);
  const infrastructureFailure = /Test timeout|TimeoutError|error TS\d+|Build failed|Transform failed|Could not resolve|ERR_CONNECTION|webServer.*did not start|Process from config\.webServer|page crashed|TargetClosedError|Target closed|Target (?:page, context or browser|page\/context\/browser).*closed|browser.*(?:disconnected|has been closed)|browserType\.launch:|Executable doesn't exist/i.test(failure + stripVTControlCharacters(result.output));
  if (result.status === 0 || result.error || result.signal || result.assertion.status !== 'failed' || !assertionFailure || infrastructureFailure || result.harnessErrors.length) {
    throw new Error(`${label}: fault was not killed by its named assertion.\n${failure}\n${result.output}`);
  }
  return failure;
}

function writeEvidence() {
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(evidencePath, JSON.stringify({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    cleanCommit,
    selected: selected.map((entry) => entry.id),
    allKilled: records.length === selected.length && records.every((record) => record.killed && record.restoredPassed),
    records,
  }, null, 2) + '\n');
}

try {
  for (const entry of selected) {
    console.log(`Challenger mutation: ${entry.id}`);
    const originals = new Map(entry.patches.map((patch) => [patch.file, readFileSync(join(root, patch.file), 'utf8')]));
    const record = {
      id: entry.id,
      description: entry.description,
      owner: entry.owner,
      baselinePassed: false,
      mutantBuilt: false,
      killed: false,
      restoredPassed: false,
      retries: 0,
      freshBrowserServer: entry.owner.kind === 'browser',
      sourceHashes: {},
      bundleHashes: {},
      patches: entry.patches,
      assertionFailure: '',
    };
    records.push(record);
    requireBuild(`${entry.id} baseline`);
    requirePass(owning(entry, 'baseline'), `${entry.id} baseline`);
    record.bundleHashes.baseline = bundleHashes();
    record.baselinePassed = true;
    try {
      for (const patch of entry.patches) {
        const path = join(root, patch.file);
        const source = readFileSync(path, 'utf8');
        if (source.split(patch.find).length !== 2) throw new Error(`${entry.id}: the mutation anchor must occur exactly once in ${patch.file}.`);
        writeFileSync(path, source.replace(patch.find, patch.replace));
      }
      for (const [file, original] of originals) {
        const changed = readFileSync(join(root, file), 'utf8');
        if (changed === original) throw new Error(`${entry.id}: no source change in ${file}.`);
        record.sourceHashes[file] = { before: sha256(original), mutated: sha256(changed) };
      }
      requireBuild(`${entry.id} mutant`);
      record.mutantBuilt = true;
      record.bundleHashes.mutated = bundleHashes();
      if (record.bundleHashes.mutated.digest === record.bundleHashes.baseline.digest) throw new Error(`${entry.id}: mutation did not change the production bundle.`);
      record.assertionFailure = assertKilled(owning(entry, 'mutated'), entry.id);
      record.killed = true;
    } finally {
      for (const [file, original] of originals) {
        writeFileSync(join(root, file), original);
        if (readFileSync(join(root, file), 'utf8') !== original) throw new Error(`${entry.id}: exact source restoration failed.`);
      }
      requireBuild(`${entry.id} restored`);
      record.bundleHashes.restored = bundleHashes();
      if (record.bundleHashes.restored.digest !== record.bundleHashes.baseline.digest) throw new Error(`${entry.id}: restored production bundle differs from baseline.`);
      requirePass(owning(entry, 'restored'), `${entry.id} restored`);
      record.restoredPassed = true;
      for (const [file, original] of originals) {
        if (record.sourceHashes[file]) record.sourceHashes[file].restored = sha256(original);
      }
      writeEvidence();
    }
    console.log(`Killed ${entry.id}; exact source restored; owning assertion green.`);
  }
  writeEvidence();
  console.log(`${records.length}/${selected.length} challenger mutations killed. Evidence: test-results/challenger-mutations.json`);
} finally {
  writeEvidence();
  rmSync(scratch, { recursive: true, force: true });
}

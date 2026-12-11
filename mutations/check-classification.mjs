#!/usr/bin/env node
// Synthetic parser fixtures only. This does not launch a mutation, test runner,
// server or browser. These inputs are not observations from an experiment.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';
import { stripVTControlCharacters } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(process.argv[2] || join(here, 'run.mjs'), 'utf8');
function between(start, end) {
  assert.equal(source.split(start).length, 2, `Unique source boundary: ${start}`);
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(to > from, `Source boundary ${end}`);
  return source.slice(from, to);
}
// Evaluate only the actual pure classifiers, not the driver main body.
const definitions = between('const NOT_A_KILL = [', '\nfunction run(')
  + between('function classify(output)', '\nfunction excerpt(');
const helpers = vm.runInNewContext(`${definitions}\n({classify, failingTests, assertionHeading});`);
const owner = { spec: 'e2e/fixture.spec.ts', grep: 'fixture owner' };
const heading = '  1) e2e/fixture.spec.ts:10:1 › fixture owner\n';
const normal = heading + '\n    Error: expect(locator).toHaveText(expected) failed\n    Expected: "one"\n    Received: "zero"\n    Timeout: 20000ms\n';
const fixtures = [
  { id: 'ordinary-assertion', output: normal, accepted: true },
  { id: 'custom-marker-message', output: heading + '\n    Error: verdict marker "fixture" rendered the wrong text\n\n    expect(locator).toContainText(expected) failed\n', accepted: true },
  { id: 'native-assertion', output: heading + '\n    AssertionError [ERR_ASSERTION]: expected values to be equal\n', accepted: true },
  { id: 'ansi-output', output: '\u001b[31m' + normal + '\u001b[0m', accepted: true },
  { id: 'page-crash', output: heading + '\n    Error: page crashed\n', accepted: false },
  { id: 'bare-target-closed-with-assertion', output: normal + '\nError: Target closed\n', accepted: false },
  { id: 'closed-browser-with-assertion', output: normal + '\nError: Target page, context or browser has been closed\n', accepted: false },
  { id: 'build-error', output: normal + '\nerror TS2345: fixture diagnostic\n', accepted: false },
  { id: 'test-timeout', output: heading + '\n    Test timeout of 60000ms exceeded.\n', accepted: false },
  { id: 'source-frame-is-not-assertion', output: heading + '\n    Error: fixture runtime exception\n    > 10 | expect(received).toBe(expected);\n', accepted: false },
  { id: 'runtime-error-only', output: heading + '\n    ReferenceError: fixture is not defined\n', accepted: false },
  { id: 'wrong-owner', output: normal.replace('fixture owner', 'other owner'), accepted: false },
  { id: 'wrong-spec', output: normal.replace('e2e/fixture.spec.ts', 'e2e/other.spec.ts'), accepted: false },
  { id: 'second-failed-test', output: normal + '\n  2) e2e/fixture.spec.ts:20:1 › unrelated owner\n    Error: fixture runtime exception\n', accepted: false },
  { id: 'no-failure-headline', output: 'Error: expect(received).toBe(expected)', accepted: false },
  { id: 'terminated-child', output: normal, signal: 'SIGTERM', accepted: false },
  { id: 'truncated-child-buffer', output: normal, errorCode: 'ENOBUFS', accepted: false },
];
for (const fixture of fixtures) {
  const text = stripVTControlCharacters(fixture.output);
  const failed = helpers.failingTests(text);
  const accepted = !fixture.signal && !fixture.errorCode && !helpers.classify(text)
    && failed.length === 1 && failed[0].includes(owner.grep) && failed[0].includes(`${owner.spec}:`)
    && !!helpers.assertionHeading(text);
  assert.equal(accepted, fixture.accepted, fixture.id);
}
// The challenger classifier consumes a structured result. Exercise its actual
// function, especially an assertion-shaped error caused by a closed target.
const challengerSource = readFileSync(process.argv[3] || join(here, 'check-challenger.mjs'), 'utf8');
const challengerStart = challengerSource.indexOf('function assertKilled(result, label) {');
const challengerEnd = challengerSource.indexOf('\nfunction writeEvidence()', challengerStart);
assert.ok(challengerStart >= 0 && challengerEnd > challengerStart, 'Actual challenger classifier boundaries');
const assertKilled = vm.runInNewContext(
  challengerSource.slice(challengerStart, challengerEnd) + '\nassertKilled;',
  { stripVTControlCharacters },
);
const challengerFixtures = [
  { id: 'structured-expect', message: 'Error: expect(received).toBe(expected) // Object.is equality', accepted: true },
  { id: 'structured-vitest-assertion', message: 'AssertionError: expected 0 to be 1', accepted: true },
  { id: 'structured-runtime-error-code-frame', message: 'Error: fixture runtime exception\n    > 10 | expect(received).toBe(expected);', accepted: false },
  { id: 'structured-bare-target-closed', message: 'Error: expect(locator).toHaveText(expected) failed\nError: Target closed', accepted: false },
  { id: 'structured-verbose-target-closed', message: 'Error: expect(locator).toHaveText(expected) failed\nError: Target page, context or browser has been closed', accepted: false },
  { id: 'crash-in-full-output', message: 'Error: expect(received).toBe(expected) // Object.is equality', output: 'Error: page crashed', accepted: false },
];
for (const fixture of challengerFixtures) {
  const result = { status: 1, output: fixture.output || '', error: undefined, signal: null,
    assertion: { status: 'failed', messages: [fixture.message] }, harnessErrors: [] };
  if (fixture.accepted) assert.equal(assertKilled(result, fixture.id), fixture.message);
  else assert.throws(() => assertKilled(result, fixture.id), /fault was not killed by its named assertion/, fixture.id);
}
console.log(JSON.stringify({ scope: 'synthetic classification fixtures, not mutation observations',
  verdict: fixtures.length, challenger: challengerFixtures.length, passed: fixtures.length + challengerFixtures.length }, null, 2));

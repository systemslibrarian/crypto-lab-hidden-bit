import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPythonSandboxDocument, PYTHON_SANDBOX_SCRIPT, PYTHON_SANDBOX_SCRIPT_HASH } from './sandbox';

const scriptOf = (html: string): string => /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
const ONE = '00112233445566778899aabbccddeeff';
const TWO = 'ffeeddccbbaa99887766554433221100';

describe('the Python frame', () => {
  it('has the same inline script for every session, and its recorded hash is right', () => {
    const one = createPythonSandboxDocument(ONE);
    const two = createPythonSandboxDocument(TWO);
    expect(one.match(/<script/g)).toHaveLength(1);
    expect(scriptOf(one)).toBe(PYTHON_SANDBOX_SCRIPT);
    expect(scriptOf(two)).toBe(scriptOf(one));
    // A page that embeds the runner lists this hash in its own policy.
    expect(PYTHON_SANDBOX_SCRIPT_HASH).toBe(`sha256-${createHash('sha256').update(scriptOf(one), 'utf8').digest('base64')}`);
  });

  it('carries the session token on <html> and nowhere else', () => {
    const html = createPythonSandboxDocument(ONE);
    expect(html).toContain(`<html data-session="${ONE}">`);
    expect(html.split(ONE)).toHaveLength(2);
    expect(PYTHON_SANDBOX_SCRIPT).toContain('document.documentElement.dataset.session');
    expect(() => createPythonSandboxDocument('"><script>')).toThrow('lowercase hex');
  });

  it('allows its script by hash, never by unsafe-inline or unsafe-eval', () => {
    const html = createPythonSandboxDocument(ONE);
    expect(html).toContain(`script-src '${PYTHON_SANDBOX_SCRIPT_HASH}' 'wasm-unsafe-eval' blob:;`);
    expect(html).not.toMatch(/'unsafe-(?:inline|eval)'/);
    expect(html).toContain("connect-src 'none'");
  });
});

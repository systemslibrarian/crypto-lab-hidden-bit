/** The helper names a Python program sees, in python/labkit/helpers.py's order. */
export const PYTHON_HELPER_NAMES = ['hex', 'bytes', 'xor', 'blocks', 'concat', 'equal', 'complement', 'fill'] as const;

/**
 * Pre-run checks for the mistakes Python students make with an async oracle.
 * They only warn: a program that triggers a warning still runs.
 */
export function lintPythonSource(source: string): string[] {
  const warnings: string[] = [];
  // Drop comments and string literals so text inside them is not read as code.
  const code = source
    .replace(/("""|''')[\s\S]*?\1/g, '""')
    .replace(/(["'])(?:\\.|(?!\1)[^\\\n])*\1/g, '""')
    .replace(/#[^\n]*/g, '');
  const asynchronous = /^\s*async\s+def\s+(?:attack|adversary|forge|recover|predict|build_input)\s*\(/m.test(code);
  if (!/\breturn\b/.test(code)) {
    warnings.push('Your program has no return statement. Your entry function must return the answer required by this exercise; for a distinguishing game, use return 0 or return 1.');
  }
  const calls = [...code.matchAll(/(^|[^\w.])(await\s+)?oracle\.[A-Za-z_]\w*\s*\(/g)];
  if (asynchronous && calls.some((match) => !match[2])) {
    warnings.push('An oracle call is missing await. Write y = await oracle.f(m): without await you get a coroutine, not bytes.');
  }
  if (/\bis\s+(?:not\s+)?(?!None\b|True\b|False\b)[A-Za-z_]/.test(code)) {
    warnings.push('is compares whether two values are the same object, not whether they hold the same bytes. Compare bytes with == (or equal(a, b)).');
  }
  return warnings;
}

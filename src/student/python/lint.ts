/** The helper names a Python program sees, in python/labkit/helpers.py's order. */
export const PYTHON_HELPER_NAMES = ['xor', 'blocks', 'concat', 'equal', 'complement', 'fill'] as const;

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
  if (/^\s*def\s+attack\s*\(/m.test(code) && !/^\s*async\s+def\s+attack\s*\(/m.test(code)) {
    warnings.push('Write async def attack(oracle): with async in front. Oracle calls must be awaited, and await only works inside an async def.');
  }
  if (!/\breturn\b/.test(code)) {
    warnings.push('Your program has no return statement. attack(oracle) must return its answer, for example return 1 or return {"message": m, "tag": t}.');
  }
  const calls = [...code.matchAll(/(^|[^\w.])(await\s+)?oracle\.[A-Za-z_]\w*\s*\(/g)];
  if (calls.some((match) => !match[2])) {
    warnings.push('An oracle call is missing await. Write y = await oracle.f(m): without await you get a coroutine, not bytes.');
  }
  if (/\bis\s+(?:not\s+)?(?!None\b|True\b|False\b)[A-Za-z_]/.test(code)) {
    warnings.push('is compares whether two values are the same object, not whether they hold the same bytes. Compare bytes with == (or equal(a, b)).');
  }
  return warnings;
}

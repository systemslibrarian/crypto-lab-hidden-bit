/**
 * Run: node tools/reading-sync.mjs [check|write]
 * Prevents: hand-copied README citations drifting from the visible reading data.
 * Reads: src/game/lecture/reading-data.json and README.md.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// The shared renderer is frontend TypeScript with bundler-style imports. Use
// the existing Vite resolver instead of relying on Node's extension rules.
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
});
try {
  const { readingMarkdown } = await server.ssrLoadModule('/src/experiments/reading.ts');
  const data = JSON.parse(readFileSync(new URL('../src/game/lecture/reading-data.json', import.meta.url), 'utf8'));
  const path = new URL('../README.md', import.meta.url);
  const before = readFileSync(path, 'utf8');
  const start = '<!-- BEGIN GENERATED FURTHER READING -->';
  const end = '<!-- END GENERATED FURTHER READING -->';
  if (!before.includes(start) || !before.includes(end)) throw new Error('Missing reading generation markers.');
  const expected = `${start}\n\n${readingMarkdown(data)}\n${end}`;
  const after = before.slice(0, before.indexOf(start)) + expected + before.slice(before.indexOf(end) + end.length);
  if (process.argv[2] === 'write') writeFileSync(path, after);
  else if (before !== after) throw new Error('README reading is stale: node tools/reading-sync.mjs write');
  console.log('Further reading README matches the authoritative data.');
} finally {
  await server.close();
}

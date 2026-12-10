// Vite plugin: self-host Pyodide under <base>/pyodide/ for the Python runner.
//
// Copies the five files the runner needs from the pinned `pyodide` npm package
// into the build (and serves them in dev). No CDN is used at runtime. Source-map
// comments are stripped, because the labs ship no source maps, and the lock file
// is trimmed to its `info` block: the classroom runner loads no extra packages.
//
// Used by Hidden Bit and by every lab that mounts the shared workspace
// (import it from 'crypto-lab-hidden-bit/vite-pyodide').
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];

export function pyodideDirectory(from = import.meta.url) {
  const require = createRequire(from);
  return dirname(require.resolve('pyodide/package.json'));
}

export function pyodideFile(name, directory = pyodideDirectory()) {
  const raw = readFileSync(join(directory, name));
  if (name === 'pyodide-lock.json') {
    const lock = JSON.parse(raw.toString('utf8'));
    return Buffer.from(JSON.stringify({ info: lock.info, packages: {} }));
  }
  if (name.endsWith('.mjs')) return Buffer.from(raw.toString('utf8').replace(/\n?\/\/# sourceMappingURL=\S+\s*$/u, '\n'));
  return raw;
}

/** @param {{ from?: string }} [options] resolve `pyodide` from this module URL (defaults to this package). */
export default function pyodideAssets(options = {}) {
  let directory;
  const types = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.zip': 'application/zip', '.json': 'application/json' };
  return {
    name: 'crypto-lab-pyodide-assets',
    configResolved() { directory = pyodideDirectory(options.from); },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const match = /\/pyodide\/([\w.-]+)$/u.exec((request.url ?? '').split('?')[0]);
        if (!match || !FILES.includes(match[1])) return next();
        response.setHeader('Content-Type', types[match[1].slice(match[1].lastIndexOf('.'))] ?? 'application/octet-stream');
        response.end(pyodideFile(match[1], directory));
      });
    },
    generateBundle() {
      for (const name of FILES) this.emitFile({ type: 'asset', fileName: `pyodide/${name}`, source: pyodideFile(name, directory) });
    },
  };
}

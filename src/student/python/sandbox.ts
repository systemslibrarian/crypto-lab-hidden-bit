/**
 * The isolated Python host: an opaque-origin iframe (sandbox="allow-scripts",
 * no allow-same-origin) that runs one worker holding Pyodide.
 *
 * The worker is a CLASSIC worker that loads Pyodide's ES modules with dynamic
 * import() of blob: URLs. A module worker cannot start at all from an opaque
 * origin in Chromium (its script fetch is CORS-mode and fails); a classic
 * worker can, and import() of a same-frame blob: URL works inside it.
 * Pyodide refuses classic workers only when importScripts("data:…") succeeds,
 * and this frame's CSP blocks exactly that, so its check passes.
 *
 * Network stays closed exactly as in the JavaScript runner: connect-src is
 * 'none'. The page fetches the self-hosted Pyodide files from its own origin
 * and hands their bytes to the frame; inside the worker, Pyodide's own fetch
 * calls are answered from those bytes and nothing else, so no request leaves
 * the worker. Unlike the JavaScript runner, the worker is kept between games
 * (Pyodide takes seconds to start); every game still gets a fresh Python
 * namespace, and a time limit terminates the whole worker.
 */
export const PYTHON_CHANNEL = 'hidden-bit-python-v1';

/** Pyodide's files, by the name its loader asks for. */
export const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'] as const;
export type PyodideFileName = (typeof PYODIDE_FILES)[number];

const WORKER_SOURCE = String.raw`
const send = self.postMessage.bind(self);
const pending = new Map();
let runner = null;
let nextRequest = 0;
const message = (cause) => {
  try { return String((cause && cause.message) || cause).slice(0, 500); } catch (_) { return 'Python failed.'; }
};
self.addEventListener('message', async (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'boot') {
    try {
      const files = data.files;
      const served = new Map();
      for (const [name, bytes] of Object.entries(files)) served.set(name, bytes);
      const blobUrl = (name, type) => URL.createObjectURL(new Blob([served.get(name)], {type}));
      // Pyodide asks for its files by URL. Answer from memory; refuse anything else.
      const base = data.indexURL;
      if (typeof base !== 'string' || !/^https?:\/\//.test(base) || !base.endsWith('/')) throw new Error('Invalid self-hosted Python base URL.');
      self.fetch = async (input) => {
        const url = String(input instanceof Request ? input.url : input);
        const name = url.startsWith(base) ? url.slice(base.length) : '';
        if (!served.has(name)) return new Response('Not available in the classroom runner.', {status: 404});
        const type = name.endsWith('.wasm') ? 'application/wasm' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream';
        return new Response(served.get(name), {status: 200, headers: {'Content-Type': type}});
      };
      const asm = await import(blobUrl('pyodide.asm.mjs', 'text/javascript'));
      const {loadPyodide} = await import(blobUrl('pyodide.mjs', 'text/javascript'));
      const lock = JSON.parse(new TextDecoder().decode(served.get('pyodide-lock.json')));
      const py = await loadPyodide({
        indexURL: base,
        lockFileContents: lock,
        createPyodideModule: asm.default,
        stdout: () => {},
        stderr: () => {},
      });
      py.runPython(data.helpers);
      py.runPython(data.runner);
      runner = py.globals.get('_crypto_lab_run');
      send({type: 'booted', version: py.version});
    } catch (cause) {
      send({type: 'boot-error', message: message(cause)});
    }
    return;
  }
  if (data.type === 'reply') {
    const request = pending.get(data.request);
    if (request) { pending.delete(data.request); request.resolve(data.value); }
    return;
  }
  if (data.type === 'abandon') {
    for (const [id, request] of pending) {
      if (request.trial === data.trial) { pending.delete(id); request.reject(new Error('This game has ended.')); }
    }
    return;
  }
  if (data.type !== 'run' || !runner) return;
  const trial = data.trial;
  const invoke = (method, argument) => new Promise((resolve, reject) => {
    const request = ++nextRequest;
    pending.set(request, {resolve, reject, trial});
    send({type: 'query', trial, request, method, argument});
  });
  let payload;
  try {
    payload = await runner(data.source, JSON.stringify(data.methods), data.resultFormat, data.pendingMessage, invoke);
  } catch (cause) {
    payload = JSON.stringify({ok: false, message: message(cause), output: ''});
  }
  send({type: 'done', trial, payload: String(payload)});
});
send({type: 'worker-ready'});
`;

/**
 * The frame's one inline script. It holds nothing that changes from load to
 * load, so a page with a strict Content Security Policy can allow exactly this
 * script by its hash. The session token is data on <html>, not part of the script.
 */
export const PYTHON_SANDBOX_SCRIPT = `
'use strict';
(() => {
  const session = document.documentElement.dataset.session;
  const channel = ${JSON.stringify(PYTHON_CHANNEL)};
  const workerSource = ${JSON.stringify(WORKER_SOURCE).replace(/</g, '\\u003c')};
  let worker = null;
  const tell = (data) => parent.postMessage({...data, channel, session}, '*');
  addEventListener('message', (event) => {
    const data = event.data;
    if (event.source !== parent || !data || data.channel !== channel || data.session !== session) return;
    if (data.type === 'boot') {
      if (worker) return;
      try {
        const url = URL.createObjectURL(new Blob([workerSource], {type: 'text/javascript'}));
        worker = new Worker(url);
        worker.onmessage = (reply) => {
          const value = reply.data;
          if (!value || typeof value !== 'object') { tell({type: 'fatal', message: 'The Python worker sent an invalid message.'}); return; }
          if (value.type === 'worker-ready') {
            worker.postMessage({type: 'boot', files: data.files, helpers: data.helpers, runner: data.runner, indexURL: data.indexURL});
            return;
          }
          if (['booted', 'boot-error', 'query', 'done'].includes(value.type)) tell(value);
          else tell({type: 'fatal', message: 'The Python worker sent an unexpected message.'});
        };
        worker.onerror = (problem) => {
          tell({type: 'fatal', message: 'The Python worker stopped: ' + String((problem && problem.message) || 'unknown error').slice(0, 300)});
        };
      } catch (_) {
        tell({type: 'fatal', message: 'This browser could not start the isolated Python worker.'});
      }
      return;
    }
    if (worker && (data.type === 'run' || data.type === 'reply' || data.type === 'abandon')) {
      const {channel: _c, session: _s, ...rest} = data;
      worker.postMessage(rest);
    }
  });
  tell({type: 'ready'});
})();
`;

/**
 * SHA-256 of PYTHON_SANDBOX_SCRIPT, as a CSP source. A page that embeds the
 * runner lists it in script-src, because a srcdoc frame inherits the page's
 * policy. sandbox.test.ts recomputes it and prints the new value on a change.
 */
export const PYTHON_SANDBOX_SCRIPT_HASH = 'sha256-Datxi5NAqam+vPFBbe3+koLfadq4qTAOnrroCDe1ANk=';

export function createPythonSandboxDocument(session: string): string {
  if (!/^[0-9a-f]+$/.test(session)) throw new Error('The Python session token must be lowercase hex.');
  return `<!doctype html><html data-session="${session}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src '${PYTHON_SANDBOX_SCRIPT_HASH}' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
</head><body><script>${PYTHON_SANDBOX_SCRIPT}<\/script></body></html>`;
}

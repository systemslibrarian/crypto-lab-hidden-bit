import { cloneWireValue } from './wire';

/** Trusted bootstrap only. Student source is delivered as a message, never HTML. */
const WORKER_SOURCE = String.raw`
'use strict';
(() => {
  const cloneWire = ${cloneWireValue.toString()};
  const send = self.postMessage.bind(self);
  const listen = self.addEventListener.bind(self);
  const compile = Function;
  const pending = new Map();
  let started = false;
  let nextRequest = 0;
  const describe = (cause) => {
    try { return String(cause && cause.message || cause).slice(0, 500); }
    catch (_) { return 'Student code failed.'; }
  };
  const fail = (cause) => send({type: 'error', message: describe(cause)});
  const invoke = (method, argument) => new Promise((resolve, reject) => {
    let request;
    try {
      const value = cloneWire(argument);
      request = ++nextRequest;
      pending.set(request, {resolve, reject});
      send({type: 'query', request, method, argument: value});
    } catch (cause) { pending.delete(request); fail(cause); reject(cause); }
  });
  listen('message', async (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'reply') {
      const request = pending.get(data.request);
      if (!request) return;
      pending.delete(data.request);
      try { request.resolve(cloneWire(data.value)); }
      catch (cause) { fail(cause); request.reject(cause); }
      return;
    }
    if (data.type !== 'begin' || started) return;
    started = true;
    try {
      const oracle = Object.create(null);
      for (const method of data.methods) {
        Object.defineProperty(oracle, method, {enumerable: true, value: (argument) => invoke(method, argument)});
      }
      Object.freeze(oracle);
      const attack = compile('"use strict";\n' + data.source +
        '\n;if (typeof attack !== "function") throw new Error("Define async function attack(oracle).");\nreturn attack;')();
      const result = await attack(oracle);
      if (pending.size !== 0) throw new Error(data.pendingMessage);
      if (data.resultFormat === 'bit' && result !== 0 && result !== 1) {
        throw new Error('attack(oracle) must return the number 0 or 1.');
      }
      send({type: 'result', result: cloneWire(result)});
    } catch (cause) { fail(cause); }
  });
})();
`;

export const STUDENT_CHANNEL = 'hidden-bit-student-v2';

export function createSandboxDocument(session: string): string {
  // No allow-same-origin is added to the iframe. Blob workers inherit this CSP,
  // including connect-src, and receive an opaque origin rather than the site's.
  const workerLiteral = JSON.stringify(WORKER_SOURCE).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
</head><body><script>
'use strict';
(() => {
  const session = ${JSON.stringify(session)};
  const channel = ${JSON.stringify(STUDENT_CHANNEL)};
  const workerSource = ${workerLiteral};
  let active = null;
  let activeTrial = null;
  let workerUrl = null;
  const tell = (data) => parent.postMessage({...data, channel, session}, '*');
  const stop = () => {
    if (active) active.terminate();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    active = null; activeTrial = null; workerUrl = null;
  };
  addEventListener('message', (event) => {
    const data = event.data;
    if (event.source !== parent || !data || data.channel !== channel || data.session !== session) return;
    if (data.type === 'stop') {
      if (data.trial === activeTrial) stop();
      return;
    }
    if (data.type === 'reply') {
      if (active && data.trial === activeTrial) active.postMessage({type: 'reply', request: data.request, value: data.value});
      return;
    }
    if (data.type !== 'run' || typeof data.trial !== 'string' || typeof data.source !== 'string') return;
    stop();
    const trial = data.trial;
    activeTrial = trial;
    try {
      workerUrl = URL.createObjectURL(new Blob([workerSource], {type: 'text/javascript'}));
      const worker = new Worker(workerUrl);
      active = worker;
      worker.onmessage = (reply) => {
        if (active !== worker || activeTrial !== trial) return;
        const value = reply.data;
        if (!value || typeof value !== 'object') {
          tell({type: 'error', trial, message: 'Student worker sent an invalid message.'}); stop(); return;
        }
        if (value.type === 'query') {
          tell({type: 'query', trial, request: value.request, method: value.method, argument: value.argument});
        } else if (value.type === 'result') {
          tell({type: 'result', trial, result: value.result}); stop();
        } else if (value.type === 'error') {
          tell({type: 'error', trial, message: typeof value.message === 'string' ? value.message.slice(0, 500) : 'Student code failed.'}); stop();
        } else {
          tell({type: 'error', trial, message: 'Student worker sent an unexpected message.'}); stop();
        }
      };
      worker.onerror = () => {
        if (active !== worker) return;
        tell({type: 'error', trial, message: 'Student worker could not execute the program.'}); stop();
      };
      worker.postMessage({type: 'begin', source: data.source, methods: data.methods, resultFormat: data.resultFormat, pendingMessage: data.pendingMessage});
    } catch (_) {
      tell({type: 'error', trial, message: 'This browser could not start the isolated student worker.'}); stop();
    }
  });
  tell({type: 'ready'});
})();
<\/script></body></html>`;
}

// The Pages build runs the same handler as the Worker with a tab-local store.
// No Cloudflare binding, ingestion credentials or live model endpoint is supplied.
import { createHandler } from '../src/worker.js';

export function localTransport(storage, origin) {
  const key = 'llm-eval-flywheel:demo:v1';
  let memory;
  const read = () => {
    if (memory) return memory;
    try { return JSON.parse(storage?.getItem(key) || 'null'); }
    catch { return null; }
  };
  const write = (body, revision) => {
    memory = { body, revision };
    try { storage?.setItem(key, JSON.stringify(memory)); }
    catch { /* Keep the current page usable with browser storage disabled. */ }
  };
  const DB = {
    read,
    create(body) { if (!read()) write(body, 0); },
    save(body, revision) {
      const changes = Number(read()?.revision === revision);
      if (changes) write(body, revision + 1);
      return { meta: { changes } };
    }
  };
  const handle = createHandler({});
  return (path, options) => handle(new Request(new URL(path, origin), options), { DB },
    { waitUntil: task => task.catch(() => console.warn('Demo background task failed.')) });
}

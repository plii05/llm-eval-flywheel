// Public template only. Keep the private workbench and its model credentials separate.
import worker from '../dist/server/index.js';
import demoSchema from '../dist/server/demo-schema.js';

const initialized = new WeakSet();
async function ensureDemoSchema(db) {
  if (initialized.has(db)) return;
  // Concurrent cold starts can safely execute the same IF NOT EXISTS statements.
  for (const sql of demoSchema) await db.prepare(sql).run();
  initialized.add(db);
}

const lifetime = 86400;
const cookie = '__Host-flywheel';
const privateRoutes = new Set(['/api/ingest', '/api/signal', '/api/online/tick']);
const unavailable = () => Response.json({ error: 'Reload the demo to start a new session.' },
  { status: 401, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request, env, context) {
    const { pathname, origin } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return worker.fetch(request, {}, context);
    if (privateRoutes.has(pathname) || (request.headers.has('Origin') && request.headers.get('Origin') !== origin)) {
      return new Response('Unavailable in public demo', { status: 403 });
    }
    const db = env.DB;
    if (!db) return Response.json({ error: 'Missing D1 binding DB.' }, { status: 503 });
    await ensureDemoSchema(db);
    const now = Math.floor(Date.now() / 1000);
    const token = (request.headers.get('Cookie') || '').split(';').map(s => s.trim())
      .find(s => s.startsWith(cookie + '='))?.slice(cookie.length + 1);
    const existing = token && /^[a-f0-9-]{36}$/.test(token) &&
      await db.prepare('SELECT id FROM demo_sessions WHERE id = ? AND expires > ?').bind(token, now).first();
    if (!existing && (pathname !== '/api/state' || request.method !== 'GET')) return unavailable();
    const session = existing ? existing.id : crypto.randomUUID();
    if (!existing) {
      await db.prepare('DELETE FROM demo_sessions WHERE id IN (SELECT id FROM demo_sessions WHERE expires <= ? LIMIT 25)').bind(now).run();
    }
    // Pass only a scoped store. Never forward account secrets or the private table.
    const store = {
      read: () => db.prepare('SELECT revision, body FROM demo_sessions WHERE id = ? AND expires > ?')
        .bind(session, now).first(),
      create: async body => {
        if (existing) throw Object.assign(Error('Session expired. Reload the demo.'), { status: 401 });
        await db.prepare('INSERT INTO demo_sessions (id, revision, body, expires) VALUES (?, 0, ?, ?)')
          .bind(session, body, now + lifetime).run();
      },
      save: (body, revision) => db.prepare('UPDATE demo_sessions SET body = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND expires > ?')
        .bind(body, session, revision, now).run()
    };
    const response = await worker.fetch(request, { DB: store }, context);
    if (!existing && response.ok) {
      response.headers.set('Set-Cookie', cookie + '=' + session + '; Path=/; Max-Age=' + lifetime + '; Secure; HttpOnly; SameSite=Lax');
    }
    return response;
  }
};

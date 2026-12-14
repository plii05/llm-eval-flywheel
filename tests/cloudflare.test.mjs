import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sqlite } from '../scripts/local-db.mjs';
import demo from '../src/cloudflare.js';

test('public Cloudflare sessions isolate writes, reject private routes and ignore model credentials', async t => {
  const DB = sqlite();
  t.after(() => DB.close());
  assert.equal(await DB.prepare("SELECT name FROM sqlite_master WHERE name='demo_sessions'").first(), null);
  const env = { DB, LLM_BASE_URL: 'https://invalid.example', LLM_API_KEY: 'test-only', JUDGE_MODEL: 'test' };
  const call = (path, cookie = '', data, origin = 'https://demo.example') =>
    demo.fetch(new Request('https://demo.example/api/' + path, {
      method: data ? 'POST' : 'GET', headers: { cookie, origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }), env);
  const open = async (cookie = '') => {
    const response = await call('state', cookie);
    assert.equal(response.status, 200);
    const header = response.headers.get('set-cookie');
    assert.match(header, /Max-Age=86400; Secure; HttpOnly; SameSite=Lax/);
    const state = await response.json();
    assert.equal(state.modelReady, false);
    assert.equal(state.judgeReady, false);
    assert.equal(state.runs.length, 3);
    return header.split(';')[0];
  };
  const a = await open();
  const b = await open();
  assert.notEqual(a, b);
  assert.equal((await call('regression', a, { candidate: 'v2.4.0' })).status, 201);
  assert.equal((await (await call('state', a)).json()).runs.length, 4);
  assert.equal((await (await call('state', b)).json()).runs.length, 3);
  assert.equal((await call('config', '', {})).status, 401);
  assert.equal((await call('config', a, {}, 'https://other.example')).status, 403);
  for (const route of ['ingest', 'signal', 'online/tick']) assert.equal((await call(route, a, {})).status, 403);
  assert.equal(await DB.prepare('SELECT id FROM flywheel_state').first(), null);
  await DB.prepare('UPDATE demo_sessions SET expires = 0').run();
  assert.equal((await call('regression', a, {})).status, 401);
  assert.notEqual(await open(a), a);
  assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM demo_sessions').first()).n, 1);
});

test('direct deploy uses a provisionable D1 binding and reports missing DB clearly', async () => {
  const config = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.match(config, /^binding = "DB"$/m);
  assert.doesNotMatch(config, /^\s*database_id\s*=\s*"00000000-/m);
  const response = await demo.fetch(new Request('https://demo.example/api/state'), {});
  assert.equal(response.status, 503);
});

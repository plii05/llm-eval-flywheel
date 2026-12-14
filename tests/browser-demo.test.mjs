import test from 'node:test';
import assert from 'node:assert/strict';
import { localTransport } from '../scripts/browser-demo.mjs';

test('Pages demo runs regression, persists on language changes and isolates browser sessions', async () => {
  const data = new Map();
  const open = storage => localTransport(storage, 'https://example.org');
  const storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  const demo = open(storage);
  const state = async api => (await api('/api/state')).json();
  assert.equal((await state(demo)).runs.length, 3);
  const result = await demo('/api/regression', {
    method: 'POST', body: JSON.stringify({ candidate: 'v2.4.0', baseline: 'v2.3.1' })
  });
  assert.equal(result.status, 201);
  const after = await state(open(storage));
  assert.equal(after.runs.length, 4);
  assert.equal(after.modelReady, false);
  assert.equal((await state(open(null))).runs.length, 3);
  const report = await demo('/api/export?target=regression');
  assert.equal(report.status, 200);
  assert.equal((await report.text()).trim().split('\n').length, 24);
});

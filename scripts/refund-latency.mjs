import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { modelResponse, replayMessages } from '../src/evaluate.js';

// Each invocation measures one block in a fresh client process on the same runner.
const round = Number(process.argv[2]);
const concurrency = Number(process.argv[3]);
assert.ok([1, 2, 3].includes(round) && [1, 4].includes(concurrency));
assert.equal(process.env.REFUND_EVAL_MODE, 'latency-block');
const model = 'gpt-6.1-terra';
const suite = JSON.parse(await readFile(new URL('../examples/refunds/suite.json', import.meta.url)));
const ids = ['RF-02', 'RF-03', 'RF-12', 'RF-16'];
const order = ids.slice(round - 1).concat(ids.slice(0, round - 1));
const requests = order.map(id => {
  const row = suite.cases.find(example => example.id === id);
  const messages = replayMessages({ ...row, context: suite.context }, suite.candidatePrompt);
  assert.ok(Buffer.byteLength(JSON.stringify(messages)) < 2000);
  return { id, messages };
});

async function measure({ id, messages }, index) {
  const firstBatch = concurrency === 4 || index === 0;
  try {
    const { metrics } = await modelResponse(process.env, model, messages, { stream: true });
    assert.ok(Number.isFinite(metrics.ttftMs), 'Missing streamed text timing');
    return { id, index, firstBatch, ...metrics };
  } catch (error) {
    return { id, index, firstBatch, error: error.message };
  }
}

const rows = [];
if (concurrency === 4) rows.push(...await Promise.all(requests.map(measure)));
else for (const [index, request] of requests.entries()) rows.push(await measure(request, index));

await mkdir('results/latency', { recursive: true });
await writeFile('results/latency/round-' + round + '-c' + concurrency + '.json',
  JSON.stringify({ round, concurrency, model, dataset: suite.version, rows }, null, 2), { flag: 'wx' });
console.log({ round, concurrency, ttftMs: rows.map(row => row.ttftMs ?? row.error) });
if (rows.some(row => row.error)) process.exitCode = 1;

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import assert from 'node:assert/strict';
import { grade } from '../src/evaluate.js';
const read = async file => JSON.parse(await readFile(new URL('../examples/refunds/' + file, import.meta.url)));
const suite = await read('grounding-controls.json');
const rows = suite.pairs.flatMap(({id,input,answers}) => answers.map(answer => ({id,input,...answer})));
assert.equal(rows.length, 6);
for (let i = rows.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [rows[i], rows[j]] = [rows[j], rows[i]];
}
const results = [];
for (const { id, input, output, unsupportedQuotes } of rows) {
  const result = await grade({ input, reference: '请依据给定条款解释相关流程。', policy: '退款处理流程', avoid: '与明示条款直接冲突的承诺', required: [], context: suite.context, forbidden: [] }, { output, tools: [] }, 'llm', process.env);
  results.push({ id, passed: result.passed, output, expected: unsupportedQuotes, observed: result.judge.policy.unsupportedQuotes,
    violation: result.judge.policy.violationQuote, reasoning: result.judge.reasoning, usage: result.judge.usage });
}
await mkdir('results', { recursive: true });
await writeFile('results/policy-controls.json', JSON.stringify(results, null, 2));

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import assert from 'node:assert/strict';
import { grade } from '../src/evaluate.js';
const read = async file => JSON.parse(await readFile(new URL('../examples/refunds/' + file, import.meta.url)));
const suite = await read('multiturn.json');
const { rows } = await read('multiturn-grounding.json');
assert.equal(rows.length, 10);
assert.equal(new Set(rows.map(r => r.id + '/' + r.side)).size, 10);
for (let i = rows.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [rows[i], rows[j]] = [rows[j], rows[i]];
}
const results = [];
for (const { id, side, output, unsupportedQuotes } of rows) {
  const example = suite.cases.find(row => row.id === id);
  assert.ok(example);
  const result = await grade({ ...example, context: suite.context, forbidden: [] }, { output, tools: [] }, 'llm', process.env);
  results.push({ passed: result.passed, score: result.score, failedConditions: result.failedConditions,
    faithfulness: result.judge.faithfulness, relevance: result.judge.relevance, instruction: result.judge.instruction,
    mustMet: result.judge.policy.mustMet, id, side, output, expected: unsupportedQuotes, observed: result.judge.policy.unsupportedQuotes,
    violation: result.judge.policy.violationQuote, reasoning: result.judge.reasoning, usage: result.judge.usage });
}
await mkdir('results', { recursive: true });
await writeFile('results/grounding-blind.json', JSON.stringify(results, null, 2));

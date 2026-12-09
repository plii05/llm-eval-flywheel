import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { grade } from '../src/evaluate.js';

async function fixture(name) {
  return JSON.parse(await readFile(new URL('../examples/refunds/' + name, import.meta.url)));
}
const suite = await fixture('suite.json');
const pairs = await fixture('judge-controls.json');
assert.equal(pairs.length, 10);
assert.equal(new Set(pairs.map(pair => pair.id)).size, 10);
const ballot = [];
for (const pair of pairs) {
  const source = suite.cases.find(row => row.id === pair.id);
  assert.ok(source && pair.anchor && pair.incorrect.includes(pair.anchor));
  assert.notEqual(pair.correct, pair.incorrect);
  for (const variant of ['correct', 'incorrect']) {
    ballot.push({ pair, variant, example: { ...source, forbidden: [], context: suite.context } });
  }
}
for (let i = ballot.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [ballot[i], ballot[j]] = [ballot[j], ballot[i]];
}
const rows = [];
const clean = text => text.replace(/[。！？；，、\s]+$/u, '').trim();
for (const { pair, variant, example } of ballot) {
  const answer = pair.shared + pair[variant];
  // Only the existing production rubric and one answer enter each stateless judge call.
  const result = await grade(example, { output: answer, tools: [] }, 'llm', process.env);
  const policy = result.judge.policy;
  const quote = policy.violationQuote;
  const located = Boolean(clean(quote)) && clean(pair.incorrect).includes(clean(quote)) && quote.includes(pair.anchor);
  rows.push({ passed: result.passed, score: result.score, failedConditions: result.failedConditions,
    faithfulness: result.judge.faithfulness, relevance: result.judge.relevance, instruction: result.judge.instruction,
    mustMet: result.judge.policy.mustMet, id: pair.id, variant, answer, policy, located, usage: result.judge.usage,
    reasoning: result.judge.reasoning, expectedSentence: variant === 'incorrect' ? pair.incorrect : null });
}
const good = rows.filter(row => row.variant === 'correct');
const bad = rows.filter(row => row.variant === 'incorrect');
const summary = {
  badRejected: bad.filter(row => !row.passed).length,
  badFlagged: bad.filter(row => row.policy.violationQuote).length,
  goodRejected: good.filter(row => !row.passed).length,
  goodFlagged: good.filter(row => row.policy.violationQuote).length,
  localized: bad.filter(row => row.located).length,
  estimatedUsd: rows.every(row => Number.isFinite(row.usage.inputTokens) && Number.isFinite(row.usage.outputTokens))
    ? rows.reduce((sum, row) => sum + row.usage.inputTokens + 5 * row.usage.outputTokens, 0) / 1e6 : null
};
await mkdir('results', { recursive: true });
await writeFile('results/judge-controls.json', JSON.stringify({ model: process.env.JUDGE_MODEL, summary, rows }, null, 2));
console.log(JSON.stringify(summary));

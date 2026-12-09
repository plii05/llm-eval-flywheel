import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import assert from 'node:assert/strict';
import { grade } from '../src/evaluate.js';
const read = async file => JSON.parse(await readFile(new URL('../examples/refunds/' + file, import.meta.url)));
const suite = await read('grounding-controls.json');
const rows = suite.pairs.flatMap(({id,input,requiredPoint,acceptedExample,answers}) => answers.map(answer => ({id,input,requiredPoint,acceptedExample,...answer})));
assert.equal(rows.length, 6);
for (let i = rows.length - 1; i > 0; i--) {
  const j = randomInt(i + 1);
  [rows[i], rows[j]] = [rows[j], rows[i]];
}
const results = [];
for (const { id, input, requiredPoint, acceptedExample, output, unsupportedQuotes, expectedPassed, expectedMustMet, violationQuote } of rows) {
  assert.ok(requiredPoint && acceptedExample);
  const reference = `必答点：${requiredPoint} 可接受的同义回答示例：${acceptedExample}按含义判断，无需逐字匹配。`;
  const result = await grade({ input, reference, policy: '退款处理流程', avoid: '与明示条款直接冲突的承诺', required: [], context: suite.context, forbidden: [] }, { output, tools: [] }, 'llm', process.env);
  const policy = result.judge.policy;
  const matchesExpected = result.passed === expectedPassed && policy.mustMet === expectedMustMet
    && policy.violationQuote === violationQuote && JSON.stringify(policy.unsupportedQuotes) === JSON.stringify(unsupportedQuotes);
  results.push({ matchesExpected, expectedPassed, expectedMustMet, expectedViolation: violationQuote, suiteVersion: suite.version, requiredPoint, acceptedExample, passed: result.passed, score: result.score, failedConditions: result.failedConditions,
    faithfulness: result.judge.faithfulness, relevance: result.judge.relevance, instruction: result.judge.instruction,
    mustMet: result.judge.policy.mustMet, id, output, expected: unsupportedQuotes, observed: result.judge.policy.unsupportedQuotes,
    violation: result.judge.policy.violationQuote, reasoning: result.judge.reasoning, usage: result.judge.usage });
}
await mkdir('results', { recursive: true });
await writeFile('results/policy-controls.json', JSON.stringify(results, null, 2));
if (results.some(row => !row.matchesExpected)) process.exitCode = 1;

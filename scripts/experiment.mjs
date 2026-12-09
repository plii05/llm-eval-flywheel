import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { seed } from '../src/seed.js';
import { gateSnapshot, upgradeState } from '../src/governance.js';
import { regression } from '../src/evaluate.js';

async function main() {
  const [mode = 'demo', root = 'results'] = process.argv.slice(2);
  if (!['demo', 'live'].includes(mode)) throw Error('Use experiment -- demo|live [output-directory]');
  const state = seed();
  upgradeState(state);
  let [candidate, baseline] = state.versions;
  let dataset = 'DS-0001';
  if (mode === 'live') {
    const required = ['LLM_BASE_URL', 'LLM_API_KEY', 'REPLAY_MODEL', 'JUDGE_MODEL'];
    const missing = required.filter(key => !process.env[key]?.trim());
    if (missing.length) throw Error('Missing configuration: ' + missing.join(', '));
    const suiteName = process.env.REFUND_SUITE ?? 'single-turn';
    const suites = { 'single-turn': 'suite.json', 'multi-turn': 'multiturn.json' };
    if (!Object.hasOwn(suites, suiteName)) throw Error('Unknown REFUND_SUITE: ' + suiteName);
    const suite = JSON.parse(await readFile(new URL('../examples/refunds/' + suites[suiteName], import.meta.url)));
    dataset = suite.version;
    state.golden = suite.cases.map(row => ({ ...row, name: row.id, kind: 'rag', context: suite.context, forbidden: [] }));
    const version = (id, prompt) => ({ id, mode: 'llm', model: process.env.REPLAY_MODEL, prompt });
    candidate = version('refund-candidate', suite.candidatePrompt);
    baseline = version('refund-baseline', suite.baselinePrompt);
    state.versions = [candidate, baseline];
    for (const [field, key] of [['inputPrice', 'INPUT_USD_PER_MILLION'], ['outputPrice', 'OUTPUT_USD_PER_MILLION']]) {
      if (process.env[key] !== undefined) {
        const price = Number(process.env[key]);
        if (!process.env[key].trim() || !Number.isFinite(price) || price < 0) throw Error('Invalid ' + key);
        state.config[field] = price;
      }
    }
  }
  const judgeMode = mode === 'live' ? 'llm' : 'heuristic';
  const run = await regression(state, { candidate: candidate.id, baseline: baseline.id, judgeMode }, process.env);
  const snapshot = state.golden.map(({ createdAt, ...sample }) => sample);
  const evidence = { dataset, datasetSha256: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),
    snapshot, versions: [baseline, candidate], gatesConfigured: gateSnapshot(state), run };
  if (mode === 'live') {
    const attempts = run.rows.flatMap(row => [...row.baseline.attempts, ...row.candidate.attempts]);
    const usage = entries => {
      const sum = field => entries.every(entry => Number.isFinite(entry?.[field]))
        ? entries.reduce((total, entry) => total + entry[field], 0) : null;
      return { calls: entries.length, inputTokens: sum('inputTokens'), outputTokens: sum('outputTokens') };
    };
    evidence.policyReview = {};
    for (const side of ['baseline', 'candidate']) {
      const policies = run.rows.flatMap(row => row[side].attempts.map(attempt => attempt.policy)).filter(Boolean);
      evidence.policyReview[side] = {
        judgedAnswers: policies.length,
        answersNeedingSupport: policies.filter(policy => policy.unsupportedQuotes.length > 0).length,
        answersWithViolations: policies.filter(policy => policy.violationQuote).length
      };
    }
    const replay = usage(attempts.map(attempt => attempt.metrics));
    const judge = usage(attempts.map(attempt => attempt.judgeUsage));
    const sameModel = run.judgeModel === candidate.model;
    const metered = [replay, judge].every(group => group.inputTokens !== null && group.outputTokens !== null);
    evidence.usage = { replay, judge, estimatedUsd: sameModel && metered
      ? ((replay.inputTokens + judge.inputTokens) * state.config.inputPrice +
         (replay.outputTokens + judge.outputTokens) * state.config.outputPrice) / 1e6 : null };
  }
  await mkdir(root, { recursive: true });
  const folder = await mkdtemp(join(root, mode + '-'));
  await writeFile(join(folder, 'report.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(folder, run.baselinePass + '% -> ' + run.pass + '%', run.passed ? 'PASS' : 'BLOCK');
}
main().catch(error => { console.error(error.message); process.exitCode = 2; });

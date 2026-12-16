// A single bounded, paired comparison. The judge never sees the variant name.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { assessRegression, checks, grade, mapLimited, modelResponse, replayMessages, replayMetrics } from '../src/evaluate.js';

const read = async name => JSON.parse(await readFile(new URL('../examples/refunds/' + name + '.json', import.meta.url)));
const [suite, followUps, archive] = await Promise.all(['suite', 'multiturn', 'EV-484074'].map(read));
const limits = archive.gatesConfigured;
const terra = 'gpt-6.1-terra';
const luna = 'gpt-6-luna';
const prices = { [terra]: {inputPrice:1, outputPrice:5}, [luna]: {inputPrice:0.1, outputPrice:0.5} };
const compact = '商城客服，只据条款和已知事实。先答结论，再补必要条件。缺信息就追问，条款没说就明说。只答所问，用一两句中文。';
const scoped = '商城客服。只按条款和已知事实，用一两句中文逐项回答所问。只引用适用于当前商品和请求的条款，不补充假设情形。退货资格、运费归属、退款状态分开判断，不可互推。缺条件就追问，条款未规定就明说。';
const contextual = '商城客服。依据对话最新事实和条款，一两句只答所问。已确认的事实不再追问。区分商品类别，不从运费推断退货资格。条款没写就明说，不主动补充其他情形。';
const options = {
  v2: {model:terra, prompt:suite.candidatePrompt},
  v3: {model:terra, prompt:compact},
  luna: {model:luna, prompt:compact},
  scoped: {model:luna, prompt:scoped},
  context: {model:luna, prompt:contextual}
};
const probes = await read('scope');
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const materialize = data => data.cases.map(row => ({...row, name:row.id, kind:'rag', context:data.context, forbidden:[]}));
const single = materialize(suite), multi = materialize(followUps);
assert.equal(hash(single), archive.datasetSha256);
assert.equal(suite.candidatePrompt, archive.versions[1].prompt);
assert.equal(followUps.context, suite.context);
assert.equal(limits.stabilityVariance, null);
const repeats = sample => sample.critical ? limits.criticalRepeats : 1;
function layout(phase) {
  assert.ok(['retest','confirm','context'].includes(phase));
  const confirmation = phase !== 'retest';
  const names = {
    retest:['v2','v3','luna'],
    confirm:['v2','luna','scoped'],
    context:['v2','scoped','context']
  }[phase];
  const variants = Object.fromEntries(names.map(name=>[name,options[name]]));
  const extra = confirmation ? materialize({...probes,context:suite.context}) : [];
  const plan = [...single, ...multi, ...extra].flatMap(sample => Array.from({length:repeats(sample)}, (_,i) => ({sample, repeat:i+1})))
    .flatMap(({sample, repeat}, k) => names.map((_,i) => ({sample, repeat, variant:names[(i+k)%names.length]})));
  assert.equal(plan.length, confirmation ? 129 : 111);
  assert.equal(new Set(plan.map(item=>[item.sample.id,item.repeat,item.variant].join('/'))).size, plan.length);
  const design = {dataset:hash(single), followUps:hash(multi), variants, prices, judge:terra, limits, concurrency:4};
  if (confirmation) design.probes = hash(extra);
  return {plan, design, names, extra};
}

export const studyDesign = phase => layout(phase).design;

const sum = values => values.reduce((a,b) => a+b,0);
const cost = (usage, model) => replayMetrics(usage, prices[model]).costUsd;
function measure(trials) {
  const attempts = trials.map(t => ({...t, metrics:{...t.metrics, costUsd:cost(t.metrics,options[t.variant].model)}}));
  return {passed:attempts.every(t => t.passed), attempts, stability:{complete:true}};
}
function compare(rows, base, test) {
  const pairs = single.map(s => {
    const arm = name => measure(rows.filter(t => t.id === s.id && t.variant === name));
    return {id:s.id, critical:s.critical, baseline:arm(base), candidate:arm(test)};
  });
  const {summary, performance, gates} = assessRegression(pairs, limits);
  return {base, test, summary, performance, gates, passed:gates.every(g => g.passed)};
}
export function analyze(rows, phase='retest') {
  const {plan,names,extra} = layout(phase);
  assert.equal(rows.length, plan.length);
  for (const [i, {sample, repeat, variant}] of plan.entries()) {
    const t = rows[i];
    assert.deepEqual([t.id,t.repeat,t.variant], [sample.id,repeat,variant]);
    assert.ok(!t.error && t.output?.trim(), 'Incomplete reply ' + i);
    for (const m of [t.metrics,t.judge.usage]) {
      assert.ok([m.inputTokens,m.outputTokens].every(v => Number.isInteger(v) && v>0));
    }
    assert.ok(Number.isFinite(t.metrics.latencyMs) && Number.isFinite(t.metrics.ttftMs) && t.metrics.ttftMs >= 0 && t.metrics.ttftMs <= t.metrics.latencyMs);
    const j = t.judge;
    assert.equal(j.policy.clause,sample.policy);
    assert.equal(typeof j.policy.mustMet,'boolean');
    const scores = [j.faithfulness,j.instruction,j.relevance];
    assert.ok(scores.every(v => Number.isInteger(v) && v>=0 && v<=100));
    assert.equal(t.score,Math.round(sum(scores)/3));
    assert.ok([j.policy.violationQuote,...j.policy.unsupportedQuotes].every(q => t.output.includes(q)));
    const pass = checks(sample, {output:t.output, tools:[]}).every(r=>r.passed) &&
      j.policy.mustMet && !j.policy.violationQuote && j.faithfulness>=70 && t.score>=80;
    assert.equal(t.passed,pass);
  }
  const statistics = {};
  for (const key of names) {
    const subset = rows.filter(t => t.variant===key);
    const a = subset.filter(t => single.some(s => s.id===t.id));
    const b = subset.filter(t => multi.some(s => s.id===t.id));
    const ttft = a.map(t=>t.metrics.ttftMs).sort((x,y)=>x-y);
    const c = subset.filter(t => extra.some(s=>s.id===t.id));
    statistics[key] = {
      ...(extra.length ? {scopePassed:c.filter(t=>t.passed).length,
        scopeUngrounded:c.filter(t=>t.judge.policy.unsupportedQuotes.length).length}:{}),
      passed:single.filter(s=>a.filter(t=>t.id===s.id).every(t=>t.passed)).length,
      criticalPasses:a.filter(t=>t.passed && single.find(s=>s.id===t.id).critical).length,
      ungrounded:a.filter(t=>t.judge.policy.unsupportedQuotes.length).length,
      over1s:ttft.filter(v=>v>1000).length, medianMs:(ttft[15]+ttft[16])/2,
      outputTokens:sum(a.map(t=>t.metrics.outputTokens)),
      followUpsPassed:b.filter(t=>t.passed).length,
      followUpsUngrounded:b.filter(t=>t.judge.policy.unsupportedQuotes.length).length
    };
  }
  const generationUsd = sum(rows.map(t => cost(t.metrics,options[t.variant].model)));
  const judgeUsd = sum(rows.map(t => cost(t.judge.usage,terra)));
  return {statistics, comparisons:[[0,1],[0,2],[1,2]].map(([a,b])=>compare(rows,names[a],names[b])),
    generationUsd, judgeUsd, estimatedUsd:generationUsd+judgeUsd};
}

export async function runStudy(env, phase='retest') {
  const {plan, design} = layout(phase);
  const rows = [];
  let failed = false;
  // Rotate variant order across identical prompts. No discarded warmups or retries.
  await mapLimited(plan,design.concurrency,async ({sample,repeat,variant},i) => {
    if (failed) return;
    const {model,prompt} = design.variants[variant];
    const id = sample.id;
    try {
      const response = await modelResponse(env,model,replayMessages(sample,prompt),{stream:true});
      const {passed, score, judge, failedConditions} = await grade(sample,response,'llm',env,{model:terra});
      rows[i] = {id,repeat,variant,output:response.output,metrics:response.metrics,passed,score,judge,failedConditions};
    } catch (e) {
      failed = true;
      rows[i] = {id,repeat,variant,error:e.message.match(/HTTP \d{3}/)?.[0] || e.name};
    }
  });
  return {design,rows,complete:!failed};
}

const digests = {
  retest:'be256a9674d30a80ecb476e82395af5733cf4eb14546a74551dd36e8b8348e01',
  confirm:'6a24b6c0c8fcca275be86d2f0d1cb46ef0699127deb4d2b2b39dbcf4597adcf8',
  context:'6f65f43ff34f54d0d88c55184873d026c66b1d39382cf190d5e295b514cfa8ca'
};
export async function archivedStudies() {
  return Promise.all(Object.entries(digests).map(async ([phase,digest]) => {
    const bytes = await readFile(new URL('../examples/refunds/' + phase + '-20261216.json', import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
    const data = JSON.parse(bytes);
    assert.equal(data.complete,true);
    assert.deepEqual(data.design,studyDesign(phase));
    return {phase, data, summary:analyze(data.rows,phase)};
  }));
}

async function main() {
  if (process.argv[2] === '--verify') {
    for (const {phase, data, summary} of await archivedStudies()) {
      console.log(phase, data.info.runId, data.rows.length, 'observations', summary.statistics,
        'USD', summary.estimatedUsd.toFixed(6));
    }
    return;
  }
  const phase = process.env.REFUND_EVAL_MODE;
  if (!['retest','confirm','context'].includes(phase) || !process.env.LLM_API_KEY?.trim()) throw Error('Missing retest mode or API configuration');
  await import('./refund-budget.mjs');
  const info = {runId:process.env.GITHUB_RUN_ID, commit:process.env.GITHUB_SHA, started:new Date().toISOString()};
  const data = await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:process.env.LLM_API_KEY},phase);
  await mkdir('results',{recursive:true});
  const evidence = {info,...data};
  await writeFile('results/refund-retest.json', JSON.stringify(evidence)+'\n',{flag:'wx'});
  if (!data.complete) {
    console.log('Stopped on an incomplete request', data.rows.filter(r=>r?.error));
    process.exitCode=1;
    return;
  }
  console.log(JSON.stringify(analyze(data.rows,phase)));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(e=>{console.error('Retest stopped:',e.message);process.exitCode=1;});
}

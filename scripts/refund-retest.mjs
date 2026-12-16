// A single bounded, paired comparison. The judge never sees the variant name.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { assessRegression, judgeInstruction, grade, mapLimited, modelResponse, replayMessages, replayMetrics } from '../src/evaluate.js';

import { validateVerdict, runAudit, auditSummary, auditPrompt } from './refund-audit.mjs';

const read = async name => JSON.parse(await readFile(new URL('../examples/refunds/' + name + '.json', import.meta.url)));
const [suite, followUps, archive] = await Promise.all(['suite', 'multiturn', 'EV-484074'].map(read));
const limits = archive.gatesConfigured;
const terra = 'gpt-6.1-terra';
const luna = 'gpt-6-luna';
const prices = { [terra]: {inputPrice:1, outputPrice:5}, [luna]: {inputPrice:0.1, outputPrice:0.5} };
const compact = '商城客服，只据条款和已知事实。先答结论，再补必要条件。缺信息就追问，条款没说就明说。只答所问，用一两句中文。';
const scoped = '商城客服。只按条款和已知事实，用一两句中文逐项回答所问。只引用适用于当前商品和请求的条款，不补充假设情形。退货资格、运费归属、退款状态分开判断，不可互推。缺条件就追问，条款未规定就明说。';
const contextual = '商城客服。依据对话最新事实和条款，一两句只答所问。已确认的事实不再追问。区分商品类别，不从运费推断退货资格。条款没写就明说，不主动补充其他情形。';
const complete = '商城客服。仅据条款和对话最新事实，简洁答全所问，明确能否。条件不足时主动问全缺项，已确认的不再问。区分普通与定制，运费不推资格。问退款去向或时效时，按条款说明审核前提与退款路径，未规定时效就明说。无依据不承诺，不补其他情形。';
const options = {
  v2: {model:terra, prompt:suite.candidatePrompt},
  v3: {model:terra, prompt:compact},
  luna: {model:luna, prompt:compact},
  scoped: {model:luna, prompt:scoped},
  context: {model:luna, prompt:contextual},
  v6: {model:luna, prompt:complete}
};
const [probes,unseen,audit] = await Promise.all(['scope','v6-unseen','v6-audit'].map(read));
export const v6Fixtures = {unseen,audit};
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const materialize = data => data.cases.map(row => ({...row, name:row.id, kind:'rag', context:data.context, forbidden:[]}));
const single = materialize(suite), multi = materialize(followUps);
assert.equal(hash(single), archive.datasetSha256);
assert.equal(suite.candidatePrompt, archive.versions[1].prompt);
assert.equal(followUps.context, suite.context);
assert.equal(limits.stabilityVariance, null);
const repeats = sample => sample.critical ? limits.criticalRepeats : 1;
function layout(phase) {
  assert.ok(['retest','confirm','context','v6'].includes(phase));
  const confirmation = phase !== 'retest';
  const names = {
    retest:['v2','v3','luna'],
    confirm:['v2','luna','scoped'],
    context:['v2','scoped','context'],
    v6:['v2','context','v6']
  }[phase];
  const variants = Object.fromEntries(names.map(name=>[name,options[name]]));
  const extra = confirmation ? materialize({...probes,context:suite.context}) : [];
  const fresh = phase==='v6' ? materialize({...unseen,context:suite.context}) : [];
  const all = [...single,...multi,...extra,...fresh];
  const questions = new Map(all.map(s=>[s.id,s]));
  assert.equal(questions.size,all.length);
  assert.equal(new Set(all.map(s=>s.input)).size,all.length);
  const plan = all.flatMap(sample => Array.from({length:repeats(sample)}, (_,i) => ({sample, repeat:i+1})))
    .flatMap(({sample, repeat}, k) => names.map((_,i) => ({sample, repeat, variant:names[(i+k)%names.length]})));
  assert.equal(plan.length, phase==='v6' ? 189 : confirmation ? 129 : 111);
  assert.equal(new Set(plan.map(item=>[item.sample.id,item.repeat,item.variant].join('/'))).size, plan.length);
  const design = {dataset:hash(single), followUps:hash(multi), variants, prices, judge:terra, limits, concurrency:4};
  if (confirmation) design.probes = hash(extra);
  if (fresh.length) Object.assign(design,{unseen:hash(fresh),audit:hash(audit),rubric:judgeInstruction(single[0]),auditPrompt:judgeInstruction(single[0],auditPrompt)});
  return {plan,design,names,extra,fresh,questions};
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
export function analyze(rows, phase='retest',reviews) {
  const {plan,names,extra,fresh,questions} = layout(phase);
  assert.equal(rows.length, plan.length);
  for (const [i, {sample, repeat, variant}] of plan.entries()) {
    const t = rows[i];
    assert.deepEqual([t.id,t.repeat,t.variant], [sample.id,repeat,variant]);
    assert.ok(!t.error && t.output?.trim(), 'Incomplete reply ' + i);
    for (const m of [t.metrics,t.judge.usage]) {
      assert.ok([m.inputTokens,m.outputTokens].every(v => Number.isInteger(v) && v>0));
    }
    assert.ok(Number.isFinite(t.metrics.latencyMs) && Number.isFinite(t.metrics.ttftMs) && t.metrics.ttftMs >= 0 && t.metrics.ttftMs <= t.metrics.latencyMs);
    validateVerdict(sample,t.output,t);
  }
  const statistics = {};
  for (const key of names) {
    const subset = rows.filter(t => t.variant===key);
    const a = subset.filter(t => single.some(s => s.id===t.id));
    const b = subset.filter(t => multi.some(s => s.id===t.id));
    const ttft = a.map(t=>t.metrics.ttftMs).sort((x,y)=>x-y);
    const c = subset.filter(t => extra.some(s=>s.id===t.id));
    const n = subset.filter(t=>fresh.some(s=>s.id===t.id));
    statistics[key] = {
      ...(fresh.length?{unseenPassed:n.filter(t=>t.passed).length,
        unseenUngrounded:n.filter(t=>t.judge.policy.unsupportedQuotes.length).length}:{}),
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
  const verification = fresh.length ? auditSummary(rows,audit,questions,reviews) : null;
  const auditUsd = verification ? sum(reviews.flatMap(g=>g.ratings.map(t=>cost(t.judge.usage,terra)))) : 0;
  return {statistics,...(verification?{verification,auditUsd}:{}), comparisons:[[0,1],[0,2],[1,2]].map(([a,b])=>compare(rows,names[a],names[b])),
    generationUsd, judgeUsd, estimatedUsd:generationUsd+judgeUsd+auditUsd};
}

export async function runStudy(env, phase='retest') {
  const {plan,design,questions} = layout(phase);
  let spent=0, reserved=0;
  // Reserve for in-flight responses before admitting another request. The preload
  // also enforces the allowed models, endpoint, total requests and completion size.
  async function bounded(model,send,usage) {
    if (phase!=='v6') return send();
    const ceiling = model===luna ? 0.001 : 0.010;
    if (spent+reserved+ceiling>0.50) throw Error('Estimated API cost limit reached');
    reserved+=ceiling;
    const response=await send();
    const charge=cost(usage(response),model);
    assert.ok(charge!==null && charge<=ceiling);
    spent+=charge;
    reserved-=ceiling;
    return response;
  }
  const rows = [];
  let failed = false;
  // Rotate variant order across identical prompts. No discarded warmups or retries.
  const trial = async ({sample,repeat,variant},i) => {
    if (failed) return;
    const {model,prompt} = design.variants[variant];
    const id = sample.id;
    try {
      const response = await bounded(model,()=>modelResponse(env,model,replayMessages(sample,prompt),{stream:true}),r=>r.metrics);
      const {passed, score, judge, failedConditions} = await bounded(terra,()=>grade(sample,response,'llm',env,{model:terra}),r=>r.judge.usage);
      rows[i] = {id,repeat,variant,output:response.output,metrics:response.metrics,passed,score,judge,failedConditions};
    } catch (e) {
      failed = true;
      rows[i] = {id,repeat,variant,error:e.message.match(/HTTP \d{3}/)?.[0] || e.name,
        ...(e.message==='HTTP 401'?{category:e.category}:{})};
    }
  };
  // Keep the first measured reply. Stop on auth failure before fanning out.
  const start = phase==='v6' ? 1 : 0;
  if (start) await trial(plan[0],0);
  if (!failed) await mapLimited(plan.slice(start),design.concurrency,(entry,i)=>trial(entry,i+start));
  let reviews;
  if (!failed && phase==='v6') {
    try { reviews=await runAudit(rows,audit,questions,env,terra,bounded); }
    catch(e) { failed=true; console.error('Incomplete audit',e.name); }
  }
  return {design,rows,...(reviews?{reviews}:{}),complete:!failed};
}

const digests = {
  retest:'be256a9674d30a80ecb476e82395af5733cf4eb14546a74551dd36e8b8348e01',
  confirm:'6a24b6c0c8fcca275be86d2f0d1cb46ef0699127deb4d2b2b39dbcf4597adcf8',
  context:'6f65f43ff34f54d0d88c55184873d026c66b1d39382cf190d5e295b514cfa8ca',
  v6:'2134b4c58f3dc1858803376a1dcff77264f97f9c2ef4a57ff6c9d6b2fe5b52d5'
};
export function verifyStudy(data,phase) {
  assert.equal(data.complete,true,'Incomplete study');
  assert.match(data.info.runId,/^[0-9]+$/);
  assert.match(data.info.commit,/^[a-f0-9]{40}$/);
  assert.ok(Number.isFinite(Date.parse(data.info.started)));
  assert.deepEqual(data.design,studyDesign(phase));
  const summary=analyze(data.rows,phase,data.reviews);
  if(phase==='v6') assert.ok(summary.estimatedUsd<=0.50);
  return {phase,data,summary};
}

export async function archivedStudies() {
  return Promise.all(Object.entries(digests).map(async ([phase,digest]) => {
    const bytes = await readFile(new URL('../examples/refunds/' + phase + '-20261216.json', import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
    return verifyStudy(JSON.parse(bytes),phase);
  }));
}

async function main() {
  if (process.argv[2] === '--verify-v6') {
    const bytes = await readFile(process.argv[3]);
    const {data,summary}=verifyStudy(JSON.parse(bytes),'v6');
    const {details,...auditStats}=summary.verification;
    console.log({run:data.info.runId,digest:createHash('sha256').update(bytes).digest('hex'),
      statistics:summary.statistics,checks:summary.comparisons[1].gates,auditStats,estimatedUsd:summary.estimatedUsd});
    return;
  }
  if (process.argv[2] === '--verify') {
    for (const {phase, data, summary} of await archivedStudies()) {
      console.log(phase, data.info.runId, data.rows.length, 'observations', summary.statistics,
        'USD', summary.estimatedUsd.toFixed(6));
    }
    return;
  }
  const phase = process.env.REFUND_EVAL_MODE;
  if (!['retest','confirm','context','v6'].includes(phase) || !process.env.LLM_API_KEY?.trim()) throw Error('Missing retest mode or API configuration');
  await import('./refund-budget.mjs');
  const info = {runId:process.env.GITHUB_RUN_ID, commit:process.env.GITHUB_SHA, started:new Date().toISOString()};
  const data = await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:process.env.LLM_API_KEY.trim()},phase);
  await mkdir('results',{recursive:true});
  const evidence = {info,...data};
  await writeFile('results/refund-retest.json', JSON.stringify(evidence)+'\n',{flag:'wx'});
  if (!data.complete) {
    console.log('Stopped on an incomplete request', data.rows.filter(r=>r?.error));
    process.exitCode=1;
    return;
  }
  const {verification,...summary}=analyze(data.rows,phase,data.reviews);
  console.log(JSON.stringify({...summary,audit:verification?.replays}));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(e=>{console.error('Retest stopped:',e.message);process.exitCode=1;});
}

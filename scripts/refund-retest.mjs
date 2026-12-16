// A single bounded, paired comparison. The judge never sees the variant name.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { assessRegression, judgeInstruction, grade, mapLimited, modelResponse, replayMessages, replayMetrics } from '../src/evaluate.js';

import { stabilityPlan, stabilitySummary, applyStability } from './refund-stability.mjs';
import { runWindows, timingSummary, schedule } from './refund-windows.mjs';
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
const general = '商城客服，只据条款与最新事实，简短答全所问，不补无关规则。按商品分别核对申请资格、运费、退款进度，互不推断。判断普通无理由退货时，逐项核对签收距今、是否使用、包装完整性：任一不符就说明原因；都满足才说可申请；否则先说暂不能确定，必须直接问用户每个缺项，不能只列条件，已知不再问。定制品单看质量问题是否核实。退款去向或时效须交代审核前提和退款路径。条款没写就明确说未规定，不推断允许、禁止、起算细节或时限。';
const concise = '商城客服，按条款和最新事实逐件简答所问。普通无理由以签收计天，超期等任一不符即说明，起算不明给条件结论。否则直接问全缺项，不重复问。区分核实、资格、运费和退款。问到账说明审核前提和原路退回。未规定就明说，不承诺。';
const perItem = '商城客服，仅据条款及最新事实简答所问，勿假设。逐件判定再汇总。普通无理由按签收计，任一不符即拒并说明，全满足才可申请，否则必须用问句追问全部缺项。资格和运费独立判断。问到账说明审核通过后原路退回。未规定就明说，不承诺。';
const options = {
  v2: {model:terra, prompt:suite.candidatePrompt},
  v3: {model:terra, prompt:compact},
  luna: {model:luna, prompt:compact},
  scoped: {model:luna, prompt:scoped},
  context: {model:luna, prompt:contextual},
  v6: {model:luna, prompt:complete},
  v7: {model:luna, prompt:general},
  v8: {model:luna, prompt:concise},
  v9: {model:luna, prompt:perItem},
  v91: {model:luna, prompt:perItem}
};
const [probes,unseen,audit] = await Promise.all(['scope','v6-unseen','v6-audit'].map(read));
export const v6Fixtures = {unseen,audit};
const holdout=await read('v7-unseen');
const v7Audit={...audit,sample:['RF-10','RF-11','NV-03','NV-11','GN-01','GN-13','GN-22','GN-26']};
export const v7Fixtures={unseen:holdout,previous:unseen,audit:v7Audit};
const holdout8=await read('v8-unseen');
const v8Audit={...audit,sample:['RF-02','RF-07','RF-10','NV-11','GN-25','HX-07','HX-16','HX-27']};
const diagnostics=holdout.cases.filter(s=>['GN-03','GN-14','GN-25'].includes(s.id));
export const v8Fixtures={unseen:holdout8,previous:unseen,audit:v8Audit,diagnostics};
const holdout9=await read('v9-unseen');
const v9Audit={...audit,sample:['RF-07','SC-01','NV-11','HX-01','HX-08','JT-01','JT-06','JT-16']};
const v9Probes=holdout8.cases.filter(s=>['HX-01','HX-06','HX-08'].includes(s.id));
export const v9Fixtures={unseen:holdout9,previous:unseen,audit:v9Audit,diagnostics:v9Probes};
const holdout91=await read('v91-unseen');
export const v91Fixtures={unseen:holdout91,previous:unseen,diagnostics:v9Probes,
  audit:{...audit,sample:['RF-07','SC-01','NV-11','HX-01','HX-08','LS-04','LS-11','LS-29']}};
const audited = phase => ['v6','v7','v8','v9','v91'].includes(phase);
const generalization = Object.freeze({minPrevious:90,minFresh:90,requireBaseline:true});
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const materialize = data => data.cases.map(row => ({...row, name:row.id, kind:'rag', context:data.context, forbidden:[]}));
const single = materialize(suite), multi = materialize(followUps);
assert.equal(hash(single), archive.datasetSha256);
assert.equal(suite.candidatePrompt, archive.versions[1].prompt);
assert.equal(followUps.context, suite.context);
assert.equal(limits.stabilityVariance, null);
const repeats = sample => sample.critical ? limits.criticalRepeats : 1;
export function layout(phase) {
  assert.ok(['retest','confirm','context','v6','v7','v8','v9','v91'].includes(phase));
  const confirmation = phase !== 'retest';
  const names = {
    retest:['v2','v3','luna'],
    confirm:['v2','luna','scoped'],
    context:['v2','scoped','context'],
    v6:['v2','context','v6'],
    v7:['v2','v6','v7'],
    v8:['v2','v7','v8'],
    v9:['v2','v8','v9'],
    v91:['v2','v9','v91']
  }[phase];
  const variants = Object.fromEntries(names.map(name=>[name,options[name]]));
  const extra = confirmation ? materialize({...probes,context:suite.context}) : [];
  const windowed=['v8','v9','v91'].includes(phase);
  const expanded=phase==='v7'||windowed;
  const fixtures={v6:v6Fixtures,v7:v7Fixtures,v8:v8Fixtures,v9:v9Fixtures,v91:v91Fixtures}[phase];
  const trials = data=>materialize({...data,context:suite.context});
  const previous = expanded ? trials(unseen) : [];
  const fresh = fixtures ? trials(fixtures.unseen) : [];
  const controls = fixtures?.audit ?? audit;
  const diagnosticsOnly=windowed?trials({cases:fixtures.diagnostics}):[];
  const all = [...single,...multi,...extra,...previous,...fresh,...diagnosticsOnly];
  const questions = new Map(all.map(s=>[s.id,s]));
  assert.equal(questions.size,all.length);
  const normalized = s=>s.input.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'');
  assert.equal(new Set(all.map(normalized)).size,all.length);
  if (expanded) {
    assert.equal(previous.length,20);
    assert.equal(fresh.length,30);
    assert.equal(fresh.filter(s=>s.turns).length,10);
    assert.ok(fresh.every(s=>s.id.startsWith({v7:'GN-',v8:'HX-',v9:'JT-',v91:'LS-'}[phase]) && !s.critical && s.reference && s.policy));
    assert.ok(all.every(s=>!options[phase].prompt.includes(s.input)));
  }
  if(windowed) {
    const history=phase==='v91'?[...holdout.cases,...holdout8.cases,...holdout9.cases]:phase==='v9'?[...holdout.cases,...holdout8.cases]:holdout.cases;
    const seen=new Set(history.map(normalized));
    assert.ok(fresh.every(s=>!seen.has(normalized(s)) && !options[phase].prompt.includes(s.reference)));
  }
  const plan = all.flatMap(sample => Array.from({length:repeats(sample)}, (_,i) => ({sample, repeat:i+1})))
    .flatMap(({sample, repeat}, k) => names.map((_,i) => ({sample, repeat, variant:names[(i+k)%names.length]})));
  assert.equal(plan.length, windowed ? 288 : expanded ? 279 : phase==='v6' ? 189 : confirmation ? 129 : 111);
  assert.equal(new Set(plan.map(item=>[item.sample.id,item.repeat,item.variant].join('/'))).size, plan.length);
  const design = {dataset:hash(single), followUps:hash(multi), variants, prices, judge:terra, limits, concurrency:4};
  if (confirmation) design.probes = hash(extra);
  if (fresh.length) Object.assign(design,{unseen:hash(fresh),audit:hash(controls),rubric:judgeInstruction(single[0]),auditPrompt:judgeInstruction(single[0],auditPrompt)});
  if (expanded) Object.assign(design,{previous:hash(previous),generalization,auditSample:controls.sample});
  if(phase==='v9') design.minWindowSpacingMs=240000;
  if(phase==='v91') Object.assign(design,{diagnostics:hash(trials(holdout8)),diagnosticIds:diagnosticsOnly.map(s=>s.id),
    minWindowSpacingMs:240000,stability:stabilityPlan(plan)});
  else if(windowed) Object.assign(design,{diagnostics:hash(trials(phase==='v9'?holdout8:holdout)),diagnosticIds:diagnosticsOnly.map(s=>s.id),
    windows:schedule(plan).windows.map(groups=>groups.map(({id,official,arms})=>({id,official,order:arms.map(t=>t.variant)})))});
  return {plan,design,names,extra,previous,fresh,controls,questions};
}

export const studyDesign = phase => layout(phase).design;

const sum = values => values.reduce((a,b) => a+b,0);
const cost = (usage, model) => replayMetrics(usage, prices[model]).costUsd;
function measure(trials) {
  const attempts = trials.map(t => ({...t, metrics:{...t.metrics, costUsd:cost(t.metrics,options[t.variant].model)}}));
  return {passed:attempts.every(t => t.passed), attempts, stability:{complete:true}};
}
// Exact integer counts prevent a rounded rate or a missing reply from passing.
function generalizationChecks(stats,base,test,previous,fresh) {
  const result=stats[test], comparator=stats[base];
  const {minPrevious,minFresh,requireBaseline}=generalization;
  const gate=(name,actual,minimum,total)=>({name,actual,minimum,total,passed:actual>=minimum});
  const checks=[
    gate(((stats.v8||stats.v91)?'固定回归题通过率 ≥ ':'上轮新题回归通过率 ≥ ')+minPrevious+'%',result.previousPassed,
      Math.ceil(previous.length*minPrevious/100),previous.length),
    gate('本轮全新题通过率 ≥ '+minFresh+'%',result.unseenPassed,
      Math.ceil(fresh.length*minFresh/100),fresh.length)
  ];
  if(requireBaseline) checks.push(gate('本轮全新题通过率 ≥ 同轮基线',result.unseenPassed,
    comparator.unseenPassed,fresh.length));
  return checks;
}

function compare(rows, base, test, stats,previous,fresh) {
  const pairs = single.map(s => {
    const arm = name => measure(rows.filter(t => t.id === s.id && t.variant === name));
    return {id:s.id, critical:s.critical, baseline:arm(base), candidate:arm(test)};
  });
  const {summary, performance, gates} = assessRegression(pairs, limits);
  const all=previous.length ? [...gates,...generalizationChecks(stats,base,test,previous,fresh)] : gates;
  return {base, test, summary, performance, gates:all, passed:all.every(g => g.passed)};
}
export function analyze(rows, phase='retest',reviews,timings) {
  const {plan,design,names,extra,previous,fresh,controls,questions} = layout(phase);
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
    const old = subset.filter(t=>previous.some(s=>s.id===t.id));
    const breakdown = [...new Set(fresh.map(s=>s.policy))].map(policy=>{
      const group=n.filter(r=>questions.get(r.id).policy===policy);
      return {policy,passed:group.filter(t=>t.passed).length,total:group.length};
    });
    statistics[key] = {
      ...(previous.length?{previousPassed:old.filter(t=>t.passed).length,
        previousUngrounded:old.filter(t=>t.judge.policy.unsupportedQuotes.length).length,breakdown}:{}),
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
  const timing=design.stability?stabilitySummary(plan,design,rows,timings):design.windows?timingSummary(plan,names,rows,timings,design.minWindowSpacingMs):null;
  const timingUsd=timing?sum(timings.map(t=>cost(t.metrics,options[t.variant].model))):0;
  const generationUsd = sum(rows.map(t => cost(t.metrics,options[t.variant].model)));
  const judgeUsd = sum(rows.map(t => cost(t.judge.usage,terra)));
  const verification = fresh.length ? auditSummary(rows,controls,questions,reviews) : null;
  const auditUsd = verification ? sum(reviews.flatMap(g=>g.ratings.map(t=>cost(t.judge.usage,terra)))) : 0;
  const comparisons=[[0,1],[0,2],[1,2]].map(([a,b])=>compare(rows,names[a],names[b],statistics,previous,fresh));
  if(design.stability) for(const comparison of comparisons) applyStability(comparison,timing);
  return {statistics,...(timing?{timing,timingUsd}:{}),...(verification?{verification,auditUsd}:{}), comparisons,
    generationUsd, judgeUsd, estimatedUsd:generationUsd+judgeUsd+auditUsd+timingUsd};
}

export async function runStudy(env, phase='retest',pause) {
  const {plan,design,questions,controls} = layout(phase);
  assert.ok(!design.stability,'Use the isolated V9.1 runner');
  let spent=0, reserved=0;
  // Reserve for in-flight responses before admitting another request. The preload
  // also enforces the allowed models, endpoint, total requests and completion size.
  async function bounded(model,send,usage) {
    if (!audited(phase)) return send();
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
  const generate = ({sample,variant})=>{
    const {model,prompt} = design.variants[variant];
    return bounded(model,()=>modelResponse(env,model,replayMessages(sample,prompt),{stream:true}),r=>r.metrics);
  };
  const trial = async ({sample,repeat,variant},i) => {
    if (failed) return;
    const id = sample.id;
    try {
      const response = await generate({sample,variant});
      const {passed, score, judge, failedConditions} = await bounded(terra,()=>grade(sample,response,'llm',env,{model:terra}),r=>r.judge.usage);
      rows[i] = {id,repeat,variant,output:response.output,metrics:response.metrics,passed,score,judge,failedConditions};
    } catch (e) {
      failed = true;
      rows[i] = {id,repeat,variant,error:e.message.match(/HTTP \d{3}/)?.[0] || e.name,
        ...(e.message==='HTTP 401'?{category:e.category}:{})};
    }
  };
  let timings;
  if(design.windows) {
    try { timings=await runWindows(plan,design.concurrency,trial,generate,()=>failed,design.minWindowSpacingMs,pause); }
    catch(e) { failed=true; console.error('Incomplete timing window',e.name); }
  } else {
    // Keep the first measured reply. Stop on auth failure before fanning out.
    const start = audited(phase) ? 1 : 0;
    if (start) await trial(plan[0],0);
    if (!failed) await mapLimited(plan.slice(start),design.concurrency,(entry,i)=>trial(entry,i+start));
  }
  let reviews;
  if (!failed && audited(phase)) {
    try { reviews=await runAudit(rows,controls,questions,env,terra,bounded); }
    catch(e) { failed=true; console.error('Incomplete audit',e.name); }
  }
  return {design,rows,...(timings?{timings}:{}),...(reviews?{reviews}:{}),complete:!failed};
}

const digests = {
  retest:'be256a9674d30a80ecb476e82395af5733cf4eb14546a74551dd36e8b8348e01',
  confirm:'6a24b6c0c8fcca275be86d2f0d1cb46ef0699127deb4d2b2b39dbcf4597adcf8',
  context:'6f65f43ff34f54d0d88c55184873d026c66b1d39382cf190d5e295b514cfa8ca',
  v6:'2134b4c58f3dc1858803376a1dcff77264f97f9c2ef4a57ff6c9d6b2fe5b52d5',
  v7:'b4cb4d2b25b00b31b1f68c9c6be47d344b85da6d06977cfc685bb06503582b57',
  v8:'6268113d30d869020cc179613587d486f486a7dfb2968d4a21a9271e1b473599',
  v9:'03a057f5eaf2c59d191f1a8321cb037ee5eee4f48343aab83d9c5370e7c42193',
  v91:'da170a2d304d86b9e885af8145f01311e55bca05d2684a3029b8480b3c74d4fd'
};
export function verifyStudy(data,phase) {
  assert.equal(data.complete,true,'Incomplete study');
  assert.match(data.info.runId,/^[0-9]+$/);
  assert.match(data.info.commit,/^[a-f0-9]{40}$/);
  assert.ok(Number.isFinite(Date.parse(data.info.started)));
  assert.deepEqual(data.design,studyDesign(phase));
  const summary=analyze(data.rows,phase,data.reviews,data.timings);
  if(audited(phase)) assert.ok(summary.estimatedUsd<=0.50);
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
  if (['--verify-v6','--verify-v7','--verify-v8','--verify-v9'].includes(process.argv[2])) {
    const bytes = await readFile(process.argv[3]);
    const {data,summary}=verifyStudy(JSON.parse(bytes),process.argv[2].slice(-2));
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
  if (!['retest','confirm','context','v6','v7','v8','v9'].includes(phase) || !process.env.LLM_API_KEY?.trim()) throw Error('Missing retest mode or API configuration');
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
  const {verification,...summary}=analyze(data.rows,phase,data.reviews,data.timings);
  console.log(JSON.stringify({...summary,audit:verification?.replays}));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(e=>{console.error('Retest stopped:',e.message);process.exitCode=1;});
}

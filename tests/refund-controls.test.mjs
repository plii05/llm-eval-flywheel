import test from 'node:test';
import assert from 'node:assert/strict';

test('bounded refund modes cap transport calls and completion length', async t => {
  const originalFetch = globalThis.fetch;
  let sent = 0;
  const transport = async (url, init) => {
    sent++;
    assert.equal(init.redirect, 'error');
    assert.equal(JSON.parse(init.body).max_completion_tokens, 640);
    return new Response();
  };
  const oldMode = process.env.REFUND_EVAL_MODE;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (oldMode === undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE = oldMode;
  });
  const endpoint = 'https://api.openai.com/v1/chat/completions';
  const body = JSON.stringify({ model: 'gpt-6.1-terra', messages: [{ role: 'user', content: 'test' }] });
  for (const [mode, cap] of [['live', 128], ['multi-turn', 20], ['grounding-blind', 10], ['judge-controls', 20], ['policy-controls', 6], ['latency-block', 4]]) {
    globalThis.fetch = transport;
    process.env.REFUND_EVAL_MODE = mode;
    await import('../scripts/refund-budget.mjs?test=' + mode);
    const before = sent;
    for (let i = 0; i < cap; i++) await fetch(endpoint, { body });
    await assert.rejects(fetch(endpoint, { body }), /exceeds/);
    assert.equal(sent - before, cap);
  }
  process.env.REFUND_EVAL_MODE = 'mistyped';
  await assert.rejects(import('../scripts/refund-budget.mjs?test=unknown'), /Unknown refund evaluation mode/);
});

test('a support-review annotation retains its quote without independently failing the answer', async t => {
  const { readFile } = await import('node:fs/promises');
  const { grade } = await import('../src/evaluate.js');
  const labels = JSON.parse(await readFile(new URL('../examples/refunds/multiturn-grounding.json', import.meta.url)));
  const suite = JSON.parse(await readFile(new URL('../examples/refunds/multiturn.json', import.meta.url)));
  let quotes;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { content: JSON.stringify({
    faithfulness: 100, relevance: 100, instruction: 100, reasoning: 'offline', mustMet: true,
    violationQuote: '', unsupportedQuotes: quotes
  }) } }] }));
  const env = { LLM_BASE_URL: 'https://fixture.invalid', LLM_API_KEY: 'fixture', JUDGE_MODEL: 'fixture' };
  const check = row => grade({ ...suite.cases.find(item => item.id === row.id), context: suite.context, forbidden: [] },
    { output: row.output, tools: [] }, 'llm', env);
  for (const row of labels.rows) {
    quotes = row.unsupportedQuotes;
    const result = await check(row);
    assert.equal(result.passed, true);
    assert.deepEqual(result.judge.policy.unsupportedQuotes, quotes);
    assert.equal(result.judge.policy.violationQuote, '');
  }
  quotes = ['fabricated evidence'];
  await assert.rejects(check(labels.rows[0]), /Invalid unsupported claim evidence/);
});

test('grade records all failing conditions and accepts inclusive score thresholds', async t => {
  const { grade } = await import('../src/evaluate.js');
  const response = { faithfulness: 69, relevance: 80, instruction: 60, mustMet: false,
    violationQuote: '承诺', unsupportedQuotes: [], reasoning: '离线样例' };
  t.mock.method(globalThis, 'fetch', async () => Response.json({choices: [{message: {content: JSON.stringify(response)}}]}));
  const example = { policy: '退款', required: ['订单'], forbidden: [] };
  const check = () => grade(example, {output: '承诺', tools: []}, 'llm', {
    LLM_API_KEY: 'fixture', LLM_BASE_URL: 'https://fixture.invalid', JUDGE_MODEL: 'fixture'
  });
  const failed = await check();
  assert.equal(failed.passed, false);
  assert.deepEqual(failed.failedConditions, ['包含 订单', '未覆盖全部必答点', '存在明确违规原句', '综合评分低于 80', '忠实度低于 70']);
  example.required = [];
  Object.assign(response, {faithfulness: 70, relevance: 85, instruction: 85, mustMet: true, violationQuote: '', unsupportedQuotes: ['承诺']});
  const passed = await check();
  assert.equal(passed.score, 80);
  assert.deepEqual(passed.failedConditions, []);
  assert.equal(passed.passed, true);
});

test('six policy controls replay recorded judge responses without a model call', async t => {
  const { readFile } = await import('node:fs/promises');
  const { grade } = await import('../src/evaluate.js');
  const fixture = async file => JSON.parse(await readFile(new URL('../examples/refunds/' + file, import.meta.url)));
  const suite = await fixture('grounding-controls.json');
  const { rows } = await fixture('grounding-judge-replay.json');
  const seen = new Set();
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    const pair = suite.pairs.find(item => item.input === payload.input);
    assert.ok(payload.reference.includes(pair.requiredPoint));
    const saved = rows.find(item => item.id === pair.id && item.output === payload.output);
    assert.ok(saved && !seen.has(saved));
    seen.add(saved);
    return Response.json({choices: [{message: {content: JSON.stringify(saved.judge)}}]});
  });
  for (const pair of suite.pairs) {
    for (const answer of pair.answers) {
      const result = await grade({ input: pair.input, context: suite.context, reference: pair.requiredPoint,
        policy: '退款处理流程', required: [], forbidden: [] }, { output: answer.output, tools: [] }, 'llm',
        { LLM_BASE_URL: 'https://fixture.invalid', LLM_API_KEY: 'fixture', JUDGE_MODEL: 'fixture' });
      assert.equal(result.passed, answer.expectedPassed);
      assert.equal(result.judge.policy.mustMet, answer.expectedMustMet);
      assert.deepEqual(result.judge.policy.unsupportedQuotes, answer.unsupportedQuotes);
      assert.equal(result.judge.policy.violationQuote, answer.violationQuote);
    }
  }
  assert.equal(seen.size, 6);
});

test('archived refund decision can be recomputed and rejects altered evidence', async () => {
  const { readFile } = await import('node:fs/promises');
  const { refundEvidence, verifyRun } = await import('../scripts/refund-evidence.mjs');
  const suite = JSON.parse(await readFile(new URL('../examples/refunds/suite.json', import.meta.url)));
  const {report,summary,dialogues,pairs} = await refundEvidence();
  assert.equal(summary.metrics.candidate.ttft,1374);
  assert.equal(summary.metrics.baseline.ttft,1703);
  assert.equal(summary.metrics.candidate.over,7);
  assert.equal(summary.metrics.baseline.over,5);
  assert.equal(summary.critical,6);
  assert.equal(summary.gatesPassed,8);
  assert.equal(report.run.passed,false);
  assert.equal(dialogues.length,5);
  assert.deepEqual(dialogues.flatMap(d => d.answers).filter(a=>a.unsupportedQuotes.length)
    .map(a=>[a.id,a.side]),[['MT-05','baseline']]);
  assert.equal(pairs.length,3);
  for(const p of pairs) assert.equal(p.answers.filter(a=>a.passed).length,1);
  for(const mutate of [
    r=>{r.snapshot[0].input='different question';},
    r=>{r.run.rows[0].candidate.attempts.pop();},
    r=>{r.run.performance.candidate.ttftP95=999;},
    r=>{r.run.gates[7].passed=true;},
    r=>{r.run.passed=true;}
  ]){
    const copy=structuredClone(report);
    mutate(copy);
    assert.throws(()=>verifyRun(copy,suite));
  }
});

test('paired retest keeps identical questions, judges every answer and prices each model separately', async t => {
  const {runStudy, analyze} = await import('../scripts/refund-retest.mjs');
  const original = globalThis.fetch, old = process.env.REFUND_EVAL_MODE;
  t.after(() => {
    globalThis.fetch = original;
    if (old === undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE = old;
  });
  const counts = {terra:0,luna:0,judge:0};
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.max_completion_tokens,640);
    assert.equal(body.reasoning_effort,'none');
    const usage = {prompt_tokens:200,completion_tokens:30};
    if (body.stream) {
      assert.ok(!JSON.parse(body.messages.at(-1).content).reference);
      counts[body.model === 'gpt-6-luna' ? 'luna':'terra']++;
      const part = JSON.stringify({usage,choices:[{delta:{content:'7天，订单详情'}}]});
      return new Response('data: '+part+'\n\ndata: [DONE]\n',{headers:{'Content-Type':'text/event-stream'}});
    }
    counts.judge++;
    assert.equal(body.model,'gpt-6.1-terra');
    assert.equal(body.response_format.type,'json_schema');
    const content = JSON.stringify({faithfulness:100,relevance:100,instruction:100,reasoning:'test',
      mustMet:true,violationQuote:'',unsupportedQuotes:[]});
    return Response.json({usage,choices:[{message:{content}}]});
  };
  const stub = globalThis.fetch;
  process.env.REFUND_EVAL_MODE = 'retest';
  await import('../scripts/refund-budget.mjs?test=retest');
  const study = await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'test-double'});
  assert.ok(study.complete);
  assert.deepEqual(counts,{terra:74,luna:37,judge:111});
  const result = analyze(study.rows);
  assert.equal(result.comparisons[0].performance.baseline.calls,32);
  assert.equal(result.comparisons[0].gates.length,9);
  assert.ok(Math.abs(result.comparisons[1].performance.costDelta+90)<1e-6);
  assert.equal(result.statistics.luna.followUpsPassed,5);
  for (const row of study.rows.filter(r=>r.variant==='luna').slice(0,2)) {
    row.metrics.ttftMs=1100;
    row.metrics.latencyMs=1300;
  }
  assert.equal(analyze(study.rows).comparisons[1].passed,false);
  assert.throws(()=>analyze(study.rows.slice(1)));
  await assert.rejects(fetch('https://api.openai.com/v1/chat/completions',{
    body:JSON.stringify({model:'gpt-6.1-terra',messages:[]})
  }),/limits/);
  globalThis.fetch = stub;
  process.env.REFUND_EVAL_MODE = 'confirm';
  await import('../scripts/refund-budget.mjs?test=confirm');
  const next = await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'test-double'},'confirm');
  assert.ok(next.complete);
  assert.equal(next.rows.length,129);
  const stats = analyze(next.rows,'confirm').statistics.scoped;
  assert.equal(stats.scopePassed,6);
  assert.equal(stats.criticalPasses,18);
  await assert.rejects(fetch('https://api.openai.com/v1/chat/completions',{
    body:JSON.stringify({model:'gpt-6-luna',stream:true,messages:[]})
  }),/limits/);
  globalThis.fetch = stub;
  process.env.REFUND_EVAL_MODE = 'context';
  await import('../scripts/refund-budget.mjs?test=context');
  const last = await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'test-double'},'context');
  assert.ok(last.complete);
  assert.equal(last.rows.length,129);
  assert.equal(analyze(last.rows,'context').statistics.context.scopePassed,6);
});

test('all API archives match their published snapshots and preserve the policy flags', async () => {
  const {archivedStudies,analyze} = await import('../scripts/refund-retest.mjs');
  const studies = await archivedStudies();
  assert.deepEqual(studies.map(s=>s.data.rows.length),[111,129,129,189,279,288,288,288]);
  assert.ok(studies.every(s=>s.summary.comparisons.every(c=>c.gates.length===(['v7','v8','v9','v91'].includes(s.phase)?12:9))));
  const [first,second,last] = studies;
  assert.equal(first.summary.statistics.luna.ungrounded,1);
  assert.equal(first.summary.statistics.luna.followUpsUngrounded,1);
  assert.equal(second.summary.statistics.scoped.followUpsPassed,4);
  assert.equal(second.summary.statistics.scoped.scopePassed,6);
  assert.equal(second.summary.comparisons[1].passed,false);
  const rows = structuredClone(last.data.rows);
  rows[0].score = -1;
  assert.throws(()=>analyze(rows,'context'));
});

test('V6 real run separates its nine release checks, new-case failures and audit findings', async ()=>{
  const {archivedStudies} = await import('../scripts/refund-retest.mjs');
  const {phase,data,summary}=(await archivedStudies()).find(study=>study.phase==='v6');
  assert.equal(phase,'v6');
  assert.equal(data.info.runId,'49717658853');
  const {comparisons,statistics,verification:v}=summary;
  assert.equal(comparisons[1].passed,true);
  assert.ok(comparisons[1].gates.every(g=>g.passed));
  assert.deepEqual([statistics.v2.passed,statistics.context.passed,statistics.v6.passed],[20,18,20]);
  assert.deepEqual([statistics.v2.unseenPassed,statistics.context.unseenPassed,statistics.v6.unseenPassed],[18,18,16]);
  assert.equal(comparisons[1].performance.candidate.ttftP95,780);
  assert.equal(comparisons[1].performance.candidate.latencyP95,1038);
  const replies=data.rows.filter(r=>r.variant==='v6');
  assert.deepEqual(replies.filter(r=>!r.passed).map(r=>r.id),['NV-01','NV-03','NV-04','NV-11']);
  assert.deepEqual(replies.filter(r=>r.judge.policy.unsupportedQuotes.length).map(r=>r.id),['RF-11','NV-11']);
  assert.equal(data.reviews.flatMap(r=>r.ratings).length,90);
  assert.equal(v.replays.stable,24);
  assert.equal(v.details.filter(g=>g.review).length,3);
  assert.ok(v.details.every(g=>!g.split));
  assert.deepEqual([v.original.correct,v.checklist.correct],[6,6]);
  const disputed=v.details.filter(g=>g.source==='control' && g.expected===null);
  assert.equal(disputed.length,2);
  assert.ok(disputed.every(g=>g.id==='RF-16' && !g.passes.some(Boolean)));
  assert.equal(summary.estimatedUsd.toFixed(6),'0.306222');
});

test('judge consistency checks separate score swings, evidence changes, pass splits and calibration errors', async () => {
  const { consistency, identicalReplies } = await import('../scripts/refund-audit.mjs');
  const { archivedStudies } = await import('../scripts/refund-retest.mjs');
  const rating=(score,passed=true,unsupportedQuotes=[])=>({score,passed,judge:{policy:{mustMet:true,violationQuote:'',unsupportedQuotes}}});
  assert.ok(!consistency([rating(100),rating(99)]).review);
  assert.ok(consistency([rating(100),rating(90)]).review);
  assert.ok(consistency([rating(100),rating(100,false)]).split);
  assert.ok(consistency([rating(100),rating(100,true,['x'])]).evidence);
  assert.ok(consistency([rating(100),rating(100)],false).mismatch);
  const archive=await archivedStudies();
  const historical=identicalReplies(archive.slice(0,3));
  assert.equal(historical.length,17);
  assert.deepEqual(historical.filter(g=>g.split).map(g=>g.id),['RF-16']);
  assert.deepEqual(historical.find(g=>g.split).observations.map(o=>o.mustMet),[true,false]);
  const example=archive[0].data.rows[0];
  const study=(dataset,rubric)=>({phase:'retest',data:{design:{dataset,judge:'test',rubric},rows:[example]}});
  assert.equal(identicalReplies([study('a'),study('b')]).length,0);
  assert.equal(identicalReplies([study('a','one'),study('a','two')]).length,0);
});

test('V6 fixed plan audits identical replies, excludes new cases from main gates and enforces call budget',async t=>{
  const {analyze,verifyStudy} = await import('../scripts/refund-retest.mjs');
  const original=globalThis.fetch, old=process.env.REFUND_EVAL_MODE;
  t.after(()=>{
    globalThis.fetch=original;
    if(old===undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE=old;
  });
  const {offlineRecord}=await import('./refund-v6-fixture.mjs');
  const record=await offlineRecord();
  const {summary}=verifyStudy(record,'v6');
  assert.throws(()=>verifyStudy({...record,complete:false},'v6'));
  assert.throws(()=>verifyStudy({...record,design:{...record.design,unseen:'modified'}},'v6'));
  assert.throws(()=>verifyStudy({...record,design:{...record.design,rubric:'modified'}},'v6'));
  assert.equal(summary.comparisons[1].base,'v2');
  assert.equal(summary.comparisons[1].test,'v6');
  assert.equal(summary.statistics.v6.unseenPassed,0);
  assert.equal(summary.statistics.v6.passed,20);
  assert.equal(summary.statistics.v6.criticalPasses,18);
  assert.equal(summary.comparisons[1].performance.candidate.calls,32);
  assert.equal(summary.verification.replays.stable,24);
  assert.equal(summary.verification.original.labeled,6);
  assert.equal(summary.verification.original.correct,3);
  assert.ok(summary.auditUsd>0);
  assert.throws(()=>analyze(record.rows,'v6',record.reviews.slice(1)));
  record.reviews[0].output+='edited';
  assert.throws(()=>analyze(record.rows,'v6',record.reviews));
  await assert.rejects(fetch('https://api.openai.com/v1/chat/completions',{
    body:JSON.stringify({model:'gpt-6-luna',stream:true,messages:[]})
  }),/limits/);
});

test('V6 fails closed on a rejected key and never publishes provider messages',async t=>{
  const {runStudy} = await import('../scripts/refund-retest.mjs');
  const original=globalThis.fetch, old=process.env.REFUND_EVAL_MODE;
  t.after(()=>{
    globalThis.fetch=original;
    if(old===undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE=old;
  });
  let sent=0;
  globalThis.fetch=async ()=>Response.json({error:{
    message:'never echo',code:++sent===1?'invalid_api_key':'never echo'}},{status:401});
  process.env.REFUND_EVAL_MODE='v6';
  await import('../scripts/refund-budget.mjs?test=bad-key');
  for (const category of ['invalid_api_key','authentication_failed']) {
    const result=await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'stub'},'v6');
    assert.equal(result.complete,false);
    assert.equal(result.rows.length,1);
    assert.equal(result.rows[0].category,category);
    assert.doesNotMatch(JSON.stringify(result),/never echo/);
  }
  assert.equal(sent,2);
});

test('V6 reserves for concurrent calls and stops before its estimated dollar limit', async t=>{
  const {runStudy} = await import('../scripts/refund-retest.mjs');
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;});
  let microdollars=0,requests=0;
  globalThis.fetch=async (url,init)=>{
    const body=JSON.parse(init.body);
    const usage={prompt_tokens:3000,completion_tokens:600};
    requests++;
    microdollars+=body.model==='gpt-6-luna'?600:6000;
    const content=body.stream?'订单详情，7 天。':JSON.stringify({
      faithfulness:100,relevance:100,instruction:100,reasoning:'offline',
      mustMet:true,violationQuote:'',unsupportedQuotes:[]
    });
    return Response.json({usage,choices:[{message:{content}}]});
  };
  const study=await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'stub'},'v6');
  assert.equal(study.complete,false);
  assert.ok(requests<468);
  assert.ok(microdollars>450000 && microdollars<=500000);
  assert.equal(study.reviews,undefined);
});

test('V7 measures generalization on a separate frozen batch without weakening any original checks',async t=>{
  const {verifyStudy,v7Fixtures}=await import('../scripts/refund-retest.mjs');
  const original=globalThis.fetch,old=process.env.REFUND_EVAL_MODE;
  t.after(()=>{
    globalThis.fetch=original;
    if(old===undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE=old;
  });
  const {offlineRecord}=await import('./refund-v6-fixture.mjs');
  const record=await offlineRecord('v7');
  const {design,rows,reviews}=record;
  const assess=()=>verifyStudy(record,'v7').summary;
  const official=()=>assess().comparisons[1];
  assert.equal(design.unseen,'03c8ee6cb3cdc2248790e75034cd5df06eab85c251353ad4f70c8bbc443dc561');
  assert.equal(v7Fixtures.unseen.cases.length,30);
  assert.ok(v7Fixtures.unseen.cases.every(q=>!design.variants.v7.prompt.includes(q.reference)));
  assert.equal(reviews.length,38);
  assert.ok(reviews.some(g=>g.id.startsWith('GN-')));
  assert.ok(official().gates.slice(0,9).every(g=>g.passed));
  assert.equal(official().gates.length,12);
  assert.equal(official().passed,false);
  assert.equal(official().performance.candidate.calls,32);
  const setPasses=(key,prefix,count)=>{
    rows.filter(t=>t.variant===key && t.id.startsWith(prefix)).forEach((r,i)=>{
      r.passed=r.judge.policy.mustMet=i<count;
      r.failedConditions=r.passed?[]:['未覆盖全部必答点'];
    });
  };
  setPasses('v2','GN-',27);
  setPasses('v7','GN-',27);
  setPasses('v7','NV-',18);
  assert.equal(official().passed,true);
  assert.deepEqual(official().gates.slice(9).map(g=>[g.actual,g.minimum,g.total]),[[18,18,20],[27,27,30],[27,27,30]]);
  assert.deepEqual(assess().statistics.v7.breakdown.map(b=>b.total),[5,5,5,5,5,5]);
  setPasses('v2','GN-',28);
  assert.equal(official().passed,false);
  assert.deepEqual(official().gates.slice(9).map(g=>g.passed),[true,true,false]);
  setPasses('v2','GN-',26);
  setPasses('v7','GN-',26);
  assert.deepEqual(official().gates.slice(9).map(g=>g.passed),[true,false,true]);
  setPasses('v7','GN-',30);
  setPasses('v7','NV-',17);
  assert.deepEqual(official().gates.slice(9).map(g=>g.passed),[false,true,true]);
  assert.equal(official().passed,false);
  assert.throws(()=>verifyStudy({...record,design:{...design,generalization:{minFresh:0}}},'v7'));
  assert.throws(()=>verifyStudy({...record,rows:rows.slice(1)},'v7'));
  await assert.rejects(fetch('https://api.openai.com/v1/chat/completions',{
    body:JSON.stringify({model:'gpt-6-luna',stream:true,messages:[]})
  }),/limits/);
});

test('live V7 results pass the three generalization checks but retain the critical miss and timing failures', async ()=>{
  const {archivedStudies}=await import('../scripts/refund-retest.mjs');
  const {phase,summary,data}=(await archivedStudies()).find(s=>s.phase==='v7');
  assert.equal(phase,'v7');
  assert.equal(data.info.runId,'49729078890');
  const official=summary.comparisons[1];
  assert.equal(official.base,'v2');
  assert.equal(official.test,'v7');
  assert.equal(official.passed,false);
  assert.deepEqual(official.gates.map(g=>g.passed),[true,false,true,false,true,false,false,false,true,true,true,true]);
  assert.deepEqual(official.gates.slice(9).map(g=>[g.actual,g.minimum,g.total]),[[20,18,20],[29,27,30],[29,28,30]]);
  const stats=summary.statistics;
  assert.deepEqual([stats.v2.unseenPassed,stats.v6.unseenPassed,stats.v7.unseenPassed],[28,28,29]);
  assert.deepEqual(stats.v7.breakdown.map(b=>b.passed),[5,5,5,5,4,5]);
  assert.equal(stats.v7.criticalPasses,17);
  assert.deepEqual(data.rows.filter(r=>r.variant==='v7'&&!r.passed).map(r=>[r.id,r.repeat]),[['RF-07',2],['GN-25',1]]);
  assert.equal(official.performance.candidate.ttftP95,2267);
  assert.equal(official.performance.candidate.latencyP95,2567);
  assert.equal(data.reviews.flatMap(g=>g.ratings).length,90);
  assert.equal(summary.verification.replays.stable,23);
  assert.deepEqual(summary.verification.details.filter(g=>g.split).map(g=>g.id),['NV-11','RF-16']);
  assert.equal(summary.estimatedUsd.toFixed(7),'0.4152167');
});

test('V8 keeps the 12 checks independent of 84 additional matched latency samples',async t=>{
  const {verifyStudy,v8Fixtures}=await import('../scripts/refund-retest.mjs');
  const original=globalThis.fetch,old=process.env.REFUND_EVAL_MODE;
  t.after(()=>{
    globalThis.fetch=original;
    if(old===undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE=old;
  });
  const {offlineRecord}=await import('./refund-v6-fixture.mjs');
  const record=await offlineRecord('v8');
  const {rows,design,timings}=record;
  const assess=(changes={})=>verifyStudy({...record,...changes},'v8').summary;
  const {timing,comparisons,statistics}=assess();
  assert.equal(design.unseen,'4f58db7f475517a72a029c8af5ed01f4c76102ab414477fcc2b195842c45a72f');
  assert.ok(design.variants.v8.prompt.length<design.variants.v7.prompt.length);
  assert.equal(design.variants.v8.model,design.variants.v7.model);
  assert.equal(v8Fixtures.unseen.cases.length,30);
  assert.deepEqual(design.diagnosticIds,['GN-03','GN-14','GN-25']);
  assert.equal(rows.length,288);
  assert.equal(timings.length,84);
  assert.deepEqual(timing.windows.map(w=>w.official),[11,11,10]);
  for(const v of ['v2','v7','v8']) {
    assert.deepEqual(timing.windows.map(w=>w.stats[v].calls),[20,20,20]);
    assert.equal(timing.pooled.stats[v].calls,60);
    assert.deepEqual(rows.filter(r=>r.variant===v&&r.id==='RF-07').map(r=>r.repeat),[1,2,3]);
    assert.equal(statistics[v].unseenPassed,0);
    assert.equal(statistics[v].previousPassed,20);
  }
  const official=comparisons[1];
  assert.equal(official.performance.candidate.calls,32);
  assert.equal(official.gates.length,12);
  assert.deepEqual(official.gates.slice(9).map(g=>[g.actual,g.minimum,g.total]),[[20,18,20],[0,27,30],[0,0,30]]);
  assert.equal(official.passed,false);
  assert.throws(()=>assess({timings:timings.slice(1)}));
  assert.throws(()=>assess({timings:timings.with(0,timings[1])}));
  assert.throws(()=>assess({design:{...design,windows:design.windows.toReversed()}}));
  for(const r of timings.filter(r=>r.variant==='v8')) {
    r.metrics.latencyMs=r.metrics.ttftMs=9999;
  }
  assert.equal(assess().timing.pooled.stats.v8.ttftP95,9999);
  assert.deepEqual(assess().comparisons[1],official);
  await assert.rejects(fetch('https://api.openai.com/v1/chat/completions',{
    body:JSON.stringify({model:'gpt-6-luna',stream:true,messages:[]})
  }),/limits/);
});

test('V8 does not start a timing window if the first retained request fails',async t=>{
  const {runStudy,verifyStudy}=await import('../scripts/refund-retest.mjs');
  const original=globalThis.fetch,old=process.env.REFUND_EVAL_MODE;
  t.after(()=>{
    globalThis.fetch=original;
    if(old===undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE=old;
  });
  let sent=0;
  globalThis.fetch=async ()=>{
    sent++;
    return Response.json({error:{code:'invalid_api_key',message:'private diagnostic'}},{status:401});
  };
  process.env.REFUND_EVAL_MODE='v8';
  await import('../scripts/refund-budget.mjs?test=v8-bad-key');
  const result=await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'stub'},'v8');
  assert.equal(sent,1);
  assert.deepEqual(result.timings,[]);
  assert.equal(result.rows.filter(Boolean).length,1);
  assert.equal(result.rows.find(Boolean).category,'invalid_api_key');
  assert.doesNotMatch(JSON.stringify(result),/private diagnostic/);
  assert.throws(()=>verifyStudy(result,'v8'),/Incomplete study/);
});

test('live V8 results reproduce the release decision and the separate timing windows',async ()=>{
  const {archivedStudies}=await import('../scripts/refund-retest.mjs');
  const {phase,data,summary}=(await archivedStudies()).find(s=>s.phase==='v8');
  assert.equal(phase,'v8');
  assert.equal(data.info.runId,'49736449976');
  assert.equal(data.info.commit,'e7092b6c0c6cacc3a7e6a27b70e8ab99f2e31408');
  const official=summary.comparisons[1];
  assert.deepEqual([official.base,official.test,official.passed],['v2','v8',false]);
  assert.deepEqual(official.gates.map(g=>g.passed),[true, true, true, true, true, true, true, false, true, true, true, false]);
  assert.deepEqual(official.gates.slice(9).map(g=>[g.actual,g.minimum,g.total]),[[20, 18, 20], [28, 27, 30], [28, 30, 30]]);
  const {ttftP95,latencyP95,calls}=official.performance.candidate;
  assert.deepEqual([ttftP95,latencyP95,calls],[1086,1490,32]);
  const {windows,pooled}=summary.timing;
  assert.ok(windows.slice(1).every((w,i)=>w.start>windows[i].end));
  assert.deepEqual(windows.map(w=>w.stats.v8.ttftP95),[1489, 855, 692]);
  assert.deepEqual([pooled.faster,pooled.ties,pooled.medianDelta],[44, 0, -107.5]);
  assert.equal(summary.statistics.v8.criticalPasses,18);
  assert.equal(summary.verification.replays.stable,24);
  assert.equal(summary.estimatedUsd.toFixed(7),'0.4500134');
});

test('V9 separates targeted V8 replays from unseen cases and enforces spaced windows',async t=>{
  const {verifyStudy,studyDesign,v9Fixtures}=await import('../scripts/refund-retest.mjs');
  const original=globalThis.fetch,old=process.env.REFUND_EVAL_MODE;
  t.after(()=>{
    globalThis.fetch=original;
    if(old===undefined) delete process.env.REFUND_EVAL_MODE;
    else process.env.REFUND_EVAL_MODE=old;
  });
  const {offlineRecord}=await import('./refund-v6-fixture.mjs');
  const record=await offlineRecord('v9');
  const {design,rows,timings,reviews}=record;
  const assess=(changes={})=>verifyStudy({...record,...changes},'v9').summary;
  const {comparisons,timing}=assess();
  const prior=studyDesign('v8');
  assert.deepEqual(design.limits,prior.limits);
  assert.deepEqual(design.generalization,prior.generalization);
  assert.deepEqual(design.variants.v8,prior.variants.v8);
  assert.equal(design.variants.v9.model,prior.variants.v8.model);
  assert.equal(design.unseen,'cddc046881062a85fcb5a789d8b635fe261adaf9c7317619c22469ed955909b6');
  assert.equal(design.diagnostics,prior.unseen);
  assert.deepEqual(design.diagnosticIds,['HX-01','HX-06','HX-08']);
  assert.equal(v9Fixtures.unseen.cases.length,30);
  assert.equal(design.minWindowSpacingMs,240000);
  assert.deepEqual([rows.length,timings.length,reviews.flatMap(r=>r.ratings).length],[288,84,90]);
  for (const key of ['v2','v8','v9']) {
    assert.equal(rows.filter(r=>r.variant===key&&r.id.startsWith('JT-')).length,30);
    assert.equal(timing.pooled.stats[key].calls,60);
    for (const id of ['SC-01','HX-01','HX-08']) {
      assert.ok(reviews.some(g=>g.source==='replay'&&g.id===id&&rows[g.index].variant===key));
    }
  }
  assert.deepEqual(timing.windows.map(w=>w.official),[11,11,10]);
  assert.ok(timing.windows.slice(1).every((w,i)=>w.start-timing.windows[i].start>=240000));
  assert.equal(comparisons[1].gates.length,12);
  assert.equal(comparisons[1].performance.candidate.calls,32);
  assert.deepEqual(comparisons[1].gates.slice(-3).map(g=>[g.actual,g.minimum,g.total]),[[20,18,20],[0,27,30],[0,0,30]]);
  assert.throws(()=>assess({design:{...design,minWindowSpacingMs:0}}));
  const compressed=structuredClone(record);
  for(const r of [...compressed.rows,...compressed.timings]) r.metrics.startedAt=1;
  assert.throws(()=>assess(compressed),/compressed windows/);
  const measured=[...rows.filter(r=>r.id.startsWith('RF-')),...timings];
  for (const r of measured) {
    const ms={v2:10,v8:1100,v9:100}[r.variant];
    Object.assign(r.metrics,{ttftMs:ms,headersMs:ms-1,latencyMs:ms+30});
  }
  const {pooled}=assess().timing;
  assert.equal(pooled.faster,60);
  assert.equal(pooled.medianDelta,-1000);
  assert.equal(pooled.stats.v8.headersOver1s,60);
  assert.equal(pooled.stats.v9.over1s,0);
  await assert.rejects(fetch('https://api.openai.com/v1/chat/completions',{
    body:JSON.stringify({model:'gpt-6-luna',stream:true,messages:[]})
  }),/limits/);
});

test('live V9 results reproduce the release decision and the separate timing windows',async ()=>{
  const {archivedStudies}=await import('../scripts/refund-retest.mjs');
  const {phase,data,summary}=(await archivedStudies()).find(s=>s.phase==='v9');
  assert.equal(phase,'v9');
  assert.equal(data.info.runId,'49739550373');
  assert.equal(data.info.commit,'cd7e8b0bb0a0901e8d90436c9bb628f6f37283d9');
  const official=summary.comparisons[1];
  assert.deepEqual([official.base,official.test,official.passed],['v2','v9',false]);
  assert.deepEqual(official.gates.map(g=>g.passed),[true, true, true, true, true, true, true, false, true, true, true, true]);
  assert.deepEqual(official.gates.slice(9).map(g=>[g.actual,g.minimum,g.total]),[[20, 18, 20], [28, 27, 30], [28, 27, 30]]);
  const {ttftP95,latencyP95,calls}=official.performance.candidate;
  assert.deepEqual([ttftP95,latencyP95,calls],[1088,1249,32]);
  const {windows,pooled}=summary.timing;
  assert.ok(windows.slice(1).every((w,i)=>w.start>windows[i].end && w.start-windows[i].start>=240000));
  assert.deepEqual(windows.map(w=>w.stats.v9.ttftP95),[848, 904, 663]);
  assert.deepEqual([pooled.faster,pooled.ties,pooled.medianDelta],[34, 0, -49.5]);
  assert.equal(summary.statistics.v9.criticalPasses,18);
  assert.equal(summary.verification.replays.stable,23);
  assert.equal(summary.estimatedUsd.toFixed(7),'0.4547800');
});

test('published report validates each timed plan against its own frozen run',async ()=>{
  const {refundEvidence}=await import('../scripts/refund-evidence.mjs');
  const {checkRefundReport}=await import('../scripts/check-public.mjs');
  const evidence=await refundEvidence();
  checkRefundReport(evidence);
  assert.throws(()=>checkRefundReport({...evidence,v8Plan:evidence.v9Plan}));
});

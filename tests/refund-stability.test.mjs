import test from 'node:test';
import assert from 'node:assert/strict';
import { experiment } from '../scripts/refund-v91.mjs';
import { blocks } from '../scripts/refund-stability.mjs';
import { layout, studyDesign, verifyStudy } from '../scripts/refund-retest.mjs';

const env={LLM_API_KEY:'stub',LLM_BASE_URL:'https://api.openai.com/v1'};
const info={runId:'1',commit:'0'.repeat(40),started:'2026-12-16T00:00:00Z'};
const verify=d=>verifyStudy(d,'v91').summary;
test('96 fixed calls per arm, grading isolated, exact per-window and pooled bounds',async t=>{
  let generated=0,judged=0,fresh=0,offset=0;
  const now=Date.now;
  t.mock.method(Date,'now',()=>now()+offset);
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const body=JSON.parse(init.body);
    const usage={prompt_tokens:200,completion_tokens:30};
    if(body.stream) {
      assert.equal(judged,0);
      generated++;
      const part=JSON.stringify({usage,choices:[{delta:{content:'订单详情，7 天。'}}]});
      return new Response('data: '+part+'\n\ndata: [DONE]\n',{headers:{'Content-Type':'text/event-stream'}});
    }
    assert.equal(generated,480);
    judged++;
    const input=JSON.parse(body.messages[1].content);
    assert.ok(!('variant' in input || 'passed' in input || 'score' in input));
    const content=JSON.stringify({faithfulness:100,relevance:100,instruction:100,reasoning:'offline',
      mustMet:true,violationQuote:'',unsupportedQuotes:[]});
    return Response.json({usage,choices:[{message:{content}}]});
  });
  const client=config=>({
    close(){assert.deepEqual(config,{pool:false,concurrency:4});},
    send(url,init,trace){fresh++;Object.assign(trace,{reused:false,setupMs:0});return fetch(url,init);}
  });
  const d=await experiment(env,info,{pause:async ms=>{offset+=ms;},client});
  assert.deepEqual([generated,judged,fresh],[480,378,160]);
  assert.deepEqual(d.design.variants.v91,studyDesign('v9').variants.v9);
  const s=verify(d);
  const c=s.comparisons[1];
  assert.deepEqual([c.base,c.test,c.gates.length,c.performance.candidate.ttftCalls],['v2','v91',12,96]);
  assert.equal(s.statistics.v91.unseenPassed,30);
  assert.equal(s.verification.replays.groups,24);
  assert.equal(s.timing.pooled.v91.passed,true);
  for(const mutate of [
    x=>x.timings.pop(),x=>x.timings[0]=x.timings[1],x=>x.timings[0].metrics.ttftMs=null,
    x=>x.rows[0].judgedAt=1,x=>x.design.minWindowSpacingMs=0,
    x=>x.rows.find(r=>r.variant==='v91').metrics.reused=true,
    x=>x.rows[0].error=true,x=>x.design.limits.maxTtftP95=1200
  ]) {
    const changed=structuredClone(d);
    mutate(changed);
    assert.throws(()=>verify(changed));
  }
  // Keep the batch chronology valid when injecting a synthetic slow window.
  let clock=1700000000000,offsetIndex=0;
  for(const {tasks} of blocks(layout('v91').plan)) {
    for(const [i,t] of tasks.entries()) {
      if(i%4===0) clock+=12000;
      const r=t.graded?d.rows[t.index]:d.timings[offsetIndex++];
      r.metrics.startedAt=clock;
    }
  }
  for(const r of d.rows) {
    if(!r.window) r.metrics.startedAt=clock+12000;
    r.judgedAt=clock+24000;
  }
  const selected=d.timings.filter(r=>r.variant==='v91'&&r.window===1);
  const slow=(r,ms)=>Object.assign(r.metrics,{ttftMs:ms,latencyMs:ms});
  slow(selected[0],1001);
  slow(selected[1],1000);
  assert.equal(verify(d).timing.pooled.v91.passed,true);
  slow(selected[1],1001);
  const failed=verify(d);
  assert.equal(failed.timing.pooled.v91.withinLimit,true);
  assert.equal(failed.timing.pooled.v91.passed,false);
  assert.equal(failed.comparisons[1].gates.find(g=>g.windows).passed,false);
  assert.equal(failed.comparisons[1].passed,false);
});

test('V9.1 abandons a failed first batch without a retry, a verdict or grading',async t=>{
  let sent=0,closed=0;
  t.mock.method(globalThis,'fetch',async (_,init)=>{
    assert.ok(JSON.parse(init.body).stream);
    sent++;
    throw Error('incomplete');
  });
  const client=()=>({close(){closed++;},send(){assert.fail('Late candidate request');}});
  await assert.rejects(experiment(env,info,{client}),/incomplete/);
  assert.deepEqual([sent,closed],[4,1]);
});

test('V9.1 preselects each graded slot once, keeping the same 32 slots per window',()=>{
  const {plan,design}=layout('v91');
  const schedule=blocks(plan);
  assert.deepEqual(design.variants.v9,design.variants.v91);
  assert.deepEqual(design.limits,studyDesign('v9').limits);
  assert.deepEqual(design.generalization,studyDesign('v9').generalization);
  const signature=t=>t.id+'#'+t.repeat;
  const slots=design.stability.cases.map(signature).sort();
  assert.equal(new Set(slots).size,32);
  for(const variant of Object.keys(design.variants)) {
    const groups=schedule.filter(g=>g.variant===variant);
    assert.deepEqual(groups.map(g=>g.window),[1,2,3]);
    for(const g of groups) assert.deepEqual(g.tasks.map(signature).sort(),slots);
    const scored=groups.flatMap(g=>g.tasks.filter(t=>t.graded));
    assert.deepEqual(scored.map(signature).sort(),slots);
    assert.deepEqual(groups.map(g=>g.tasks.filter(t=>t.graded).length),[11,11,10]);
  }
});

test('live V9.1 passes all checks, with a separate scope miss and two flagged answers',async ()=>{
  const {archivedStudies}=await import('../scripts/refund-retest.mjs');
  const {data,summary}= (await archivedStudies()).find(s=>s.phase==='v91');
  assert.equal(data.info.runId,'49747174848');
  assert.equal(data.info.commit,'67c1e348e07294663fb238ddd2ebfe1e3b2dc262');
  const official=summary.comparisons[1];
  assert.deepEqual([official.base,official.test,official.passed],['v2','v91',true]);
  assert.equal(official.gates.filter(g=>g.passed).length,12);
  assert.deepEqual(official.gates.slice(9).map(g=>[g.actual,g.minimum,g.total]),[[20,18,20],[30,27,30],[30,28,30]]);
  assert.equal(summary.verification.replays.stable,24);
  const timed=[...data.rows,...data.timings].filter(r=>r.variant==='v91'&&r.window);
  assert.equal(timed.length,96);
  assert.equal(Math.max(...timed.map(r=>r.metrics.ttftMs)),879);
  assert.deepEqual(summary.timing.windows.map(w=>w.stats.v91.ttftP95),[768,836,671]);
  assert.equal(summary.timing.pooled.v9.ttftP95,642);
  const p=official.performance.candidate;
  assert.deepEqual([p.calls,p.ttftCalls,p.gradedTtftP95,p.ttftP95,p.latencyP95],[32,96,671,718,935]);
  assert.equal(summary.estimatedUsd.toFixed(7),'0.4612954');
  const replies=data.rows.filter(r=>r.variant==='v91');
  assert.deepEqual(replies.filter(r=>!r.passed).map(r=>r.id),['SC-01']);
  assert.deepEqual(replies.filter(r=>r.judge.policy.unsupportedQuotes.length).map(r=>r.id),['RF-17','NV-17']);
});

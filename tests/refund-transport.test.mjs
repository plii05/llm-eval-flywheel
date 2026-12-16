import test from 'node:test';
import assert from 'node:assert/strict';
import { runTransport, verifyTransport } from '../scripts/refund-transport.mjs';
import { studyDesign } from '../scripts/refund-retest.mjs';

const env={LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'local-test'};
const info={runId:'123',commit:'0'.repeat(40)};

test('V9 transport uses matched 32-call blocks with real reuse flags and no grading or warmup exclusions',async t=>{
  const original=Date.now;
  let offset=0,calls=0,closed=0;
  t.mock.method(Date,'now',()=>original()+offset);
  const v9=studyDesign('v9').variants.v9;
  const client=({pool,concurrency})=>{
    let sent=0;
    return {
      close(){closed++;},
      async send(url,init,trace) {
        assert.equal(url,'https://api.openai.com/v1/chat/completions');
        const {model,stream,messages}=JSON.parse(init.body);
        assert.equal(model,v9.model);
        assert.equal(messages[0].content,v9.prompt);
        assert.equal(stream,true);
        assert.deepEqual(Object.keys(JSON.parse(messages.at(-1).content)).sort(),['context','input']);
        calls++;
        trace.reused=pool && sent>=concurrency;
        trace.setupMs=0;
        sent++;
        const part=JSON.stringify({usage:{prompt_tokens:210,completion_tokens:30},choices:[{delta:{content:'offline only'}}]});
        return new Response('data: '+part+'\n\ndata: [DONE]\n',{headers:{'Content-Type':'text/event-stream'}});
      }
    };
  };
  const data=await runTransport(env,info,{client,pause:async ms=>{offset+=ms;}});
  assert.deepEqual([calls,closed,data.rows.length],[512,16,512]);
  assert.doesNotMatch(JSON.stringify(data),/local-test|offline only|Bearer /);
  const summary=verifyTransport(data);
  assert.deepEqual(Object.values(summary.pooled).map(a=>[a.calls,a.reused]),[[128,0],[128,124],[128,0],[128,112]]);
  for(const arm of Object.keys(summary.pooled)) {
    const subset=data.rows.filter(r=>r.arm===arm);
    assert.equal(new Set(subset.map(r=>r.id)).size,20);
    assert.equal(new Set(subset.map(r=>r.position)).size,4);
    assert.equal(subset.filter(r=>r.id==='RF-01').length,12);
  }
  for(const r of data.rows) {
    const slow=r.arm==='new1' && r.id==='RF-01';
    Object.assign(r.metrics,{headersMs:slow?1050:450,ttftMs:slow?1100:500,latencyMs:1200});
  }
  const {pooled,contrasts}=verifyTransport(data);
  assert.equal(pooled.new1.over1s,12);
  assert.equal(pooled.new1.ttftP95,1100);
  assert.equal(pooled.pool1.windowsWithinLimit,4);
  assert.equal(contrasts[0].faster,12);
  assert.throws(()=>verifyTransport({...data,rows:data.rows.slice(1)}));
  assert.throws(()=>verifyTransport({...data,rows:data.rows.with(0,data.rows[1])}));
  data.rows[0].metrics.reused=true;
  assert.throws(()=>verifyTransport(data));
  data.rows[0].metrics.reused=false;
  data.rows[1].metrics.headersMs=9999;
  assert.throws(()=>verifyTransport(data));
});

test('V9 transport stops on first API failure and never prints provider details',async ()=>{
  let sent=0,closed=0;
  const client=()=>({
    close(){closed++;},
    send(){sent++;throw Error('provider text');}
  });
  await assert.rejects(runTransport(env,info,{client}),{message:'Incomplete batch at request 1'});
  assert.deepEqual([sent,closed],[1,1]);
});

test('live transport archive preserves timings and keeps the V9 release decision separate',async ()=>{
  const {refundEvidence}=await import('../scripts/refund-evidence.mjs');
  const {studies,transport}=await refundEvidence();
  const {data,summary}=transport;
  const v9=studies.find(s=>s.phase==='v9');
  const official=v9.summary.comparisons[1];
  assert.equal(official.passed,false);
  assert.equal(official.performance.candidate.ttftP95,1088);
  assert.equal(data.info.runId,'49743331906');
  assert.equal(data.info.commit,'647a0cefda92d022c8a0da10f9cd9e1ce6c37f3a');
  assert.equal(data.plan.dataset,v9.data.design.dataset);
  const arms=['new1','pool1','new4','pool4'];
  assert.equal(data.rows.length,512);
  assert.equal(summary.estimatedUsd,0.0217608);
  assert.deepEqual(arms.map(k=>summary.pooled[k].reused),[0, 124, 0, 112]);
  assert.deepEqual(arms.map(k=>summary.pooled[k].ttftP95),[932, 637, 616, 875]);
  assert.deepEqual(arms.map(k=>summary.pooled[k].windowsWithinLimit),[2, 4, 4, 4]);
  const changed=structuredClone(data);
  changed.plan.limitMs=2000;
  assert.throws(()=>verifyTransport(changed));
  changed.plan.limitMs=1000;
  for(const r of changed.rows) r.metrics.startedAt=1;
  assert.throws(()=>verifyTransport(changed));
});

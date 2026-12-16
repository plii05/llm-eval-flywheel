// A latency-only experiment. It cannot score replies, authorize a rollout or edit V9.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { Agent, request } from 'node:https';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { modelResponse, replayMessages } from '../src/evaluate.js';
import { studyDesign } from './refund-retest.mjs';

const suite=JSON.parse(await readFile(new URL('../examples/refunds/suite.json',import.meta.url)));
const design=studyDesign('v9');
const {model,prompt}=design.variants.v9;
const digest=text=>createHash('sha256').update(text).digest('hex');
const endpoint='https://api.openai.com/v1';
const arms={
  new1:{concurrency:1,pool:false}, pool1:{concurrency:1,pool:true},
  new4:{concurrency:4,pool:false}, pool4:{concurrency:4,pool:true}
};
// Four-period balanced crossover. Each arm occupies each position once and
// immediately follows each other arm once. Never mix pools between blocks.
const order=[
  ['new1','pool1','pool4','new4'],['pool1','new4','new1','pool4'],
  ['new4','pool4','pool1','new1'],['pool4','new1','new4','pool1']
];
const questions=suite.cases.flatMap(sample=>Array.from(
  {length:sample.critical?design.limits.criticalRepeats:1},(_,i)=>({id:sample.id,repeat:i+1})))
  .sort((a,b)=>a.repeat-b.repeat);
const messages=new Map(suite.cases.map(s=>[s.id,replayMessages({...s,context:suite.context},prompt)]));
assert.equal(questions.length,32);
assert.equal(model,'gpt-6-luna');
assert.deepEqual(design.prices[model],{inputPrice:0.1,outputPrice:0.5});
const plan={
  version:'v9-transport-1',model,dataset:design.dataset,promptSha256:digest(prompt),
  requestsSha256:digest(JSON.stringify([...messages])),arms,order,questions,
  stream:true,maxCompletionTokens:640,reasoningEffort:'none',minSpacingMs:120000,
  limitMs:design.limits.maxTtftP95,maxCalls:512,maxUsd:0.10,prices:design.prices[model],
  client:'node:https',tlsSessionCache:false
};
const blocks=order.flatMap((keys,w)=>keys.map((arm,position)=>({
  window:w+1,position:position+1,arm,
  tasks:questions.map((_,i)=>questions[(i+7*w)%questions.length])
})));
const schedule=blocks.flatMap(({tasks,...block})=>tasks.map(t=>({...block,...t})));
assert.equal(schedule.length,plan.maxCalls);
const usd=({inputTokens,outputTokens})=>(inputTokens+5*outputTokens)/1e7;
const median=values=>{
  const sorted=values.toSorted((a,b)=>a-b);
  return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
};
const p95=values=>values.toSorted((a,b)=>a-b)[Math.ceil(values.length*.95)-1];

function summarize(rows) {
  const samples=rows.map(r=>r.metrics);
  const first=samples.map(m=>m.ttftMs);
  const header=samples.map(m=>m.headersMs);
  const slow=samples.filter(m=>m.ttftMs>plan.limitMs);
  return {
    calls:rows.length,reused:samples.filter(m=>m.reused).length,
    medianMs:median(first),ttftP95:p95(first),latencyP95:p95(samples.map(m=>m.latencyMs)),
    headersP95:p95(header),setupP95:p95(samples.map(m=>m.setupMs)),
    afterSetupP95:p95(samples.map(m=>m.ttftMs-m.setupMs)),
    over1s:slow.length,headersOver1s:slow.filter(m=>m.headersMs>plan.limitMs).length,
    afterSetupOver1s:slow.filter(m=>m.ttftMs-m.setupMs>plan.limitMs).length,
    withinLimit:p95(first)<=plan.limitMs
  };
}

export function verifyTransport(data) {
  assert.equal(data.complete,true);
  assert.deepEqual(data.plan,plan);
  assert.match(data.info.runId,/^\d+$/);
  assert.match(data.info.commit,/^[a-f0-9]{40}$/);
  assert.equal(data.rows.length,plan.maxCalls);
  let cost=0;
  for(const [i,r] of data.rows.entries()) {
    const {metrics:m,outputSha256,...key}=r;
    assert.deepEqual(key,schedule[i]);
    assert.match(outputSha256,/^[a-f0-9]{64}$/);
    assert.ok([m.startedAt,m.inputTokens,m.outputTokens].every(n=>Number.isSafeInteger(n)&&n>0));
    assert.ok(m.outputTokens<=plan.maxCompletionTokens && usd(m)<=.001);
    assert.ok([m.setupMs,m.headersMs,m.ttftMs,m.latencyMs].every(n=>Number.isSafeInteger(n)&&n>=0));
    assert.ok(m.setupMs<=m.headersMs && m.headersMs<=m.ttftMs && m.ttftMs<=m.latencyMs);
    assert.equal(typeof m.reused,'boolean');
    assert.ok(!m.reused || (arms[r.arm].pool && m.setupMs===0 && i%32>=arms[r.arm].concurrency));
    cost+=usd(m);
  }
  assert.ok(cost<=plan.maxUsd);
  const windows=order.map((keys,index)=>{
    const subset=data.rows.filter(r=>r.window===index+1);
    const stats=Object.fromEntries(keys.map(arm=>{
      const group=subset.filter(r=>r.arm===arm);
      const c=arms[arm].concurrency;
      for(let i=c;i<group.length;i+=c) {
        const prior=group.slice(i-c,i).map(r=>r.metrics.startedAt);
        assert.ok(group.slice(i,i+c).every(r=>r.metrics.startedAt>=Math.max(...prior)));
      }
      return [arm,summarize(group)];
    }));
    return {start:Math.min(...subset.map(r=>r.metrics.startedAt)),
      end:Math.max(...subset.map(r=>r.metrics.startedAt+r.metrics.latencyMs)),stats};
  });
  for(let i=1;i<windows.length;i++) {
    assert.ok(windows[i].start-windows[i-1].start>=plan.minSpacingMs);
    assert.ok(windows[i].start>windows[i-1].end);
  }
  const byArm=key=>data.rows.filter(r=>r.arm===key);
  const pooled=Object.fromEntries(Object.keys(arms).map(arm=>[arm,{
    ...summarize(byArm(arm)),windowsWithinLimit:windows.filter(w=>w.stats[arm].withinLimit).length
  }]));
  const contrasts=[['new1','pool1'],['new4','pool4'],['new1','new4'],['pool1','pool4']].map(([base,test])=>{
    const before=byArm(base);
    const diffs=byArm(test).map(({window,id,repeat,metrics},i)=>{
      const r=before[i];
      assert.deepEqual([window,id,repeat],[r.window,r.id,r.repeat]);
      return metrics.ttftMs-r.metrics.ttftMs;
    });
    return {base,test,medianDelta:median(diffs),faster:diffs.filter(n=>n<0).length,ties:diffs.filter(n=>n===0).length};
  });
  return {windows,pooled,contrasts,estimatedUsd:Number(cost.toFixed(7))};
}

// Explicit per-block HTTPS agent so reuse is observed on the socket, not
// inferred from request position. No redirects, retries or cached TLS sessions.
export function httpsClient({concurrency,pool}) {
  const agent=new Agent({keepAlive:pool,maxCachedSessions:0,maxSockets:pool?concurrency:Infinity});
  return {
    close:()=>agent.destroy(),
    async send(url,init,trace) {
      assert.equal(url,endpoint+'/chat/completions');
      const body=JSON.parse(init.body);
      assert.ok(body.model===model && body.stream===true && !body.response_format);
      assert.ok(Buffer.byteLength(JSON.stringify(body.messages))<=4800);
      body.max_completion_tokens=plan.maxCompletionTokens;
      body.reasoning_effort=plan.reasoningEffort;
      const payload=JSON.stringify(body);
      const started=performance.now();
      return new Promise((resolve,reject)=>{
        const req=request(url,{method:'POST',agent,signal:init.signal,
          headers:{...init.headers,'Content-Length':Buffer.byteLength(payload),Connection:pool?'keep-alive':'close'}},res=>{
          if(res.statusCode!==200 || !res.headers['content-type']?.includes('text/event-stream')) {
            res.resume();
            reject(new Error('HTTP '+res.statusCode));
            return;
          }
          resolve({ok:true,headers:new Headers({'Content-Type':'text/event-stream'}),body:Readable.toWeb(res)});
        });
        req.once('socket',socket=>{
          trace.reused=req.reusedSocket;
          if(trace.reused) trace.setupMs=0;
          else socket.once('secureConnect',()=>{trace.setupMs=Math.round(performance.now()-started);});
        });
        req.on('error',reject);
        req.end(payload);
      });
    }
  };
}

export async function runTransport(env,info,{client=httpsClient,pause=sleep}={}) {
  const rows=[];
  let cost=0,nextStart=0;
  for(const {window,position,arm,tasks} of blocks) {
    const config=arms[arm],n=config.concurrency;
    if(position===1 && nextStart>Date.now()) await pause(nextStart-Date.now());
    const block=client(config);
    try {
      for(let i=0;i<tasks.length;i+=n) {
        if(rows.length+n>plan.maxCalls || cost+n*.001>plan.maxUsd) throw Error('Budget reached');
        const results=await Promise.allSettled(tasks.slice(i,i+n).map(async ({id,repeat})=>{
          const trace={};
          const {output,metrics}=await modelResponse(env,model,messages.get(id),{
            stream:true,transport:(url,init)=>block.send(url,init,trace)
          });
          assert.ok(metrics.ttftMs!==null && metrics.inputTokens>0 && metrics.outputTokens>0 && usd(metrics)<=.001);
          return {window,position,arm,id,repeat,metrics:{...metrics,...trace},outputSha256:digest(output)};
        }));
        if(results.some(r=>r.status==='rejected')) throw Error('Incomplete batch at request '+(rows.length+1));
        for(const r of results) {
          rows.push(r.value);
          cost+=usd(r.value.metrics);
        }
        if(position===1 && i===0) nextStart=Date.now()+plan.minSpacingMs;
      }
    } finally { block.close(); }
  }
  const data={info,complete:true,plan,rows};
  verifyTransport(data);
  return data;
}

async function main() {
  if(process.argv[2]==='--verify') {
    const data=JSON.parse(await readFile(process.argv[3],'utf8'));
    console.log(JSON.stringify(verifyTransport(data)));
    return;
  }
  const key=process.env.LLM_API_KEY?.trim();
  if(!key || process.env.REFUND_EVAL_MODE!=='v9-transport') throw Error('Missing experiment configuration');
  const info={runId:process.env.GITHUB_RUN_ID,commit:process.env.GITHUB_SHA,node:process.version,started:new Date().toISOString()};
  const data=await runTransport({LLM_BASE_URL:endpoint,LLM_API_KEY:key},info);
  await mkdir('results',{recursive:true});
  await writeFile('results/v9-latency.json',JSON.stringify(data)+'\n',{flag:'wx'});
  console.log(JSON.stringify(verifyTransport(data)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(e=>{
    console.error(/^Incomplete batch at request \d+$/.test(e.message)?e.message:'Transport experiment stopped');
    process.exitCode=1;
  });
}

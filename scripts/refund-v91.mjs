// One precommitted experiment. No retries or fallbacks, even for cold starts.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { grade, modelResponse, replayMessages, replayMetrics } from '../src/evaluate.js';
import { layout, verifyStudy } from './refund-retest.mjs';
import { runAudit } from './refund-audit.mjs';
import { httpsClient } from './refund-transport.mjs';
import { blocks,isTimed } from './refund-stability.mjs';

export async function experiment(env,info,{pause=sleep,client=httpsClient,log=()=>{}}={}) {
  const {plan,design,controls,questions}=layout('v91');
  const {maxUsd,maxRequests}=design.stability;
  const rows=[],timings=[];
  let calls=0,spent=0,reserved=0,stopped=false;
  // If the last few grading calls approach the cap, wait for in-flight charges
  // before admitting more work. Never submit a request past the spend ceiling.
  const active=new Set();
  async function bounded(model,send,usage) {
    const ceiling=model===design.judge?0.010:0.001;
    while(active.size && spent+reserved+ceiling>maxUsd) await Promise.race(active);
    if(stopped || calls>=maxRequests || spent+reserved+ceiling>maxUsd) throw Error('Experiment halted');
    calls++;
    reserved+=ceiling;
    let done;
    const settled=new Promise(resolve=>{done=resolve;});
    active.add(settled);
    try {
      const response=await send();
      const metrics=usage(response);
      const charge=replayMetrics(metrics,design.prices[model]).costUsd;
      assert.ok(metrics.inputTokens>0 && metrics.outputTokens>0 && charge>0 && charge<=ceiling);
      spent+=charge;
      return response;
    } catch(error) {
      stopped=true;
      throw error;
    } finally {
      reserved-=ceiling;
      active.delete(settled);
      done();
    }
  }
  const fresh=client({pool:false,concurrency:4});
  async function generate(index,window) {
    const {sample,variant,repeat}=plan[index];
    const {model,prompt}=design.variants[variant];
    const trace={};
    const options={stream:true};
    if(variant==='v91') options.transport=(url,init)=>fresh.send(url,init,trace);
    const {output,metrics}=await bounded(model,()=>modelResponse(env,model,replayMessages(sample,prompt),options),r=>r.metrics);
    assert.ok(metrics.ttftMs!==null);
    return {id:sample.id,variant,repeat,window,output,metrics:{...metrics,...trace}};
  }
  const batches=async (items,fn)=>{
    for(let i=0;i<items.length;i+=design.concurrency) {
      const batch=items.slice(i,i+design.concurrency);
      const results=await Promise.all(batch.map(fn));
      for(const r of results) if(r) r();
    }
  };
  let w=0,nextStart=0;
  try {
    for(const {window,variant,tasks} of blocks(plan)) {
      if(window!==w) {
        w=window;
        if(nextStart>Date.now()) await pause(nextStart-Date.now());
        nextStart=Date.now()+design.minWindowSpacingMs+1000;
      }
      await batches(tasks,async ({index,graded})=>{
        const result=await generate(index,window);
        return ()=>{if(graded) rows[index]=result; else timings.push(result);};
      });
      log('Window '+window+' · '+variant+' complete');
    }
    const rest=plan.flatMap((t,i)=>isTimed(t)?[]:[i]);
    await batches(rest,async i=>{rows[i]=await generate(i,0);});
  } finally { fresh.close(); }
  assert.equal(calls,480);
  log('All generations complete. Starting blind grading.');
  await batches(plan.map((_,i)=>i),async i=>{
    const r=rows[i];
    r.judgedAt=Date.now();
    const answer={output:r.output,tools:[]};
    const {passed,score,judge,failedConditions}=await bounded(design.judge,
      ()=>grade(plan[i].sample,answer,'llm',env,{model:design.judge}),r=>r.judge.usage);
    Object.assign(r,{passed,score,judge,failedConditions});
  });
  const reviews=await runAudit(rows,controls,questions,env,design.judge,bounded);
  assert.equal(calls,maxRequests);
  return {info,design,rows,timings,reviews,complete:true};
}

async function main() {
  if(process.argv[2]==='--verify') {
    const data=JSON.parse(await readFile(process.argv[3],'utf8'));
    console.log(JSON.stringify(verifyStudy(data,'v91').summary));
    return;
  }
  const key=process.env.LLM_API_KEY?.trim();
  if(!key||process.env.REFUND_EVAL_MODE!=='v91') throw Error('Missing settings');
  await import('./refund-budget.mjs');
  const info={runId:process.env.GITHUB_RUN_ID,commit:process.env.GITHUB_SHA,started:new Date().toISOString()};
  const data=await experiment({LLM_API_KEY:key,LLM_BASE_URL:'https://api.openai.com/v1'},info,{log:console.log});
  await mkdir('results',{recursive:true});
  await writeFile('results/v91.json',JSON.stringify(data)+'\n',{flag:'wx'});
  const {summary:s}=verifyStudy(data,'v91');
  console.log(JSON.stringify({gates:s.comparisons[1].gates,timing:s.timing,estimatedUsd:s.estimatedUsd}));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(()=>{console.error('Incomplete or invalid experiment. Do not release.');process.exitCode=1;});
}

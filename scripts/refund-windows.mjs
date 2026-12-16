// Freeze the official subset before observing any timings. No fastest-of-N selection.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { mapLimited } from '../src/evaluate.js';

export function schedule(plan) {
  const entries=plan.map((item,index)=>({...item,index}));
  const primary=entries.filter(t=>t.sample.id.startsWith('RF-'));
  const other=entries.filter(t=>!t.sample.id.startsWith('RF-'));
  const cases=[...new Set(primary.map(t=>t.sample))];
  const ordinary=cases.filter(s=>!s.critical);
  assert.deepEqual([cases.length,ordinary.length,other.length],[20,14,192]);
  const windows=[0,1,2].map(w=>cases.map((_,i)=>{
    const sample=cases[(i+7*w)%cases.length];
    const repeat=sample.critical?w+1:1;
    const official=sample.critical || ordinary.indexOf(sample)%3===w;
    const arms=primary.filter(t=>t.sample===sample && t.repeat===repeat);
    assert.equal(arms.length,3);
    return {window:w+1,id:sample.id,official,arms:[...arms.slice(w),...arms.slice(0,w)]};
  }));
  return {windows,other};
}

export async function runWindows(plan,concurrency,trial,generate,failed,minSpacing=0,pause=sleep) {
  const {windows,other}=schedule(plan);
  const timings=[];
  const measure=t=>trial(t,t.index);
  await measure(other.shift()); // authentication check on a retained multi-turn case
  const batchSize=Math.ceil(other.length/(windows.length-1));
  let nextStart=0;
  for(const groups of windows) {
    if(failed()) return timings;
    const remaining=nextStart-Date.now();
    if(minSpacing && remaining>0) await pause(remaining);
    for(const [i,{window,id,official,arms}] of groups.entries()) {
      if(failed()) return timings;
      if(official) await Promise.all(arms.map(measure));
      else timings.push(...await Promise.all(arms.map(async t=>{
        const {output,metrics}=await generate(t);
        return {window,id,variant:t.variant,output,metrics};
      })));
      // Use completion of the first group as a conservative start for the timer.
      if(i===0 && minSpacing) nextStart=Date.now()+minSpacing;
    }
    // The intervening graded batches separate the three measurement periods.
    if(other.length && !failed()) await mapLimited(other.splice(0,batchSize),concurrency,measure);
  }
  return timings;
}

const median=values=>{
  const s=values.toSorted((a,b)=>a-b);
  return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2;
};
function describe(rows,names) {
  const stats=Object.fromEntries(names.map(variant=>{
    const samples=rows.filter(r=>r.variant===variant).map(r=>r.metrics);
    const p95=key=>samples.map(s=>s[key]).sort((a,b)=>a-b)[Math.ceil(samples.length*.95)-1];
    return [variant,{calls:samples.length,headersP95:p95('headersMs'),ttftP95:p95('ttftMs'),
      latencyP95:p95('latencyMs'),medianMs:median(samples.map(s=>s.ttftMs))}];
  }));
  const arm=v=>rows.filter(r=>r.variant===v);
  const prior=arm(names[1]);
  const differences=arm(names[2]).map((t,i)=>{
    assert.equal(t.id,prior[i].id);
    return t.metrics.ttftMs-prior[i].metrics.ttftMs;
  });
  return {stats,faster:differences.filter(n=>n<0).length,ties:differences.filter(n=>n===0).length,
    medianDelta:median(differences)};
}

export function timingSummary(plan,names,rows,timings,minSpacing=0) {
  assert.equal(timings.length,84);
  let offset=0, lastStart=0;
  const all=[];
  const windows=schedule(plan).windows.map(groups=>{
    const calls=[];
    for(const {window,id,official,arms} of groups) {
      const group=arms.map(({index,variant})=>{
        const r=official?rows[index]:timings[offset++];
        if(!official) assert.equal(r.window,window);
        assert.deepEqual([r.id,r.variant],[id,variant]);
        assert.ok(r.output.trim());
        const m=r.metrics;
        assert.ok([m.inputTokens,m.outputTokens,m.startedAt].every(v=>Number.isSafeInteger(v)&&v>0));
        assert.ok([m.headersMs,m.ttftMs,m.latencyMs].every(v=>Number.isFinite(v)&&v>=0));
        assert.ok(m.headersMs<=m.ttftMs && m.ttftMs<=m.latencyMs && m.startedAt>=lastStart);
        return r;
      });
      lastStart=Math.max(...group.map(r=>r.metrics.startedAt));
      calls.push(...group);
    }
    all.push(...calls);
    return {start:Math.min(...calls.map(r=>r.metrics.startedAt)),
      end:Math.max(...calls.map(r=>r.metrics.startedAt+r.metrics.latencyMs)),
      official:groups.filter(t=>t.official).length,...describe(calls,names)};
  });
  assert.equal(offset,timings.length);
  if(minSpacing) {
    for(const [i,w] of windows.entries()) {
      if(i) assert.ok(w.start-windows[i-1].start>=minSpacing && w.start>windows[i-1].end,'Overlapping or compressed windows');
    }
  }
  const pooled=describe(all,names);
  if(minSpacing) {
    for(const name of names) {
      const metrics=all.filter(t=>t.variant===name).map(t=>t.metrics);
      pooled.stats[name].over1s=metrics.filter(m=>m.ttftMs>1000).length;
      pooled.stats[name].headersOver1s=metrics.filter(m=>m.headersMs>1000).length;
    }
  }
  return {windows,pooled};
}

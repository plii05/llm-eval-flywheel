// Preselect the 32 graded calls before measuring 96. The remaining 64 are
// mandatory for the first-token check and cannot alter the other eleven checks.
import assert from 'node:assert/strict';

const order=[['v2','v9','v91'],['v9','v91','v2'],['v91','v2','v9']];
export const isTimed=t=>t.sample.id.startsWith('RF-');
export function stabilityPlan(plan) {
  const slots=plan.filter(t=>t.variant==='v91'&&isTimed(t)).sort((a,b)=>a.repeat-b.repeat);
  assert.equal(slots.length,32);
  let ordinary=0;
  const cases=slots.map(({sample,repeat})=>({id:sample.id,repeat,
    gradedWindow:sample.critical?repeat:1+ordinary++%3}));
  assert.equal(ordinary,14);
  return {version:1,cases,order,rotate:7,concurrency:4,transport:{v2:'fetch',v9:'fetch',v91:'https-close'},
    maxRequests:858,maxUsd:0.50,outputLimit:640,judgeAfterGeneration:true};
}
export function blocks(plan) {
  const {cases,rotate}=stabilityPlan(plan);
  return order.flatMap((names,w)=>names.map(variant=>({
    window:w+1,variant,tasks:cases.map((_,i)=>{
      const {id,repeat,gradedWindow}=cases[(i+rotate*w)%cases.length];
      const index=plan.findIndex(t=>t.sample.id===id&&t.repeat===repeat&&t.variant===variant);
      assert.ok(index>=0);
      return {index,id,repeat,graded:gradedWindow===w+1};
    })
  })));
}
function validate(m,variant) {
  assert.ok([m.startedAt,m.inputTokens,m.outputTokens].every(n=>Number.isSafeInteger(n)&&n>0));
  assert.ok([m.headersMs,m.ttftMs,m.latencyMs].every(n=>Number.isSafeInteger(n)&&n>=0));
  assert.ok(m.outputTokens<=640 && m.headersMs<=m.ttftMs && m.ttftMs<=m.latencyMs);
  if(variant==='v91') assert.ok(m.reused===false && Number.isSafeInteger(m.setupMs) && m.setupMs>=0 && m.setupMs<=m.headersMs);
}
function stats(rows,limit) {
  const p95=key=>rows.map(t=>t.metrics[key]).sort((a,b)=>a-b)[Math.ceil(0.95*rows.length)-1];
  const ttftP95=p95('ttftMs');
  return {calls:rows.length,ttftP95,headersP95:p95('headersMs'),latencyP95:p95('latencyMs'),
    over1s:rows.filter(t=>t.metrics.ttftMs>limit).length,withinLimit:ttftP95<=limit};
}
export function stabilitySummary(plan,design,rows,timings) {
  assert.equal(rows.length,288);
  assert.equal(timings.length,192);
  const limit=design.limits.maxTtftP95;
  assert.equal(limit,1000);
  const windows=order.map(()=>({start:Infinity,end:0,stats:{}}));
  let offset=0,previousEnd=0;
  const samples=[];
  const seen=new Set();
  for(const {window,variant,tasks} of blocks(plan)) {
    const w=windows[window-1];
    const group=tasks.map(({index,id,repeat,graded})=>{
      const t=graded?rows[index]:timings[offset++];
      assert.deepEqual([t.window,t.variant,t.id,t.repeat],[window,variant,id,repeat]);
      assert.ok(t.output.trim()&&!t.error);
      validate(t.metrics,variant);
      if(graded) seen.add(index);
      return t;
    });
    for(let i=0;i<32;i+=4) {
      const batch=group.slice(i,i+4).map(t=>t.metrics);
      const first=Math.min(...batch.map(m=>m.startedAt));
      // Wall time is integer ms, duration is independently rounded.
      assert.ok(first+2>=previousEnd,'Overlapping batches');
      previousEnd=Math.max(...batch.map(m=>m.startedAt+m.latencyMs));
      w.start=Math.min(w.start,first);
      w.end=Math.max(w.end,previousEnd);
    }
    w.stats[variant]=stats(group,limit);
    samples.push(...group);
  }
  assert.equal(seen.size,96);
  assert.equal(offset,192);
  for(const [i,w] of windows.entries()) if(i) assert.ok(w.start-windows[i-1].start>=design.minWindowSpacingMs);
  let last=previousEnd;
  for(const [i,r] of rows.entries()) {
    if(!seen.has(i)) {
      assert.equal(r.window,0);
      validate(r.metrics,r.variant);
      assert.ok(r.metrics.startedAt+2>=previousEnd);
      last=Math.max(last,r.metrics.startedAt+r.metrics.latencyMs);
    }
  }
  assert.ok(rows.every(r=>Number.isSafeInteger(r.judgedAt)&&r.judgedAt+2>=last),'Judging overlapped generation');
  const pooled=Object.fromEntries(order[0].map(name=>{
    const totals=stats(samples.filter(t=>t.variant===name),limit);
    assert.equal(totals.calls,96);
    const within=windows.filter(w=>w.stats[name].withinLimit).length;
    return [name,{...totals,windowsWithinLimit:within,passed:within===3&&totals.withinLimit}];
  }));
  return {windows,pooled,limit};
}
export function applyStability(comparison,timing) {
  const {gates,performance,base,test}=comparison;
  const gate=gates.find(g=>g.name.startsWith('首字延迟 P95'));
  assert.ok(gate && gates.length===12);
  for(const [key,name] of [['baseline',base],['candidate',test]]) {
    const perf=performance[key];
    perf.gradedTtftP95=perf.ttftP95;
    perf.ttftP95=timing.pooled[name].ttftP95;
    perf.ttftCalls=timing.pooled[name].calls;
  }
  Object.assign(gate,{name:'首字 P95 总体及各时段均 ≤ 1000 ms',passed:timing.pooled[test].passed,
    overall:timing.pooled[test].ttftP95,windows:timing.windows.map(w=>w.stats[test].ttftP95)});
  comparison.passed=gates.every(g=>g.passed);
}

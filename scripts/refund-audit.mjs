// Offline audit utilities. The primary verdict never changes as a result of an audit.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { defaultJudgePrompt, grade, mapLimited, checks } from '../src/evaluate.js';

export const auditPrompt = defaultJudgePrompt +
  ' 逐项检查本轮回答是否表达参考答案的每个要点，逐项说明遗漏。对话用于确认前提，不代替本轮必答点。同义表达算满足。';

export function validateVerdict(sample,output,rating) {
  const j = rating.judge;
  assert.ok(output.trim() && j.policy.clause === sample.policy);
  assert.ok(typeof j.reasoning==='string' && j.reasoning.trim());
  assert.equal(typeof j.policy.violationQuote, 'string');
  assert.equal(typeof j.policy.mustMet, 'boolean');
  assert.ok([j.faithfulness,j.relevance,j.instruction].every(n=>Number.isInteger(n)&&n>=0&&n<=100));
  assert.equal(rating.score,Math.round((j.faithfulness+j.relevance+j.instruction)/3));
  assert.ok([j.usage.inputTokens,j.usage.outputTokens].every(n=>Number.isInteger(n)&&n>0));
  assert.ok(!j.policy.violationQuote || output.includes(j.policy.violationQuote));
  assert.ok(j.policy.unsupportedQuotes.every(q=>q.trim() && output.includes(q)));
  assert.equal(rating.passed, checks(sample,{output,tools:[]}).every(rule=>rule.passed) &&
    j.policy.mustMet && !j.policy.violationQuote && j.faithfulness>=70 && rating.score>=80);
}

export function consistency(ratings,expected=null) {
  assert.ok(ratings.length>=2);
  const varies = fn => new Set(ratings.map(fn)).size>1;
  const split = varies(r=>r.passed);
  const evidence = varies(r=>r.judge.policy.mustMet) ||
    varies(r=>r.judge.policy.violationQuote) ||
    varies(r=>JSON.stringify([...r.judge.policy.unsupportedQuotes].sort()));
  const scores = ratings.map(r=>r.score);
  const spread = Math.max(...scores)-Math.min(...scores);
  const mismatch = expected!==null && ratings.some(r=>r.passed!==expected);
  return {split,evidence,spread,mismatch,review:split||evidence||mismatch||spread>=10};
}

// Include the question, conversation, policy, reference, rules, rubric and judge.
// This prevents superficially similar answers from different contexts being pooled.
// The first three archived studies used the same policy prompt before it
// was copied into each report. Keep its historical fingerprint immutable.
const historicalRubric = '4aab17378f59e383fe6ad102cd7849422641845719731903cacc00651d298171';
export function identicalReplies(studies) {
  const groups = new Map();
  for (const {phase,data} of studies) {
    const {dataset,followUps,probes,previous,unseen,judge,rubric} = data.design;
    const rubricId=rubric ? createHash('sha256').update(rubric).digest('hex') : historicalRubric;
    const suites={RF:dataset,MT:followUps,SC:probes,NV:previous??unseen,GN:unseen,HX:unseen,JT:unseen,LS:unseen};
    for(const r of data.rows) {
      const suite=data.design.diagnosticIds?.includes(r.id)
        ? data.design.diagnostics : suites[r.id.split('-')[0]];
      assert.ok(suite);
      const key = JSON.stringify([suite,r.id,r.output,judge,rubricId]);
      if(!groups.has(key)) groups.set(key,[]);
      groups.get(key).push({...r,phase});
    }
  }
  return [...groups.values()].filter(items=>items.length>=2).map(items=>({
    id:items[0].id,output:items[0].output,...consistency(items),
    observations:items.map(({phase,variant,repeat,passed,score,judge})=>({
      phase,variant,repeat,passed,score,mustMet:judge.policy.mustMet,reasoning:judge.reasoning
    }))
  }));
}

export function auditPlan(rows,fixture) {
  const selected = rows.flatMap((r,index)=>r.repeat===1 && fixture.sample.includes(r.id)
    ? [{source:'replay',index,id:r.id,output:r.output,method:'original',count:2}]:[]);
  assert.equal(selected.length,24);
  const controls=fixture.controls.flatMap(({id,output},index)=>['original','checklist'].map(method=>({
    source:'control',index,id,output,method,count:3
  })));
  return [...selected,...controls];
}

function reviewCase(sample,method,fixture) {
  if(method==='original') return sample;
  return {...sample,reference:fixture.points[sample.id].join('。')};
}

export async function runAudit(rows,fixture,questions,env,judge,bounded) {
  const groups=auditPlan(rows,fixture);
  const tasks=[];
  // Space repeated ratings apart. No score, version or expected label enters the request.
  for(let i=0;i<3;i++) for(const [g,entry] of groups.entries()) if(i<entry.count) tasks.push({g,i});
  const results=groups.map(({count,...group})=>({...group,ratings:[]}));
  await mapLimited(tasks,4,async ({g,i})=>{
    const trial=groups[g];
    const sample=reviewCase(questions.get(trial.id),trial.method,fixture);
    const prompt=trial.method==='checklist'?auditPrompt:defaultJudgePrompt;
    const answer={output:trial.output,tools:[]};
    const result=await bounded(judge,()=>grade(sample,answer,'llm',env,{model:judge,prompt}),r=>r.judge.usage);
    const {passed,score,judge:verdict,failedConditions}=result;
    results[g].ratings[i]={passed,score,judge:verdict,failedConditions};
  });
  return results;
}

export function auditSummary(rows,fixture,questions,results) {
  const expectedPlan=auditPlan(rows,fixture);
  assert.equal(results.length,expectedPlan.length);
  const details=results.map(({ratings,...group},i)=>{
    assert.deepEqual({...group,count:ratings.length},expectedPlan[i]);
    const sample=reviewCase(questions.get(group.id),group.method,fixture);
    for(const r of ratings) validateVerdict(sample,group.output,r);
    const control=group.source==='control';
    const all=control?ratings:[rows[group.index],...ratings];
    const expected=control?fixture.controls[group.index].expected:null;
    return {...group,expected,...consistency(all,expected),
      variant:control?null:rows[group.index].variant,
      scores:all.map(r=>r.score),passes:all.map(r=>r.passed)};
  });
  const summarize = set => ({
    groups:set.length,stable:set.filter(g=>!g.split).length,
    review:set.filter(g=>g.review).length,
    labeled:set.filter(g=>g.expected!==null).length,
    correct:set.filter(g=>g.expected!==null&&!g.mismatch).length
  });
  const controls=details.filter(g=>g.source==='control');
  return {details,replays:summarize(details.filter(g=>g.source==='replay')),
    original:summarize(controls.filter(g=>g.method==='original')),
    checklist:summarize(controls.filter(g=>g.method==='checklist'))};
}

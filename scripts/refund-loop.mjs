// A reproducible *simulation* using recorded text and synthetic timings.
// It runs the same handler as Pages in a fresh, in-memory workspace.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { localTransport } from './browser-demo.mjs';

const demo = localTransport(null, 'https://demo.invalid');
async function request(path, data, status = data ? 201 : 200) {
  const res = await demo('/api/'+path, data ? {method:'POST', body:JSON.stringify(data)} : undefined);
  const body = await res.json();
  assert.equal(res.status,status,JSON.stringify(body.error));
  return body;
}
const suite = JSON.parse(await readFile(new URL('../examples/refunds/grounding-controls.json',import.meta.url)));
const pair = suite.pairs.find(p => p.id === 'GR-03');
const bad = pair.answers.find(a => !a.expectedPassed).output;
const good = pair.answers.find(a => a.expectedPassed).output;
const trace = await request('demo-trace',{input:pair.input, output:bad, kind:'prompt', name:'GR-03'});
const item = await request('case/create',{traceId:trace.id});
await request('case',{id:item.id, cause:'Prompt 歧义', note:pair.requiredPoint, corrected:good,
  target:'regression', critical:true, curate:true});
const original = (await request('golden')).find(r => r.traceId===trace.id);

async function replay(title, answer, timing) {
  const samples = await request('golden');
  assert.equal(samples.length,25);
  const observations = {};
  for (const row of samples) {
    const focus = row.traceId===trace.id;
    const side = (output,ttftMs) => Array.from({length:row.critical?3:1}, () => ({
      output:focus?output:row.reference, tools:row.tool?[row.tool]:[], toolIsolation:'recorded',
      metrics:{ttftMs:focus?ttftMs:400,latencyMs:focus?ttftMs+300:700,costUsd:0.0004}
    }));
    observations[row.id]={baseline:side(bad,400),candidate:side(answer,timing)};
  }
  const run = await request('regression',{candidate:'v2.4.0',baseline:'v2.3.1',observations});
  const focus = run.rows.find(r=>r.input===pair.input);
  console.log(title, run.datasetVersion, focus.candidate.score, run.pass+'%', run.performance.candidate.ttftP95+' ms',
    run.passed?'PASS':run.gates.filter(g=>!g.passed).map(g=>g.name).join(' / '));
  return run;
}

console.log('GR-03 · Offline simulation only. Each run uses the same 24 controls.');
const missed = await replay('1 · Similarity only',bad,400);
assert.equal(missed.passed,true);
await request('golden',{replaces:original.id, input:pair.input, reference:good,
  required:['没有说明'], forbidden:['周末会暂停打款。']});
await request('release',{runId:missed.id,percent:10},409);
const blocked = await replay('2 · Explicit evidence check',bad,400);
assert.equal(blocked.pass,96);
assert.equal(blocked.passed,false);
const slow = await replay('3 · Corrected but slow',good,1300);
assert.equal(slow.pass,100);
assert.equal(slow.passed,false);
assert.equal(slow.gates.filter(g=>!g.passed).length,1);
await request('release',{runId:slow.id,percent:10},409);
const ready = await replay('4 · Corrected within budget',good,800);
assert.equal(ready.passed,true);
const release = await request('release',{runId:ready.id,percent:10});
assert.equal(release.status,'canary');
assert.equal((await request('release/update',{id:release.id,action:'rollback'})).status,'rolledback');
assert.equal((await request('route?userKey=fixture')).version,'v2.3.1');
console.log('Simulated 10% canary rolled back to v2.3.1. No traffic or model calls.');

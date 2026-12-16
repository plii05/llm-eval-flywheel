// Public archive of the original run. This replay never contacts a model.
import assert from 'node:assert/strict';
import { archivedStudies, studyDesign, v6Fixtures, v7Fixtures, v8Fixtures, v9Fixtures, v91Fixtures } from './refund-retest.mjs';
import { verifyTransport } from './refund-transport.mjs';
import { identicalReplies } from './refund-audit.mjs';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const read = async name => JSON.parse(await readFile(new URL('../examples/refunds/' + name + '.json', import.meta.url)));
const sides = ['baseline', 'candidate'];
const close = (a, b) => assert.ok(Math.abs(a-b) < 1e-9, 'Metric mismatch: ' + a + ' vs ' + b);

export function verifyRun(report, suite) {
  const {run, snapshot, gatesConfigured: limits} = report;
  assert.equal(run.id, 'EV-484074');
  assert.equal(report.dataset, suite.version);
  assert.equal(createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'), report.datasetSha256);
  assert.deepEqual(snapshot, suite.cases.map(row => ({...row, name:row.id, kind:'rag', context:suite.context, forbidden:[]})));
  assert.deepEqual(report.versions.map(v => v.prompt), [suite.baselinePrompt, suite.candidatePrompt]);
  assert.deepEqual(run.rows.map(r => r.id), snapshot.map(r => r.id));
  assert.equal(run.rows.length, run.count);
  const metrics = {};
  for (const side of sides) {
    const samples = [];
    let passed = 0;
    for (const [index,row] of run.rows.entries()) {
      const example = snapshot[index], result = row[side];
      for (const field of ['input','reference','critical']) assert.equal(row[field], example[field]);
      assert.equal(result.attempts.length, example.critical ? limits.criticalRepeats : 1);
      assert.equal(result.passed, result.attempts.every(a => a.passed));
      if (result.passed) passed++;
      for (const {metrics:m} of result.attempts) {
        for (const key of ['latencyMs','ttftMs','inputTokens','outputTokens','costUsd']) assert.ok(Number.isFinite(m[key]) && m[key]>=0);
        close(m.costUsd,(m.inputTokens*limits.inputPrice + m.outputTokens*limits.outputPrice)/1e6);
        samples.push(m);
      }
    }
    const p95 = key => samples.map(m => m[key]).sort((a,b) => a-b)[Math.ceil(samples.length*.95)-1];
    const perf = run.performance[side];
    assert.equal(samples.length, perf.calls);
    assert.equal(p95('ttftMs'), perf.ttftP95);
    assert.equal(p95('latencyMs'), perf.latencyP95);
    const cost = samples.reduce((n,m) => n+m.costUsd,0)/samples.length;
    close(cost,perf.costPerCall);
    assert.equal(passed*100/run.count, side === 'baseline' ? run.baselinePass : run.pass);
    metrics[side] = {passed, calls:samples.length, over:samples.filter(m => m.ttftMs > limits.maxTtftP95).length,
      ttft:p95('ttftMs'), latency:p95('latencyMs'), cost};
  }
  const change = (metrics.candidate.cost/metrics.baseline.cost - 1)*100;
  close(change, run.performance.costDelta);
  const critical = run.rows.filter(r => r.critical);
  const failed = critical.filter(r => !r.baseline.passed);
  const repaired = failed.filter(r => r.candidate.passed);
  const gates = [
    run.pass >= limits.minPass, run.pass >= run.baselinePass,
    !failed.length || repaired.length*100 >= failed.length*limits.minCritical,
    !critical.some(r => r.baseline.passed && !r.candidate.passed),
    critical.every(r => sides.every(side => r[side].attempts.length === limits.criticalRepeats)),
    critical.every(r => r.candidate.passed),
    metrics.candidate.latency <= limits.maxLatencyP95, metrics.candidate.ttft <= limits.maxTtftP95,
    change <= limits.maxCostDelta
  ];
  assert.deepEqual(run.gates.map(g => g.passed),gates);
  assert.equal(run.passed,gates.every(Boolean));
  return {metrics, change, gatesPassed:gates.filter(Boolean).length, critical:critical.length};
}

export async function refundEvidence() {
  const [report, suite, multi, labels, controls, replay] = await Promise.all(
    ['EV-484074','suite','multiturn','multiturn-grounding','grounding-controls','grounding-judge-replay'].map(read));
  const summary = verifyRun(report,suite);
  assert.equal(multi.context, suite.context);
  assert.equal(controls.context, suite.context);
  assert.equal(labels.rows.length, multi.cases.length*2);
  const dialogues = multi.cases.map(row => {
    const answers = sides.map(side => {
      const hits = labels.rows.filter(r => r.id === row.id && r.side === side);
      assert.equal(hits.length,1);
      for (const quote of hits[0].unsupportedQuotes) assert.ok(hits[0].output.includes(quote));
      return hits[0];
    });
    return {...row, answers};
  });
  const pairs = controls.pairs.map(pair => ({...pair, answers:pair.answers.map(answer => {
    const hits = replay.rows.filter(r => r.id === pair.id && r.output === answer.output);
    assert.equal(hits.length,1);
    const {judge} = hits[0];
    const score = Math.round((judge.faithfulness + judge.instruction + judge.relevance)/3);
    const passed = judge.mustMet && !judge.violationQuote && judge.faithfulness >= 70 && score >= 80;
    assert.equal(passed,answer.expectedPassed);
    assert.equal(judge.mustMet,answer.expectedMustMet);
    assert.deepEqual(judge.unsupportedQuotes,answer.unsupportedQuotes);
    assert.equal(judge.violationQuote,answer.violationQuote);
    return {output:answer.output, judge, score, passed};
  })}));
  assert.equal(pairs.flatMap(p => p.answers).length, replay.rows.length);
  const studies = await archivedStudies();
  const bytes=await readFile(new URL('../examples/refunds/v9-latency-20261216.json',import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'94495f3b6cf7630dbd15ca601fa9a95a722fcb1ae8870e19bb176b1ca3dd95d1');
  const transportData=JSON.parse(bytes);
  const transport={data:transportData,summary:verifyTransport(transportData)};
  const questions = [...suite.cases, ...multi.cases, ...(await read('scope')).cases, ...v6Fixtures.unseen.cases, ...v7Fixtures.unseen.cases, ...v8Fixtures.unseen.cases, ...v9Fixtures.unseen.cases, ...v91Fixtures.unseen.cases];
  const plan = {design:studyDesign('v6'), ...v6Fixtures, context:suite.context};
  const v7Plan = {design:studyDesign('v7'), ...v7Fixtures, context:suite.context};
  const v8Plan = {design:studyDesign('v8'), ...v8Fixtures, context:suite.context};
  const v9Plan = {design:studyDesign('v9'), ...v9Fixtures, context:suite.context};
  const v91Plan = {design:studyDesign('v91'), ...v91Fixtures, context:suite.context};
  return {report, summary, dialogues, pairs, studies, transport, questions, plan, v7Plan, v8Plan, v9Plan, v91Plan, repeated:identicalReplies(studies), multiRun:labels.sourceRun, controlRun:replay.sourceRun};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {report,summary,dialogues,pairs} = await refundEvidence();
  console.log(JSON.stringify({run:report.run.id,...summary,passed:report.run.passed,
    multiTurnFlags:sides.map(side => dialogues.filter(d => d.answers.some(a => a.side===side && a.unsupportedQuotes.length)).length),
    controlsChecked:pairs.flatMap(p => p.answers).length},null,2));
}

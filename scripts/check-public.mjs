// No credentials. Only --smoke writes a single simulated run to a fresh demo session.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const pages = 'https://plii05.github.io/llm-eval-flywheel/';
const worker = 'https://llm-eval-flywheel.lee00c-05.workers.dev/';

async function get(url, options = {}) {
  const res = await fetch(url, {signal: AbortSignal.timeout(20000), redirect:'error', ...options});
  if (!res.ok) throw Error(`${url} returned HTTP ${res.status}`);
  return res;
}

async function homepage(root, path, lang) {
  const html = await (await get(root+path)).text();
  assert.ok(html.includes('<html lang="'+lang+'">') && html.includes('app.js"'), root+path);
}

export function checkRefundReport(report) {
  assert.equal(report.report.run.id,'EV-484074');
  assert.equal(report.report.run.passed,false);
  assert.equal(report.summary.gatesPassed,8);
  assert.deepEqual(report.studies.map(s=>[s.data.info.runId,s.data.rows.length]),[['49711420619',111],['49711988851',129],['49712490550',129],['49717658853',189],['49729078890',279],['49736449976',288],['49739550373',288],['49747174848',288]]);
  const release=report.studies.at(-1);
  assert.equal(release.phase,'v91');
  const candidate=release.summary.comparisons[1];
  assert.equal(candidate.gates.length,12);
  assert.equal(candidate.passed,true);
  assert.equal(candidate.performance.candidate.ttftP95,718);
  assert.deepEqual(release.summary.timing.windows.map(w=>w.stats.v91.ttftP95),[768,836,671]);
  assert.equal(release.summary.statistics.v91.unseenPassed,30);
  assert.equal(candidate.passed,candidate.gates.every(g=>g.passed));
  assert.equal(candidate.performance.candidate.ttftCalls,96);
  assert.equal(release.data.timings.length,192);
  assert.equal(release.data.info.commit,'67c1e348e07294663fb238ddd2ebfe1e3b2dc262');
  assert.deepEqual(release.summary.timing.windows.map(w=>w.stats.v91.calls),[32,32,32]);
  assert.equal(report.v91Plan.unseen.cases.length,30);
  assert.deepEqual(report.v91Plan.design,release.data.design);
  const latest=report.studies.find(s=>s.phase==='v9');
  assert.equal(latest.phase,'v9');
  const {data,summary}=report.transport;
  assert.equal(data.info.runId,'49743331906');
  assert.equal(data.rows.length,512);
  assert.equal(data.plan.model,latest.data.design.variants.v9.model);
  assert.equal(summary.windows.length,4);
  assert.deepEqual(['new1','pool1','new4','pool4'].map(k=>summary.pooled[k].ttftP95),[932, 637, 616, 875]);
  assert.equal(report.studies.find(s=>s.phase==='v6').summary.statistics.v6.unseenPassed,16);
  assert.equal(report.studies.find(s=>s.phase==='v7').summary.statistics.v7.unseenPassed,29);
  assert.equal(report.studies.find(s=>s.phase==='v8').summary.statistics.v8.unseenPassed,28);
  assert.equal(latest.data.reviews.length,38);
  assert.equal(latest.data.timings.length,84);
  assert.equal(latest.summary.statistics.v9.unseenPassed,28);
  assert.equal(latest.summary.statistics.v9.previousPassed,20);
  assert.equal(latest.summary.verification.replays.stable,23);
  assert.equal(latest.summary.comparisons[1].gates.length,12);
  assert.equal(latest.summary.comparisons[1].gates.filter(g=>g.passed).length,11);
  assert.deepEqual(latest.summary.timing.windows.map(w=>w.stats.v9.calls),[20,20,20]);
  assert.equal(latest.summary.comparisons[1].performance.candidate.ttftP95,1088);
  assert.equal(report.v9Plan.unseen.cases.length,30);
  assert.equal(report.v8Plan.unseen.cases.length,30);
  for (const study of report.studies.filter(s=>s.data.design.windows)) {
    assert.deepEqual(report[study.phase+'Plan'].design,study.data.design);
  }
  assert.equal(report.v7Plan.unseen.cases.length,30);
  assert.equal(report.v7Plan.previous.cases.length,20);
  assert.equal(report.plan.unseen.cases.length,20);
  assert.equal(report.plan.audit.controls.length,7);
  assert.ok(report.repeated.some(group=>group.id==='RF-16' && group.split));
}

export async function checkPages(revision) {
  const published = (await (await get(pages+'revision.txt')).text()).trim();
  assert.match(published,/^[0-9a-f]{40}$/);
  if (revision) assert.equal(published,revision,'Waiting for Pages to publish the tested commit');
  await Promise.all([homepage(pages,'','en'),homepage(pages,'zh/','zh-CN')]);
  if (revision) {
    const root = new URL('../dist/pages/',import.meta.url);
    const files = (await readdir(root,{recursive:true,withFileTypes:true})).filter(f=>f.isFile() && f.name!=='.nojekyll');
    const paths = files.map(f=>pathToFileURL(f.parentPath + '/' + f.name).pathname.slice(root.pathname.length));
    for (let i=0;i<paths.length;i+=5) {
      await Promise.all(paths.slice(i,i+5).map(async path => {
        const actual = Buffer.from(await (await get(pages+path)).arrayBuffer());
        assert.ok(actual.equals(await readFile(new URL(path,root))), 'Published file mismatch: '+path);
      }));
    }
    console.log('Pages files matched:',files.length);
  }
  const report = await (await get(pages+'refunds.json')).json();
  checkRefundReport(report);
  for (const path of ['app.js','refunds.html','refunds.js','retest.js','latency.js','scripts/browser-demo.mjs']) {
    const res=await get(pages+path);
    assert.match(res.headers.get('content-type')||'',path.endsWith('html')?/html/:/javascript/);
    assert.ok((await res.text()).length>100);
  }
  console.log('Pages ready:', published);
}

export async function checkWorker(smoke = false) {
  await Promise.all([homepage(worker,'','en'),homepage(worker,'zh/','zh-CN')]);
  const health = await (await get(worker+'health')).json();
  assert.ok(health.ok && health.database === 'ready', 'Worker has not confirmed D1 readiness');
  console.log('Worker ready: both languages and D1');
  if (!smoke) return;
  const res = await get(worker+'api/state');
  const token = res.headers.get('set-cookie')?.split(';')[0];
  assert.ok(token && token.startsWith('__Host-flywheel='), 'Missing isolated demo session');
  const state = await res.json();
  assert.equal(state.modelReady,false);
  assert.equal(state.judgeReady,false);
  assert.equal(state.runs.length,3);
  assert.equal(state.golden.length,24);
  const headers = {cookie:token, 'content-type':'application/json'};
  const candidate='v2.4.0', baseline='v2.3.1';
  for (const id of [candidate,baseline]) assert.ok(state.versions.some(v=>v.id===id && v.mode==='demo'));
  const run = await (await get(worker+'api/regression', {
    method:'POST', headers, body:JSON.stringify({candidate, baseline, judgeMode:'heuristic'})
  })).json();
  assert.ok(run.demo && run.passed && run.pass===91.7 && run.baselinePass===75);
  const stored = await (await get(worker+'api/run?id='+encodeURIComponent(run.id),{headers})).json();
  assert.equal(stored.id,run.id);
  assert.equal(stored.rows.length,24);
  const data = await (await get(worker+'api/export?target=regression',{headers})).text();
  const rows=data.trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(rows.map(r=>r.id),stored.rows.map(r=>r.id));
  console.log('D1 session: 24 cases, 75% → 91.7%, read-back and JSONL verified');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  for (const arg of args) assert.ok(['--worker','--pages','--smoke','--verify-build'].includes(arg),'Unknown option: '+arg);
  if (args.includes('--verify-build')) assert.match(process.env.GITHUB_SHA||'',/^[0-9a-f]{40}$/);
  const checks=[];
  if (!args.includes('--worker')) checks.push(checkPages(args.includes('--verify-build')?process.env.GITHUB_SHA:null));
  if (!args.includes('--pages')) checks.push(checkWorker(args.includes('--smoke')));
  assert.ok(checks.length>0,'Choose one target or omit both flags');
  for (const result of await Promise.allSettled(checks)) {
    if (result.status==='rejected') {
      console.error(result.reason.message,result.reason.cause?.code||'');
      process.exitCode=1;
    }
  }
}

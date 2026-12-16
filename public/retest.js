import { esc } from './ui.js';

// The studies have separate contemporary baselines. Never pool their timings.
export function showStudy({data,summary}, questions, t, repeated) {
  const {variants,limits} = data.design;
  const names = Object.keys(variants);
  const confirm = Boolean(data.design.probes);
  const stable = Boolean(data.design.stability);
  const v9 = Boolean(variants.v9)&&!stable;
  const windowed = Boolean(data.design.windows);
  const expanded = Boolean(data.design.generalization);
  const v6 = !expanded && Boolean(variants.v6);
  const audited = v6 || expanded;
  const final = Boolean(variants.context);
  const title = {v2:'Terra · V2',v3:'Terra · V3',luna:'Luna · V3',scoped:'Luna · V4',context:'Luna · V5',v6:'Luna · V6',v7:'Luna · V7',v8:'Luna · V8',v9:'Luna · V9',v91:'Luna · V9.1'};
  const seconds = n => (n/1000).toFixed(3)+' s';
  const stats = summary.statistics;
  const paired = summary.comparisons.filter(c=>c.base==='v2');
  const latest = paired[1];
  const risk = r => !r.passed || r.judge.policy.unsupportedQuotes.length;
  const flags = name => data.rows.filter(r=>r.variant===name && r.judge.policy.unsupportedQuotes.length).length;
  const $ = s => document.querySelector(s);
  const arms = [latest.performance.baseline,...paired.map(p=>p.performance.candidate)];
  const max = Math.max(limits.maxTtftP95,...arms.map(a=>a.ttftP95))*1.1;
  const bar = (a,i) => `<div class="bar-label"><span>${title[names[i]]}</span><strong>${seconds(a.ttftP95)}</strong></div>
    <div class="track ${a.ttftP95>limits.maxTtftP95?'candidate':'within'}"><b style="width:${100*a.ttftP95/max}%"></b><i style="left:${100*limits.maxTtftP95/max}%"></i></div>`;
  const count = latest.gates.filter(g=>g.passed).length;
  const metrics = (key,val) => `<div><small>${key}</small><strong>${val}</strong></div>`;
  const gateLabel=(g,i)=>t(esc(g.name),[
        'Pass rate ≥ 90%', 'Pass rate ≥ baseline', 'Critical failure recovery ≥ '+limits.minCritical+'%',
        'No critical regressions', 'Three replays per critical case', 'All critical replies pass',
        'Full response P95 ≤ 2.5 s', stable?'First token P95 ≤ 1 s overall and in every window':'First token P95 ≤ 1 s', 'Cost increase ≤ 20%',
        'Carryover cases ≥ 90%', 'Fresh cases ≥ 90%', 'Fresh pass rate ≥ same-round V2'
      ][i]);
  const blockers=latest.gates.flatMap((g,i)=>g.passed?[]:[gateLabel(g,i)]);
  const version=stable?'V9.1':latest.test.toUpperCase();
  const issues = new Set(data.rows.filter(r=>r.variant===latest.test && risk(r)).map(r=>r.id));
  const total=latest.gates.length;
  const prefix={v91:'LS',v9:'JT',v8:'HX',v7:'GN'}[latest.test], prior=names[1].toUpperCase();
  const slowest=windowed?data.rows.filter(r=>r.variant===latest.test&&r.id.startsWith('RF-'))
    .sort((a,b)=>b.metrics.ttftMs-a.metrics.ttftMs).slice(0,2):[];
  const probePrefix=data.design.diagnosticIds?.[0].split('-')[0];
  const fresh = data.rows.filter(r=>r.id.startsWith(prefix+'-'));
  const changed = pass=>fresh.filter(r=>r.variant===latest.test&&r.passed===pass &&
    fresh.some(other=>other.id===r.id&&other.variant===names[1]&&other.passed!==pass)).map(r=>r.id);
  const gains=changed(true), losses=changed(false);
  const freshRate=key=>(stats[key].unseenPassed*100/30).toFixed(1)+'%';
  const candidate=stats[latest.test];
  const failedFresh=fresh.filter(r=>r.variant===latest.test&&!r.passed).map(r=>r.id);
  const note = expanded ? t(
    `30 道全新题中，${version} 通过 ${candidate.unseenPassed} 道（${freshRate(latest.test)}），${prior} 通过 ${stats[names[1]].unseenPassed} 道，V2 通过 ${stats.v2.unseenPassed} 道。固定回归题通过 ${candidate.previousPassed}/20。客服版本未切换。`,
    `On 30 fresh cases, ${version} passed ${candidate.unseenPassed} (${freshRate(latest.test)}), ${prior} passed ${stats[names[1]].unseenPassed} and V2 passed ${stats.v2.unseenPassed}. ${version} also passed ${candidate.previousPassed}/20 carryover cases. No production model was switched.`)
    : v6 ? t(
    `Luna V6 通过 ${stats.v6.passed}/20 道主评测题。新题单独统计，V6 通过 ${stats.v6.unseenPassed}/20，V2 通过 ${stats.v2.unseenPassed}/20，V5 通过 ${stats.context.unseenPassed}/20。当前仅发布评测报告，客服版本未切换。`,
    `V6 passed ${stats.v6.passed}/20 core cases. On the separate set of 20 fresh cases, V6 passed ${stats.v6.unseenPassed}, V2 passed ${stats.v2.unseenPassed} and V5 passed ${stats.context.unseenPassed}. The support model remains unchanged.`)
    : final ? t('Luna V5 比同轮 Terra V2 快 620 毫秒，单轮通过 19/20，低于基线的 20/20。RF-10 列出了退货条件，却没有追问缺失信息。另有一组多轮追问漏答退款路径。','Luna V5 cut P95 by 620 ms versus the same-round Terra V2 baseline but passed 19 of 20 cases. RF-10 listed eligibility rules without asking for missing details. A separate follow-up omitted the refund method.')
    : confirm ? t('V4 通过了新增的 6 道边界题，43 次回答均无待核对的业务断言。但 MT-04 中，用户已经收到核实通知，客服仍要求再次确认。首字延迟也超过 1 秒上限。','V4 passed all six policy probes, with no unsupported claims flagged across 43 replies. But it asked for confirmation again in MT-04 and missed the one-second latency target.')
    : t('Luna 通过九项检查。复核 RF-08 和 MT-02 时发现，它把定制商品的退货规则用到了普通商品。下一轮 V4 要求分开判断退货资格、运费和退款状态。','Luna passed all nine checks. In RF-08 and MT-02 it applied a custom-item policy to standard goods. V4 separates eligibility, shipping fees and refund status.');
  $('#intro').innerHTML = `<div class="eyebrow"><span class="tag">${stable?t('第八轮 · 分时段复测','Round 8 · Latency stability'):v9?t('第七轮 · 逐件判断与追问','Round 7 · Item decisions and clarification'):windowed?t('第六轮 · 稳定性与延迟','Round 6 · Stability and latency'):expanded?t('第五轮 · 泛化能力','Round 5 · Generalization'):v6?t('第四轮 · 新题与裁判复核','Round 4 · New cases and judge audit'):final?t('第三轮 · 对话更新','Round 3 · Updated facts'):confirm?t('第二轮 · 政策边界','Round 2 · Policy scope'):t('第一轮 · 模型与提示词','Round 1 · Model and prompt')}</span>
    <span>${esc(data.info.started.slice(0,10))}</span> <a href="https://github.com/plii05/llm-eval-flywheel/actions/runs/${esc(data.info.runId)}">GitHub Actions ↗</a>
    ${v9||stable?`<a href="#latency">${t('查看首字延迟专项','Inspect the latency test')} ↗</a>`:''}
    ${audited?`<a href="#${latest.test}-plan">${t('查看测试方案与新题','View study plan and cases')} ↗</a>`:''}</div>
    <h1>${audited?t(`${version} 通过 ${count}/${total} 项发布检查`,`Luna ${version} passed ${count}/${total} release checks`):final?t('首字 P95 降到 934 毫秒，为什么仍暂缓发布？','P95 fell to 934 ms. Why hold the release?'):confirm?t('规则分清了，为什么还要复测？','Clearer rules, but one follow-up missed'):t('精简回答能让首字更快吗？','Does a shorter answer start sooner?')}</h1><p>${note}</p>
    ${stable&&latest.passed?`<p class="ready">${t('已满足本轮发布条件，尚未切换流量。','Release criteria met. Traffic remains unchanged.')}</p>`:''}
    ${expanded&&!latest.passed?`<p class="hold">${t('暂缓发布。','Release held. ')}${t('基础检查通过 ','Core checks passed ')}${latest.gates.slice(0,9).filter(g=>g.passed).length}/9 · ${t('泛化检查通过 ','Generalization checks passed ')}${latest.gates.slice(9).filter(g=>g.passed).length}/3</p>`:''}
    ${stable?stabilityNote(summary.timing,t):''}
    ${stable?`<p id="supplement">${t(`另有条款边界题 ${candidate.scopePassed}/6 通过，${flags(latest.test)} 条回答的依据待核对。点击下方按钮查看原文。`,`Separately, ${candidate.scopePassed}/6 scope probes passed. ${flags(latest.test)} replies were flagged for evidence review. See the cases below.`)}</p>`:''}
    ${stable&&blockers.length?`<p id="blocked"><b>${t('未通过的检查','Unmet checks')}</b> · ${blockers.join(t('、',', '))}</p>`:''}
    ${v9?`<p>${t('关键题回放通过 '+candidate.criticalPasses+'/18。正式样本首字 P95 为 '+arms[2].ttftP95+' 毫秒，上限为 '+limits.maxTtftP95+' 毫秒。','Critical replies passed '+candidate.criticalPasses+'/18. Official first-token P95 was '+arms[2].ttftP95+' ms against a '+limits.maxTtftP95+' ms limit.')}</p>`:windowed?`<p>${t('关键题回放通过 '+candidate.criticalPasses+'/18，首字 P95 为 '+arms[2].ttftP95+' 毫秒（上限 '+limits.maxTtftP95+' 毫秒）。新题需至少通过 27 道，并追平同轮 V2。','Critical replies passed '+candidate.criticalPasses+'/18. First-token P95 was '+arms[2].ttftP95+' ms (limit '+limits.maxTtftP95+' ms). At least 27 fresh cases must pass and the result must match or beat V2.')}</p>`:''}
    ${(stable||windowed)&&failedFresh.length?`<button class="review-issues" type="button" data-change="fresh-fail">${t('查看未通过的新题','Review fresh misses')} · ${failedFresh.length} ↓</button>`:''}
    ${audited&&issues.size?`<button class="review-issues" id="review-${latest.test}" type="button">${t('查看 '+version+' 需复核的 '+issues.size+' 道题','Review '+issues.size+' flagged '+version+' cases')} ↓</button>`:''}`;
  $('#story').innerHTML = `<div class="grid">
    <div class="card"><h2>${t('首字延迟 P95','P95 time to first token')}</h2>${arms.map(bar).join('')}
    <small class="legend">${stable?t('虚线为 1 秒上限。每版 96 次取第 92 个值，各时段 32 次取第 31 个值。','Dashed line at 1 s. Rank 92 of 96 overall and 31 of 32 per window.'):t('虚线为 1 秒上限。每组 32 次回答，升序取第 31 次耗时。','Dashed line at 1 second. P95 is the 31st of 32 ordered timings per variant.')}</small></div>
    <div class="card"><h2>${title[latest.test]} vs Terra · V2</h2><div class="stats">
    ${metrics(t('单轮通过','Cases passed'),stats[latest.test].passed+' / 20')}
    ${expanded?metrics(t('全新题通过率','Fresh pass rate'),freshRate(latest.test)):metrics(t('通过的发布条件','Release checks passed'),count+' / '+total)}
    ${metrics(t('完整回复 P95','P95 full reply'),seconds(arms[2].latencyP95))}
    ${metrics(t('单次回答估算成本变化','Generation cost change'),latest.performance.costDelta.toFixed(2)+'%')}</div>
    <p>${t('同轮对照。单次回答成本不含裁判费，未获条款支持的说法另行标注。','Same-round baseline. Generation cost excludes judging. Unsupported claims are reviewed separately.')}</p></div></div>`;
  const line = (label,value) => `<div class="measure"><span>${label}</span><b>${value}</b></div>`;
  $('#detail').innerHTML = `${stable?stabilityPanel(data,summary.timing,t):''}<h2>${t('三组实测对比','Three variants, same questions')}</h2>
    <p>${t('真实 API，虚构商城条款。20 道单轮题中有 6 道关键题，每题回放 3 次。额外题目不计入单轮通过率。','Real API calls with fictional store terms. Six of the 20 single-turn cases ran three times each. Additional probes are scored separately.')}</p>
    <div class="steps">${names.map((key,i)=>{
      const s=stats[key], a=arms[i];
      return `<article><h3>${title[key]}</h3>
      ${line(t('单轮题','Single turn'),s.passed+'/20')}
      ${line(t('关键题回放','Critical replies'),s.criticalPasses+'/18')}
      ${line(t('首字超过 1 秒','First token > 1 s'),stable?summary.timing.pooled[key].over1s+'/96':s.over1s+'/32')}
      ${line(t('完整回复 P95','P95 full reply'),seconds(a.latencyP95))}
      ${line(t('每千次回答估算','Est. per 1k replies'),'$'+(a.costPerCall*1000).toFixed(4))}
      ${line(t('多轮追问','Follow-ups'),s.followUpsPassed+'/5')}
      ${confirm?line(t('新增边界题','Scope probes'),s.scopePassed+'/6'):''}
      ${expanded?line(t('固定回归题','Carryover cases'),s.previousPassed+'/20'):''}
      ${audited?line(t('全新测试题','Fresh cases'),s.unseenPassed+(expanded?'/30':'/20')):''}
      ${line(t('需核对依据的回答','Flagged for review'),flags(key)+'/'+data.rows.filter(r=>r.variant===key).length)}
      <details><summary>${t('客服提示词','System prompt')}</summary>${esc(variants[key].prompt)}</details></article>`;
    }).join('')}</div>
    ${v9?focusPanel(data,names,t):''}
    ${windowed?timingPanel(summary.timing,data,t,slowest):''}
    ${expanded?generalizationPanel(stats,names,title,t,gains,losses):''}
    <details class="checks" ${expanded&&!latest.passed?'open':''}><summary>${title[latest.test]} · ${t('发布检查','Release checks')} · ${count}/${total}</summary>
      ${latest.gates.map((g,i)=>`<div class="gate"><span>${gateLabel(g,i)}${g.total?`<small>${g.actual}/${g.total} · ${t('至少通过','minimum')} ${g.minimum}/${g.total}</small>`:''}</span>${g.passed?`<span class="tag ok">${t('通过','Pass')}</span>`:`<em>${t('未通过','Fail')}</em>`}</div>`).join('')}
    </details>
    ${audited?judgePanel(summary.verification,data,title,t)+historyPanel(repeated,t):''}
    <h2>${t('逐次复核','Review the replays')}</h2>
    <p>${t('点击题目可查看全部回答、首字延迟与裁判依据。','Expand a case for every reply, first-token timing and judge rationale. Source text is in Chinese.')}</p>
    <div class="filters"><select aria-label="${t('查看用例','View cases')}">
      <option value="all">${t('全部用例','All cases')}</option>
      <option value="flag">${t('未通过或需核对','Failed or flagged')}</option>
      ${audited?`<option value="candidate">${t('仅看 '+version+' 未通过或需核对的题',version+' failures or flags')}</option>`:''}
      <option value="RF">${t('单轮题','Single turn')}</option>
      <option value="MT">${t('多轮追问','Follow-ups')}</option>
      ${confirm?`<option value="SC">${t('新增边界题','Scope probes')}</option>`:''}
      ${expanded?`<option value="NV">${t('固定回归题','Carryover cases')}</option>
        ${windowed?`<option value="${probePrefix}">${t(prior+' 专项复查',prior+' follow-up probes')}</option>
        <option value="tail">${t('首字最慢的两次正式回答','Two slowest first tokens')}</option>
        <option value="RF-07">${t('期限判断 · RF-07','Time limit · RF-07')}</option>`:''}
        <option value="${prefix}">${t('本轮全新题','Fresh cases')}</option>
        <option value="gains">${t(`新题 · ${version} 通过且 ${prior} 未通过`,`Fresh · ${version} passed, ${prior} failed`)}</option>
        <option value="losses">${t(`新题 · ${prior} 通过且 ${version} 未通过`,`Fresh · ${prior} passed, ${version} failed`)}</option>
        ${candidate.breakdown.map((b,i)=>`<option value="group-${i}">${groupName(b.policy,t)}</option>`).join('')}`:''}
      ${stable?`<option value="HX">${t('V8 专项复查','V8 follow-up probes')}</option>`:''}
      ${stable||windowed?`<option value="fresh-fail">${t('本轮新题 · '+version+' 未通过','Fresh · '+version+' failed')}</option>`:''}
      ${v9||stable?focusCases(t).map(([id,label])=>`<option value="${id}">${id} · ${label}</option>`).join(''):''}
      ${v6?`<option value="NV">${t('全新测试题','Fresh cases')}</option>`:''}
    </select><span id="matches" aria-live="polite"></span></div><div id="rows"></div>
    <small>${t('本轮估算总费用','Round estimate')} $${summary.estimatedUsd.toFixed(6)} · ${t('含裁判评分','including judging')} · ${data.rows.length*2+(data.timings?.length||0)+(data.reviews||[]).reduce((n,g)=>n+g.ratings.length,0)} ${t('次 API 调用','API calls')}</small>`;
  if(stable) bindTimings(data,t);
  const cases = questions.map(q=>({...q,rows:data.rows.filter(r=>r.id===q.id)})).filter(q=>q.rows.length);
  function filter() {
    const choice = $('select').value;
    const list = cases.filter(q=>{
      if(choice.startsWith('group-')) return q.id.startsWith(prefix+'-') && q.policy===candidate.breakdown[Number(choice.slice(6))]?.policy;
      if(choice==='fresh-fail') return failedFresh.includes(q.id);
      if(choice==='gains') return gains.includes(q.id);
      if(choice==='losses') return losses.includes(q.id);
      if(choice==='tail') return slowest.some(r=>r.id===q.id);
      if(choice==='candidate') return issues.has(q.id);
      if(choice==='flag') return q.rows.some(risk);
      return choice==='all'||q.id.startsWith(choice);
    });
    $('#matches').textContent=list.length+' / '+cases.length;
    $('#rows').innerHTML=list.map(q=>`<details><summary><span class="tag">${esc(q.id)}</span><span>${esc(q.input)}</span>${q.rows.some(risk)?`<em>${t('需复核','Review')}</em>`:''}</summary>
      ${(q.turns||[]).map(turn=>`<small>${esc(turn.role)} · ${esc(turn.content)}</small>`).join('')}
      <p>${t('参考答案','Reference')} · ${esc(q.reference)}</p>
      <div class="steps">${names.map(name=>`<article><h3>${title[name]}</h3>${q.rows.filter(r=>r.variant===name).map(r=>`
        <b>#${r.repeat} · ${r.metrics.ttftMs} ms · ${r.score}/100</b>
        ${r.passed?'':`<em>${t('未通过','Failed')}</em>`}<p>${esc(r.output)}</p>
        ${r.judge.policy.unsupportedQuotes.map(quote=>`<blockquote>${t('依据待核对','Unsupported')} · ${esc(quote)}</blockquote>`).join('')}
        <small>${esc(r.judge.reasoning)}</small>`).join('')}</article>`).join('')}</div></details>`).join('')||t('没有匹配的记录。','No matching records.');
  }
  function reveal(choice) {
    $('select').value=choice;
    filter();
    $('select').focus({preventScroll:true});
    $('.filters').scrollIntoView({block:'start'});
  };
  const review=$('#review-'+latest.test);
  if(review) review.onclick=()=>reveal('candidate');
  for (const button of document.querySelectorAll('[data-group]')) button.onclick=()=>reveal('group-'+button.dataset.group);
  for (const button of document.querySelectorAll('[data-change]')) button.onclick=()=>reveal(button.dataset.change);
  $('select').onchange=filter;
  filter();
}

function historyPanel(repeated,t) {
  const split=repeated.filter(g=>g.split);
  const phases={retest:1,confirm:2,context:3,v6:4,v7:5,v8:6,v9:7,v91:8};
  return `<details class="history"><summary>${t('历史记录中相同回答的判定分歧','Identical archived replies with conflicting verdicts')} · ${split.length}/${repeated.length}</summary>
    <p>${t('只比较题目、上下文、评分规则和回答完全相同的记录。自然重复的样本单列，未计入计划内的三次评分。','Only exact matches on case, context, grading rules and reply qualify. Historical duplicates are separate from planned triplicates.')}</p>
    ${split.map(g=>`<h3>${esc(g.id)}</h3><blockquote>${esc(g.output)}</blockquote>${g.observations.map(r=>
      `<a href="#${esc(r.phase)}">${t('第 '+phases[r.phase]+' 轮','Round '+phases[r.phase])}</a> · ${r.score}/100 · ${r.passed?t('通过','Pass'):t('未通过','Fail')} · ${r.mustMet?t('必答点齐全','All points covered'):t('必答点遗漏','Required point missed')}
       <p>${esc(r.reasoning)}</p>`).join('')}`).join('')}</details>`;
}

function judgePanel(audit,data,title,t) {
  const verdict = v=>v?t('通过','Pass'):t('未通过','Fail');
  const method = m=>m==='original'?t('原评分方式','Original rubric'):t('逐项核对','Checklist');
  const card = (label,g)=>`<article><h3>${label}</h3>
    <div class="measure">${t('三次通过判定一致','Consistent verdicts')}<b>${g.stable}/${g.groups}</b></div>
    ${g.labeled?`<div class="measure">${t('三次均符合预期','All match expected')}<b>${g.correct}/${g.labeled}</b></div>`:''}
    <div class="measure">${t('需复核','Review')}<b>${g.review}</b></div></article>`;
  const items=audit.details.map((g,i)=>{
    const flags=[g.split&&t('判定分歧','Split verdict'),g.evidence&&t('依据分歧','Evidence changed'),
      g.mismatch&&t('偏离预期','Label mismatch'),g.spread>=10&&t('分差 ≥ 10','Spread ≥ 10')].filter(Boolean);
    const ratings=[...data.reviews[i].ratings];
    if(g.source==='replay') ratings.unshift(data.rows[g.index]);
    return {review:g.review,html:`<details class="rating"><summary><span class="tag">${esc(g.id)}</span>${g.variant?title[g.variant]:method(g.method)}
      <b>${g.scores.join(' / ')}</b>${flags.map(f=>`<em>${f}</em>`).join('')}</summary>
      <p>${esc(g.output)}</p>
      ${g.source==='control'?`<small>${g.expected===null?t('争议样本，无预设结论','Disputed case, no expected label'):t('预期','Expected')+' · '+verdict(g.expected)}</small>`:''}
      <div class="steps">${ratings.map((r,n)=>`<article><h3>#${n+1} · ${r.score} · ${verdict(r.passed)}</h3><p>${esc(r.judge.reasoning)}</p>
        <small>${t('必答点','Required points')} · ${verdict(r.judge.policy.mustMet)}</small>
        ${[r.judge.policy.violationQuote,...r.judge.policy.unsupportedQuotes].filter(Boolean).map(q=>`<blockquote>${esc(q)}</blockquote>`).join('')}</article>`).join('')}</div></details>`};
  });
  return `<div id="audit"><h2>${t('同一份回答，裁判三次打分是否一致？','Does the judge agree with itself?')}</h2>
    <p>${t('抽取 8 道题的三个版本，各自保留原判并追加两次盲评。另将 6 条有预设结论和 1 条有争议的回答分别按两种方式各评三次。判定一致仍可能偏离预期。','Eight questions across three variants received two blind rechecks each. Both rubrics also scored six labeled replies and one disputed reply three times each. Agreement alone does not establish correctness.')}</p>
    <div class="steps">${card(t('实测回答','Live replies'),audit.replays)}${card(method('original'),audit.original)}${card(method('checklist'),audit.checklist)}</div>
    <p>${t('同一份回答的判定、必答点或证据发生变化，分差达到 10 分，或判定与预期不符，都会列为需复核。复评不覆盖首判。','Review is triggered by a change in decision, required points or evidence, a score spread of at least 10, or a mismatch with a label. The first verdict stands.')}</p>
    ${[true,false].map(flag=>{
      const rows=items.filter(o=>o.review===flag);
      return `<details><summary>${flag?t('需复核的评分','Ratings to review'):t('其他评分','Other ratings')} · ${rows.length}</summary>${rows.map(o=>o.html).join('')}</details>`;
    }).join('')}</div>`;
}

// A plan has no measurements. Keep it distinct from completed studies and their JSON.
export function showPlan(plan,t) {
  const {design,unseen,audit,repeated}=plan;
  const $=s=>document.querySelector(s);
  const key=Object.keys(design.variants).at(-1), stable=key==='v91', version=stable?'V9.1':key.toUpperCase();
  const v9=key==='v9', windowed=Boolean(design.windows), expanded=Boolean(design.generalization);
  $('#intro').innerHTML=`<span class="tag">${version} · ${t('测试方案','Study plan')}</span>
    <h1>${stable?t('首字能在三个时段都达标吗？','Does first-token latency hold in every window?'):v9?t('多件商品能分别判断吗？该追问什么？','Which items qualify? What needs clarification?'):windowed?t('精简提示词后，回答更快、更稳定吗？','Does a shorter prompt improve speed and stability?'):expanded?t('新题怎样影响发布决定？','How do fresh cases affect release?'):t('V6 能只追问缺少的信息吗？','Can V6 ask for just the missing facts?')}</h1>
    <p><a href="#${key}">← ${t('返回 '+version+' 实测报告','Back to '+version+' results')}</a></p>`;
  $('#story').innerHTML=`<div class="grid">
    <div class="card"><h2>${stable?t('对比 V2、V9 与 V9.1','Compare V2, V9 and V9.1'):v9?t('对比 V2、V8 与 V9','Compare V2, V8 and V9'):windowed?t('对比 V2、V7 与 V8','Compare V2, V7 and V8'):expanded?t('对比 V2、V6 与 V7','Compare V2, V6 and V7'):t('对比 V2、V5 与 V6','Compare V2, V5 and V6')}</h2>
      <p>${stable?t('V9 与 V9.1 共用模型和提示词。三版轮流独立生成，每批 4 次。V9.1 每次新建 HTTPS 连接。全部生成结束后再盲评。整体与三个时段的首字 P95 都须在 1 秒内。','Same model and prompt for V9 and V9.1. Rotate isolated blocks of four requests per batch. V9.1 opens fresh HTTPS connections. Grade after all generation. First-token P95 must be at most 1 second overall and in each window.'):windowed?t('每轮同时对照三版，每版回答相同的 20 道题。关键题每轮都评分，普通题预先指定一轮评分。其余样本仅测速。','Each of three windows pairs all versions on 20 cases. Score critical cases every time and ordinary cases in one predetermined window. Other calls measure timing only.'):expanded?t('逐项判断条件是否满足，区分信息缺失和条款未规定。只追问确实需要的事实。','Check each condition. Ask only for missing facts and acknowledge gaps in the policy.'):t('信息不足时主动追问缺项，沿用已经确认的事实。询问退款时间时，说明退款路径和时效限制。','Ask for missing facts, keep confirmed details and explain both the refund route and timing limits.')}</p>
      <details><summary>${version} ${t('客服提示词','prompt')}</summary>${esc(design.variants[key].prompt)}</details></div>
    <div class="card"><h2>${t('相同回答独立评三次','Three ratings per reply')}</h2>
      <p>${t('保留原判。判定或依据变化、分差达到 10 分、与预设结论不符时，标记复核。','Keep the original decision. Flag changes in verdict or evidence, a score range of 10 or more, or a mismatch with the expected label.')}</p>
      ${historyPanel(repeated,t)}</div></div>`;
  $('#detail').innerHTML=`<h2>${t(unseen.cases.length+' 道全新测试题',unseen.cases.length+' fresh test cases')}</h2>
    <p>${expanded?t('20 道单轮题与 10 道多轮题。保留前九项要求，另需固定回归题通过至少 18/20、本轮新题通过至少 27/30，且本轮新题通过率不低于同轮 V2。','20 single turns and 10 follow-ups. In addition to the original nine checks, pass at least 18/20 carryover cases and 27/30 fresh cases, matching or beating V2 on the fresh set.'):t('15 道单轮题，5 道多轮题。与原 20 题分开统计，保留原有九项发布条件。','15 single turns and five follow-ups, scored separately from the original 20 cases and nine release checks.')}</p>
    ${stable?`<p>${t('每版首字测速 3 × 32 次，含首次连接。质量评分按预定的 32 次单轮回答，另 64 次只计入首字检查。','Each variant has 3 × 32 timed requests including initial connections. Grade 32 preselected core replies. The other 64 contribute only to first-token checks.')}</p>`:''}
    ${v9||stable?`<p>${t('三轮开始时间至少相隔 4 分钟。HX-01、HX-06、HX-08 单独复查，SC-01 留在条款边界组。它们均不占新题名额。','Window starts are at least four minutes apart. HX-01, HX-06 and HX-08 are separate probes. SC-01 stays in the scope set. All four are excluded from the fresh set.')}</p>`:''}
    <details><summary>${t('商城条款','Store terms')}</summary>${esc(plan.context)}</details>
    <details><summary>${t('裁判对照样本','Judge controls')} · ${audit.controls.length}</summary>
    ${audit.controls.map(c=>`<p><b>${esc(c.id)} · ${c.expected===null?t('争议样本','Disputed'):c.expected?t('预期通过','Expected pass'):t('预期未通过','Expected fail')}</b>　${esc(c.output)}</p>`).join('')}</details>
    <div id="rows">${unseen.cases.map(q=>`<details><summary><span class="tag">${esc(q.id)}</span><span>${esc(q.input)}</span></summary>
      ${(q.turns||[]).map(r=>`<small>${esc(r.role)} · ${esc(r.content)}</small>`).join('')}
      <p>${t('参考答案','Reference')} · ${esc(q.reference)}</p></details>`).join('')}</div>`;
}

function groupName(policy,t) {
  const en = {
    '缺失信息':'Missing facts', '反例与多商品':'Exceptions and mixed orders',
    '条款未覆盖':'Policy gaps', '流程与费用':'Process and costs',
    '更正事实':'Corrections', '跨轮指代':'Conversation context'
  };
  return esc(t(policy,en[policy]||policy));
}

function generalizationPanel(stats,names,title,t,gains,losses) {
  const candidate=stats[names[2]], version=names[2]==='v91'?'V9.1':names[2].toUpperCase(), prior=names[1].toUpperCase();
  return `<div class="generalization">
    <h2>${t('30 道新题，哪些场景容易出错？','Where did the models struggle on fresh cases?')}</h2>
    <p>${t('新题至少通过 27 道，且通过数不能低于同轮 V2。固定回归的 20 题另算，至少通过 18 道。点击场景查看原始回答。','Pass at least 27 fresh cases and match or beat V2. At least 18 of 20 carryover cases must also pass. Select a topic to inspect replies.')}</p>
    <div class="pair-filter">
      <button data-change="gains" type="button">${t(`${version} 通过、${prior} 未通过`,`${version} passed, ${prior} failed`)} · ${gains.length} ↘</button>
      <button data-change="losses" type="button">${t(`${prior} 通过、${version} 未通过`,`${prior} passed, ${version} failed`)} · ${losses.length} ↘</button>
    </div>
    <table><thead><tr><th scope="col">${t('场景','Topic')}</th>${names.map(k=>`<th scope="col">${title[k].split(' · ')[1]}</th>`).join('')}</tr></thead>
    <tbody>${candidate.breakdown.map((group,i)=>`<tr><th scope="row">
      <button type="button" data-group="${i}">${groupName(group.policy,t)} ↘</button></th>
      ${names.map(k=>{
        const b=stats[k].breakdown[i];
        return `<td><span class="tag ${b.passed===b.total?'ok':''}">${b.passed}/${b.total}</span></td>`;
      }).join('')}</tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row">${t('新题合计','Fresh total')}</th>${names.map(k=>`<td>${stats[k].unseenPassed}/30</td>`).join('')}</tr></tfoot>
    </table>
    <small>${t('每类仅 5 题，用于定位错误。各题只生成一次，抽样复评沿用首次判定。','Five cases per topic help locate failures. Each reply is generated once. Blind rechecks preserve its first verdict.')}</small></div>`;
}

function timingPanel({windows,pooled},data,t,slowest) {
  const clock=ms=>new Date(ms+8*3600000).toISOString().slice(11,19);
  const passed=(key,prefix)=>data.rows.filter(r=>r.variant===key&&r.id.startsWith(prefix)&&r.passed).length;
  const versions=Object.keys(data.design.variants);
  const [,before,after]=versions, prior=before.toUpperCase(), current=after.toUpperCase();
  const probe=data.design.diagnosticIds[0].split('-')[0];
  const spaced=Boolean(data.design.minWindowSpacingMs);
  const headings=versions.map(key=>`<th scope="col">${key.toUpperCase()}</th>`).join('');
  const row=(label,stats,metric)=>`<tr><th scope="row">${label}</th>${versions.map(key=>`<td>${stats[key][metric]}</td>`).join('')}</tr>`;
  const {variants}=data.design;
  return `<div class="timing">
    <h2>${t('三轮同题测速，首字延迟是否稳定？','How did first-token latency vary across windows?')}</h2>
    <p>${t(
      `同一款 Luna 模型，两版提示词分别为 ${variants[before].prompt.length} 字和 ${variants[after].prompt.length} 字。60 对同题请求中，${current} 有 ${pooled.faster} 次首字更快，${pooled.ties} 次持平。逐对相减（${current} − ${prior}）的中位数为 ${pooled.medianDelta} 毫秒。`,
      `Same Luna model, ${variants[before].prompt.length} vs ${variants[after].prompt.length} characters. ${current} delivered the first token sooner in ${pooled.faster} of 60 pairs, with ${pooled.ties} ties. Median paired difference (${current} − ${prior}) was ${pooled.medianDelta} ms.`)}</p>
    ${spaced?`<small>${t('各轮开始时间至少相隔 4 分钟。展开下方明细可查看 60 次测速中有多少次等待响应头超过 1 秒。','Windows start at least four minutes apart. Expand the details for counts of requests that waited over one second for headers.')}</small>`:''}
    <table><caption>${t('每轮首字 P95（毫秒）· 北京时间','First-token P95 in ms · UTC+8')}</caption>
    <thead><tr><th scope="col">${t('测量时段','Window')}</th>${headings}</tr></thead>
    <tbody>${windows.map(w=>row(clock(w.start)+' – '+clock(w.end),w.stats,'ttftP95')).join('')}</tbody>
    <tfoot>${row(t('三轮合计','Pooled'),pooled.stats,'ttftP95')}</tfoot></table>
    <small>${t('同一次实验分三轮，每版每轮测同样的 20 题，P95 取第 19 个值。正式延迟指标只看预先选定的 32 次，额外 28 次仅测速。短期波动无法单独归因于提示词或 API。','Three windows in one run. Each version saw the same 20 cases per window. P95 uses rank 19. Release timing uses 32 preselected replies. The extra 28 measure speed. Short-term fluctuations cannot isolate prompt and API effects.')}</small>
    ${spaced?`<p class="sample-note">${t(
      `正式 32 次取第 31 个值（${slowest[1].metrics.ttftMs} ms），全部 60 次取第 57 个值（${pooled.stats[after].ttftP95} ms）。两组都按首字耗时从低到高排列，发布只采用前者。`,
      `Release P95 uses rank 31 of 32 (${slowest[1].metrics.ttftMs} ms). Pooled P95 uses rank 57 of 60 (${pooled.stats[after].ttftP95} ms). Both order first-token times from fastest to slowest. Only the first set counts for release.`)}</p>`:''}
    <details><summary>${t('查看响应头、完整回复与重点题','Headers, full replies and targeted replays')}</summary>
    <table><thead><tr><th scope="col">${t('三轮合计','Pooled')}</th>${headings}</tr></thead><tbody>
    ${row(t('响应头 P95 (ms)','Headers P95 (ms)'),pooled.stats,'headersP95')}
    ${row(t('完整回复 P95 (ms)','Full P95 (ms)'),pooled.stats,'latencyP95')}
    ${spaced?row(t('首字超过 1 秒','First token > 1 s'),pooled.stats,'over1s')+
      row(t('其中响应头超过 1 秒','Of which headers > 1 s'),pooled.stats,'headersOver1s'):''}
    ${['RF-07',probe].map((k,i)=>`<tr><th scope="row"><button type="button" data-change="${k}">${i?t(prior+' 专项复查',prior+' follow-up'):'RF-07'} ↘</button></th>
      ${versions.map(key=>`<td>${passed(key,k)}/3</td>`).join('')}</tr>`).join('')}
    </tbody></table>
    <small>${t('RF-07 每轮评分一次。以下复查题单独统计，未计入新题。','RF-07 was graded once per window. These follow-up probes are excluded from the fresh set.')} ${data.design.diagnosticIds.map(esc).join(' · ')}</small>
    <table class="slowest"><caption>${current} · ${t('正式样本中首字最慢的两次（毫秒）','Two slowest official first tokens (ms)')}</caption>
      <thead><tr><th scope="col">${t('题号与回放','Case and replay')}</th>
      <th scope="col">${t('响应头','Headers')}</th><th scope="col">${t('首字','First token')}</th><th scope="col">${t('完整回复','Full reply')}</th></tr></thead>
      <tbody>${slowest.map(({id,repeat,metrics:m},i)=>`<tr><th scope="row">${esc(id)} #${repeat}${i?' · P95':''}</th>
        <td>${m.headersMs}</td><td><strong>${m.ttftMs}</strong></td><td>${m.latencyMs}</td></tr>`).join('')}</tbody>
    </table>
    <small>${t('各列均从发出请求计时。32 次回答按首字耗时由快到慢排列，第 31 次决定 P95。','Times start at dispatch. With 32 replies ordered fastest to slowest, rank 31 determines first-token P95.')}</small>
    <button type="button" data-change="tail">${t('查看对应题目和回答','Inspect the associated cases')} ↘</button></details>
  </div>`;
}

function focusCases(t) {
  return [
    ['HX-01',t('主动询问签收日期','Ask for delivery date')],
    ['HX-08',t('汇总多件商品的结论','Combine item decisions')],
    ['SC-01',t('分开判断退货资格和运费','Separate eligibility and shipping')]
  ];
}

function focusPanel(data,names,t) {
  const rows=focusCases(t).map(([id,label])=>{
    const cells=names.map(v=>{
      const answer=data.rows.find(r=>r.id===id&&r.variant===v);
      return `<td>${answer.passed?`<span class="tag ok">${t('通过','Pass')}</span>`:`<em>${t('未过','Fail')}</em>`}</td>`;
    });
    return `<tr><th scope="row"><button type="button" data-change="${id}">${id} ↘<small>${label}</small></button></th>${cells.join('')}</tr>`;
  });
  return `<div class="focus-cases">
    <h2>${t('V8 上轮答错的三题，这次答对了吗？','How did the three previous V8 misses perform?')}</h2>
    <p>${t('三版都在本轮重新作答。点击题号查看原文和评分依据。三题只用于复查，不计入 30 道新题。','All three versions answered again in this run. Choose a case to see the replies and grading. These cases are separate from the 30 fresh cases.')}</p>
    <table><thead><tr><th scope="col">${t('复查内容','Previous miss')}</th>${names.map(v=>`<th scope="col">${v.toUpperCase()}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table>
  </div>`;
}

function stabilityNote({pooled,windows},t) {
  const result=pooled.v91;
  const values=windows.map(w=>w.stats.v91.ttftP95).join(' / ');
  return `<p id="stability-note"><span class="tag ${result.passed?'ok':'miss'}">${result.passed?t('首字达标','Latency passed'):t('首字未达标','Latency missed')}</span>
    ${t(`96 次合计 P95 为 ${result.ttftP95} 毫秒，三个时段分别为 ${values} 毫秒。`,
      `P95 across 96 calls was ${result.ttftP95} ms. Windows measured ${values} ms.`)}</p>`;
}

function stabilityPanel(data,{windows,pooled},t) {
  const arms=Object.keys(data.design.variants);
  const time=ms=>new Date(ms+28800000).toISOString().slice(11,19);
  const value=m=>`<td class="${m.withinLimit?'met':'missed'}">${m.ttftP95}</td>`;
  return `<div id="stability" class="timing">
    <h2>${t('每个时段都在 1 秒内吗？','Did every window meet the one-second limit?')}</h2>
    <p>${t('每版每轮 32 次，含首次连接。整体和三个时段的首字 P95 都须在 1 秒内。每个时段最多允许 1 次超过 1 秒。','Each window includes all 32 calls per version, even the first connection. A P95 above one second overall or in any window blocks release.')}</p>
    <table><caption>${t('首字 P95（毫秒） · 北京时间','First-token P95 in ms · UTC+8')}</caption><thead>
      <tr><th scope="col">${t('开始时间','Start')}</th><th scope="col">V2</th><th scope="col">V9</th><th scope="col">V9.1</th></tr></thead>
      <tbody>${windows.map(w=>`<tr><th scope="row">${time(w.start)}</th>${arms.map(k=>value(w.stats[k])).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">${t('总体','Overall')}</th>${arms.map(k=>value(pooled[k])).join('')}</tr></tfoot>
    </table>
    <small>${t('各时段达标数','Windows within target')} · ${arms.map((k,i)=>['V2','V9','V9.1'][i]+' '+pooled[k].windowsWithinLimit+'/3').join(' · ')}</small>
    <p>${t('V9 和 V9.1 的模型、提示词相同。V9 使用默认客户端，V9.1 每次新建连接。每批 4 个请求，三版轮换顺序，全部生成后才评分。','V9 and V9.1 share a model and prompt. V9 uses the default client and V9.1 opens fresh connections. Blocks rotate in batches of four. Judging starts after generation ends.')}</p>
    <p>${t(`同轮 V9 的首字 P95 为 ${pooled.v9.ttftP95} 毫秒，V9.1 为 ${pooled.v91.ttftP95} 毫秒。两组在不同时刻发出请求，无法单独确定连接策略的影响。`,`Same-run first-token P95 was ${pooled.v9.ttftP95} ms for V9 and ${pooled.v91.ttftP95} ms for V9.1. The blocks ran at different times, so this comparison cannot isolate the effect of connection policy.`)}</p>
    <small>${t('从请求发出计至首段正文，不含排队时间。完整回答 P95、成本与单轮质量仍按预先选定的 32 次计算。','First content is timed from dispatch, excluding queueing. Full-response P95, cost and core quality still use the 32 preselected replies.')}</small>
    <details id="sample-breakdown"><summary>${t('查看 V9.1 的 96 次首字计时','Inspect 96 V9.1 first-token timings')}</summary>
      <label><input type="checkbox" id="slow-only"> ${t('只看超过 1 秒的请求','Only calls above one second')}</label>
      <span id="timed-count" aria-live="polite"></span>
      <small>${t('按首字耗时由慢到快排列。星号标记参与质量评分的回答。','Slowest first. Stars indicate graded core replies.')}</small>
      <table class="timed-calls"><thead><tr><th>${t('轮次 · 题号','Window · Case')}</th><th>${t('建连','Setup')}</th>
        <th>${t('响应头','Headers')}</th><th>${t('首字','First')}</th><th>${t('完整','Full')}</th></tr></thead><tbody></tbody></table>
    </details></div>`;
}

function bindTimings(data,t) {
  const calls=[...data.rows,...data.timings].filter(r=>r.variant==='v91'&&r.window)
    .sort((a,b)=>b.metrics.ttftMs-a.metrics.ttftMs);
  const only=document.querySelector('#slow-only');
  const render=()=>{
    const filtered=calls.filter(r=>!only.checked||r.metrics.ttftMs>data.design.limits.maxTtftP95);
    document.querySelector('#timed-count').textContent=`  ·  ${filtered.length} / ${calls.length}  ·  ms`;
    document.querySelector('.timed-calls tbody').innerHTML=filtered.map(r=>{
      const m=r.metrics;
      return `<tr><th scope="row">${r.window} · ${esc(r.id)} #${r.repeat}${r.judge?' *':''}</th>
        <td>${m.setupMs}</td><td>${m.headersMs}</td><td class="${m.ttftMs>1000?'missed':'met'}">${m.ttftMs}</td><td>${m.latencyMs}</td></tr>`;
    }).join('')||`<tr><td colspan="5">${t('没有首字超过 1 秒的请求','No requests exceeded one second')}</td></tr>`;
  };
  only.onchange=render;
  render();
}

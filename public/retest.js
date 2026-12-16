import { esc } from './ui.js';

// The studies have separate contemporary baselines. Never pool their timings.
export function showStudy({data,summary}, questions, t) {
  const {variants,limits} = data.design;
  const names = Object.keys(variants);
  const confirm = Boolean(variants.scoped);
  const final = Boolean(variants.context);
  const title = {v2:'Terra · V2',v3:'Terra · V3',luna:'Luna · V3',scoped:'Luna · V4',context:'Luna · V5'};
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
  const note = final ? t('Luna V5 比同轮 Terra V2 快 620 毫秒，单轮通过 19/20，低于基线的 20/20。RF-10 列出了退货条件，却没有追问缺失信息。另有一组多轮追问漏答退款路径。','Luna V5 cut P95 by 620 ms versus the same-round Terra V2 baseline but passed 19 of 20 cases. RF-10 listed eligibility rules without asking for missing details. A separate follow-up omitted the refund method.')
    : confirm ? t('V4 通过了新增的 6 道边界题，43 次回答均无待核对的业务断言。但 MT-04 中，用户已经收到核实通知，客服仍要求再次确认。首字延迟也超过 1 秒上限。','V4 passed all six policy probes, with no unsupported claims flagged across 43 replies. But it asked for confirmation again in MT-04 and missed the one-second latency target.')
    : t('Luna 通过九项检查。复核 RF-08 和 MT-02 时发现，它把定制商品的退货规则用到了普通商品。下一轮 V4 要求分开判断退货资格、运费和退款状态。','Luna passed all nine checks. In RF-08 and MT-02 it applied a custom-item policy to standard goods. V4 separates eligibility, shipping fees and refund status.');
  $('#intro').innerHTML = `<div class="eyebrow"><span class="tag">${final?t('第三轮 · 对话更新','Round 3 · Updated facts'):confirm?t('第二轮 · 政策边界','Round 2 · Policy scope'):t('第一轮 · 模型与提示词','Round 1 · Model and prompt')}</span>
    2026-12-16 · <a href="https://github.com/plii05/llm-eval-flywheel/actions/runs/${esc(data.info.runId)}">GitHub Actions ↗</a></div>
    <h1>${final?t('首字 P95 降到 934 毫秒，为什么仍暂缓发布？','P95 fell to 934 ms. Why hold the release?'):confirm?t('规则分清了，为什么还要复测？','Clearer rules, but one follow-up missed'):t('精简回答能让首字更快吗？','Does a shorter answer start sooner?')}</h1><p>${note}</p>`;
  $('#story').innerHTML = `<div class="grid">
    <div class="card"><h2>${t('首字延迟 P95','P95 time to first token')}</h2>${arms.map(bar).join('')}
    <small class="legend">${t('虚线为 1 秒上限。每组 32 次回答，升序取第 31 次耗时。','Dashed line at 1 second. P95 is the 31st of 32 ordered timings per variant.')}</small></div>
    <div class="card"><h2>${title[latest.test]} vs Terra · V2</h2><div class="stats">
    ${metrics(t('单轮通过','Cases passed'),stats[latest.test].passed+' / 20')}
    ${metrics(t('通过的发布条件','Release checks passed'),count+' / 9')}
    ${metrics(t('完整回复 P95','P95 full reply'),seconds(arms[2].latencyP95))}
    ${metrics(t('单次回答估算成本变化','Generation cost change'),latest.performance.costDelta.toFixed(2)+'%')}</div>
    <p>${t('同轮对照。单次回答成本不含裁判费，未获条款支持的说法另行标注。','Same-round baseline. Generation cost excludes judging. Unsupported claims are reviewed separately.')}</p></div></div>`;
  const line = (label,value) => `<div class="measure"><span>${label}</span><b>${value}</b></div>`;
  $('#detail').innerHTML = `<h2>${t('三组实测对比','Three variants, same questions')}</h2>
    <p>${t('真实 API，虚构商城条款。20 道单轮题中有 6 道关键题，每题回放 3 次。额外题目不计入单轮通过率。','Real API calls with fictional store terms. Six of the 20 single-turn cases ran three times each. Additional probes are scored separately.')}</p>
    <div class="steps">${names.map((key,i)=>{
      const s=stats[key], a=arms[i];
      return `<article><h3>${title[key]}</h3>
      ${line(t('单轮题','Single turn'),s.passed+'/20')}
      ${line(t('关键题回放','Critical replies'),s.criticalPasses+'/18')}
      ${line(t('首字超过 1 秒','First token > 1 s'),s.over1s+'/32')}
      ${line(t('完整回复 P95','P95 full reply'),seconds(a.latencyP95))}
      ${line(t('每千次回答估算','Est. per 1k replies'),'$'+(a.costPerCall*1000).toFixed(4))}
      ${line(t('多轮追问','Follow-ups'),s.followUpsPassed+'/5')}
      ${confirm?line(t('新增边界题','Scope probes'),s.scopePassed+'/6'):''}
      ${line(t('需核对依据的回答','Flagged for review'),flags(key)+'/'+(confirm?43:37))}
      <details><summary>${t('客服提示词','System prompt')}</summary>${esc(variants[key].prompt)}</details></article>`;
    }).join('')}</div>
    <details class="checks"><summary>${title[latest.test]} · ${t('九项发布检查','Nine release checks')} · ${count}/9</summary>
      ${latest.gates.map((g,i)=>`<div class="gate"><span>${t(esc(g.name),[
        'Pass rate ≥ 90%', 'Pass rate ≥ baseline', 'Critical failure recovery (no baseline failures)',
        'No critical regressions', 'Three replays per critical case', 'All critical replies pass',
        'Full response P95 ≤ 2.5 s', 'First token P95 ≤ 1 s', 'Cost increase ≤ 20%'
      ][i])}</span>${g.passed?`<span class="tag ok">${t('通过','Pass')}</span>`:`<em>${t('未通过','Fail')}</em>`}</div>`).join('')}
    </details>
    <h2>${t('逐次复核','Review the replays')}</h2>
    <p>${t('点击题目可查看全部回答、首字延迟与裁判依据。','Expand a case for every reply, first-token timing and judge rationale. Source text is in Chinese.')}</p>
    <div class="filters"><select aria-label="${t('查看用例','View cases')}">
      <option value="all">${t('全部用例','All cases')}</option>
      <option value="flag">${t('未通过或需核对','Failed or flagged')}</option>
      <option value="RF">${t('单轮题','Single turn')}</option>
      <option value="MT">${t('多轮追问','Follow-ups')}</option>
      ${confirm?`<option value="SC">${t('新增边界题','Scope probes')}</option>`:''}
    </select><span id="matches" aria-live="polite"></span></div><div id="rows"></div>
    <small>${t('本轮估算总费用','Round estimate')} $${summary.estimatedUsd.toFixed(6)} · ${t('含裁判评分','including judging')} · ${data.rows.length*2} ${t('次 API 调用','API calls')}</small>`;
  const cases = questions.map(q=>({...q,rows:data.rows.filter(r=>r.id===q.id)})).filter(q=>q.rows.length);
  function filter() {
    const choice = $('select').value;
    const list = cases.filter(q=>choice==='all'||(choice==='flag'?q.rows.some(risk):q.id.startsWith(choice)));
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
  $('select').onchange=filter;
  filter();
}

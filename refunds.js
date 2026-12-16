import { esc } from './ui.js';
import { showLatency } from './latency.js';
import { showStudy, showPlan } from './retest.js';

const en = new URLSearchParams(location.search).get('lang') === 'en';
const t = (zh, english) => en ? english : zh;
const $ = selector => document.querySelector(selector);
const label = side => side === 'baseline' ? t('基线','Baseline') : t('候选','Candidate');
const tag = (text, cls = '') => `<span class="tag ${cls}">${esc(text)}</span>`;
const seconds = n => (n/1000).toFixed(3)+' s';
const sections = {
  v91:t('V9.1 · 分时段复测','V9.1 · Three windows'),
  v9:t('V9 · 逐件判断与追问','V9 · Items and follow-ups'),
  latency:t('首字延迟专项','Latency test'),
  v8:t('V8 · 稳定性与延迟','V8 · Stability and latency'),
  v7:t('V7 · 泛化能力','V7 · Generalization'),
  v6:t('V6 · 裁判复核','V6 · Judge audit'),
  context:t('第三轮 · 对话更新','Context retest'), confirm:t('第二轮 · 政策边界','Policy retest'), retest:t('第一轮 · 模型对比','Model comparison'),
  decision:t('原始评测','Original study'), cases:t('单轮回放 · 20','Single turn · 20'),
  dialogue:t('多轮追问 · 5','Follow-ups · 5'), controls:t('盲测对照 · 3','Blind pairs · 3')
};
document.documentElement.lang = en ? 'en' : 'zh-CN';
document.title = t('退款客服实测','Refund support study') + ' · Flywheel';
$('#home').href = en ? './' : './zh/';
$('#lang').textContent = t('English','中文');
$('#download').textContent = t('下载原始报告','Run JSON');
$('#sections').ariaLabel = t('实测与复核','Evidence');

function show({report,summary,dialogues,pairs,multiRun,controlRun,studies,questions,plan,v7Plan,v8Plan,v9Plan,v91Plan,repeated,transport}) {
  const {run,gatesConfigured:limits} = report;
  const {metrics:{baseline:b,candidate:c},change,gatesPassed} = summary;
  $('#intro').innerHTML = `<div class="eyebrow"><em>${t('暂缓发布','Release held')}</em> ${esc(run.id)} · ${esc(run.judgeModel)} · ${run.createdAt.slice(0,10)}</div>
    <h1>${t('退款客服通过全部 20 题，为什么暂缓发布？','Both prompts passed all 20 cases. Why hold the release?')}</h1>
    <p>${t('候选版首字延迟 P95 缩短了 329 毫秒，仍比发布上限高 374 毫秒。此次评测使用真实模型和虚构商城政策。','The candidate cut P95 time to first token by 329 ms but still exceeded the limit by 374 ms. A real model answered questions about a fictional store.')}</p>`;
  const bar = (name,m) => `<div class="bar-label"><span>${label(name)} · ${m.over}/${m.calls} ${t('次超过 1 秒','over 1 s')}</span><strong>${seconds(m.ttft)}</strong></div>
    <div class="track ${name}"><b style="width:${m.ttft/20}%"></b><i style="left:${limits.maxTtftP95/20}%"></i></div>`;
  const stat = (text,n) => `<div><small>${text}</small><strong>${n}</strong></div>`;
  $('#story').innerHTML = `<div class="grid">
    <div class="card"><h2>${t('首字延迟 P95','P95 time to first token')}</h2>
      ${bar('baseline',b)}${bar('candidate',c)}
      <small class="legend">${t('虚线为 1 秒上限。每版 32 次回放，P95 取耗时从小到大第 31 个值。','Dashed line at 1 second. P95 is the 31st of 32 ordered timings per prompt.')}</small>
      <p>${t('首字延迟 P95 降低了，但超过 1 秒的次数从 5 次增至 7 次。每版只测了 32 次，仍需复测。','P95 fell, yet more replies exceeded one second. Repeat the measurement on a larger sample.')}</p></div>
    <div class="card"><h2>${t('候选版发布检查','Candidate checks')}</h2><div class="stats">
      ${stat(t('通过题数','Cases passed'),c.passed+' / '+run.count)}${stat(t('通过的发布条件','Release checks passed'),gatesPassed+' / '+run.gates.length)}
      ${stat(t('完整回复 P95','P95 full reply'),seconds(c.latency))}${stat(t('单次回答成本变化','Cost per response'), '+'+change.toFixed(2)+'%')}</div>
      <p>${t('完整回复 P95 从 2.374 秒降至 1.901 秒。按原报告的单价计算，单次回答成本增幅接近 20% 上限，不含裁判费用。','P95 full reply time fell from 2.374 s to 1.901 s. Generation cost rose close to the 20% cap at the recorded rates, excluding judging.')}</p></div></div>`;
  const labels = ['Pass rate at least 90%','Pass rate at least as high as baseline','Critical failure recovery (no baseline failures)',
    'No new critical failures','Three replays on both sides per critical case','Stable critical responses',
    'P95 full reply within 2.5 s','P95 first token within 1 s','Generation cost increase within 20%'];
  function decision(){
    const step = (heading, body, key) => `<article><h3>${heading}</h3><p>${body}</p><a href="#${key}">${sections[key]} ↗</a></article>`;
    return `<h2>${t('从回答复核到发布决策','Three checks behind the decision')}</h2>
    <p>${t('三组实验分别回答不同问题。只有单轮回归的 20 题参与本次发布判定。','Only the 20 single-turn cases determine the release. The two additional studies test different risks. Original responses are in Chinese.')}</p>
    <div class="steps">
      ${step(t('01　追问后还有依据吗？','01　Follow-up risk'),t('复核 MT-05 时发现，基线把到账时间归因于支付渠道。政策没有这项解释。候选提示词要求标明未知事项，5 组对话中被标注的回答从 1 条降至 0 条。','In MT-05 the baseline blamed payment channels without support. The revised prompt calls out unknowns. Review flags fell from 1 to 0 across five pairs.'),'dialogue')}
      ${step(t('02　裁判能识别编造吗？','02　Judge calibration'),t('补入自动重试、审核顺序、周末打款三组对照，每组含一条无依据断言和一条谨慎回答。裁判拦下 3 条断言，放行 3 条谨慎回答。','Add retry, queue order and weekend controls. The judge rejected all three invented claims and accepted all three qualified replies.'),'controls')}
      ${step(t('03　可以放量吗？','03　Canary eligibility'),t('六道关键题每版各跑三次，均通过。候选仍未达到首字延迟要求。保留基线，固定题集与并发复测，九项条件全部通过后再考虑灰度。','All critical repeats passed. Keep the baseline and retest at fixed concurrency. Consider a canary only after all nine checks pass.'),'cases')}
    </div>
    <details><summary>${t('对比两版提示词和商城政策','Compare prompts and policy')}</summary>
      ${report.versions.map((v,i)=>`<h3>${label(i?'candidate':'baseline')}</h3><p>${esc(v.prompt)}</p>`).join('')}
      <blockquote>${esc(report.snapshot[0].context)}</blockquote></details>
    <h2>${t('逐项核对发布条件','Release checklist')}</h2>
    ${run.gates.map((g,i)=>`<div class="gate"><span>${esc(en?labels[i]:g.name)}${i===2&&!en?'（基线无关键失败）':''}</span>${g.passed?tag(t('通过','Pass'),'ok'):`<em>${t('未通过','Hold')}</em>`}</div>`).join('')}`;
  }
  const flag = quotes => quotes.length ? `<blockquote>${t('待核实原句','Check source')} · ${esc(quotes.join(' / '))}</blockquote>` : '';
  function followUps(){
    return `<h2>${t('事实发生变化后，回答是否跟着改？','Does the answer reflect the latest facts?')}</h2>
      <p>${t('每组仅复核最后一轮。标记代表缺少依据，单独统计，与明确违规分开。','Only the final reply is annotated. Missing support is tracked separately from a policy violation.')} · ${multiRun}</p>
      ${dialogues.map(d=>`<details ${d.id==='MT-05'?'open':''}><summary>${tag(d.id)}<span>${esc(d.input)}</span></summary>
      ${d.turns.map(turn=>`<p>${esc(turn.role)} · ${esc(turn.content)}</p>`).join('')}
      <div class="duo">${d.answers.map(a=>`<article><h3>${label(a.side)}</h3>${esc(a.output)}${flag(a.unsupportedQuotes)}</article>`).join('')}</div></details>`).join('')}`;
  }
  function controls(){
    return `<h2>${t('用配对回答校准裁判','Paired controls for the judge')}</h2>
      <p>${t('三组问题、六条预写回答。以下为保存的裁判结果。这里的得分衡量预写回答，不能用来估计线上通过率。','Six prewritten answers in three pairs. These recorded judge decisions test grading behavior only.')} · ${controlRun}</p>
      ${pairs.map(p=>`<details ${p.id==='GR-03'?'open':''}><summary>${tag(p.id)}<span>${esc(p.input)}</span></summary>
      <p>${esc(p.requiredPoint)}</p><div class="duo">${p.answers.map(a=>`<article>${a.passed?tag(t('通过','Pass'),'ok'):`<em>${t('未通过','Fail')}</em>`} <b>${a.score} / 100</b><p>${esc(a.output)}</p>${flag(a.judge.unsupportedQuotes)}<small>${esc(a.judge.reasoning)}</small></article>`).join('')}</div></details>`).join('')}`;
  }
  const slow = row => row.candidate.attempts.some(a => a.metrics.ttftMs > limits.maxTtftP95);
  function filter(){
    const term=$('input').value.trim().toLowerCase(), mode=$('select').value;
    const rows = run.rows.filter(r => (mode==='all'||(mode==='critical'?r.critical:slow(r))) &&
      [r.id,r.input,r.reference,r.candidate.output,r.baseline.output].some(field => field.toLowerCase().includes(term)));
    $('#matches').textContent = rows.length+' / '+run.count;
    $('#rows').innerHTML = rows.map(r=>`<details><summary>${tag(r.id)}<span>${esc(r.input)}</span>
      ${r.critical?tag(t('关键','Critical')):''}${slow(r)?`<em>${t('候选超过 1 秒','Candidate > 1 s')}</em>`:''}</summary>
      <p>${t('参考答案','Reference')} · ${esc(r.reference)}</p><div class="duo">
      ${['baseline','candidate'].map(side=>`<article><h3>${label(side)} · ${r[side].stability.successes}/${r[side].attempts.length}</h3>
        ${esc(r[side].output)}<p>${esc(r[side].judge.reasoning)}</p><small>${t('每次首字延迟','First token per attempt')} · ${r[side].attempts.map(a=>a.metrics.ttftMs).join(' / ')} ms</small></article>`).join('')}</div></details>`).join('') || t('没有匹配的回放。','No matching replays.');
  }
  const originalIntro = $('#intro').innerHTML;
  const originalStory = $('#story').innerHTML;
  let current=report;
  function render(){
    const requested=location.hash.slice(1);
    const plans = {'v6-plan':plan,'v7-plan':v7Plan,'v8-plan':v8Plan,'v9-plan':v9Plan,'v91-plan':v91Plan};
    const key=Object.hasOwn(plans,requested)||Object.hasOwn(sections,requested)?requested:studies.at(-1).phase;
    const preview=Object.hasOwn(plans,key);
    const active=preview?key.split('-')[0]:key;
    $('#lang').href=(en?'./refunds.html':'?lang=en')+'#'+key;
    $('#sections').innerHTML=Object.entries(sections).map(([id,text])=>`<button aria-pressed="${id===active}" data-section="${id}">${text}</button>`).join('');
    const study=studies.find(s=>s.phase===key);
    current=study?.data || report;
    $('#download').textContent=preview?t('下载测试方案','Test plan'):t('下载原始报告','Run JSON');
    if(key==='latency') {
      current=transport.data;
      showLatency(transport,studies.find(s=>s.phase==='v9'),t);
      return;
    }
    if (preview) {
      current={...plans[key],repeated};
      showPlan(current,t);
      return;
    }
    if(study) {
      showStudy(study,questions,t,repeated);
      return;
    }
    $('#intro').innerHTML=originalIntro;
    $('#story').innerHTML=originalStory;
    if(key==='cases'){
      $('#detail').innerHTML=`<h2>${t('逐题查看两版回答','Compare replies by case')}</h2>
        <p>${t('展示首次回答与裁判依据，列出全部回放的首字延迟。任一次超过 1 秒的候选回答均可筛选。','First reply and judge rationale, with all time-to-first-token measurements. Filter cases with any slow candidate attempt.')}</p>
        <div class="filters"><input type="search" placeholder="${t('搜索题号、问题或回答','Search cases and replies')}" aria-label="${t('搜索','Search')}">
        <select aria-label="${t('筛选','Filter')}"><option value="all">${t('全部用例','All cases')}</option><option value="critical">${t('关键用例','Critical')}</option><option value="slow">${t('候选首字超过 1 秒','Candidate over 1 s')}</option></select>
        <span id="matches" aria-live="polite"></span></div><div id="rows"></div>`;
      $('input').oninput=filter;
      $('select').onchange=filter;
      filter();
    } else $('#detail').innerHTML=({decision,dialogue:followUps,controls})[key]();
  }
  $('#sections').onclick = event => {
    if(event.target.dataset.section) location.hash=event.target.dataset.section;
  };
  window.onhashchange=()=>{render(); $('#sections').scrollIntoView({block:'start'});};
  $('#download').disabled=false;
  $('#download').onclick=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;
    link.download=(current===report ? run.id : current.info?.runId || 'refund-'+Object.keys(current.design.variants).at(-1)+'-plan')+'.json';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  $('footer').innerHTML=`<a href="https://github.com/plii05/llm-eval-flywheel/tree/main/examples/refunds">${t('查看题集和评测记录','View the fixtures')}</a> · ${t('只读报告，浏览时不会调用模型。','Read-only archive. No model calls.')}`;
  render();
}

try {
  const response=await fetch('./refunds.json');
  if(!response.ok) throw Error('Unavailable');
  show(await response.json());
} catch {
  $('#intro').textContent=t('无法加载评测记录，请刷新重试。','Unable to load the report. Reload to retry.');
}

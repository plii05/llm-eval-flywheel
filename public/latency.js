import { esc } from './ui.js';

// Transport evidence has no judge scores or release decision of its own.
export function showLatency({data,summary},study,t) {
  const $=selector=>document.querySelector(selector);
  const {arms,limitMs}=data.plan;
  const {windows,pooled,contrasts}=summary;
  const keys=Object.keys(arms);
  const labels={
    new1:t('串行 · 新连接','Serial · new'),pool1:t('串行 · 连接池','Serial · pool'),
    new4:t('4 并发 · 新连接','4 at once · new'),pool4:t('4 并发 · 连接池','4 at once · pool')
  };
  const clock=ms=>new Date(ms+8*3600000).toISOString().slice(11,19);
  const official=study.summary.comparisons[1];
  const passed=official.gates.filter(g=>g.passed).length;
  const stable=keys.filter(k=>pooled[k].windowsWithinLimit===windows.length);
  const best=keys.reduce((a,b)=>pooled[a].ttftP95<=pooled[b].ttftP95?a:b);
  const total=metric=>keys.reduce((n,k)=>n+pooled[k][metric],0);
  const max=Math.max(limitMs,...keys.map(k=>pooled[k].ttftP95))*1.08;
  const bar=k=>{
    const value=pooled[k].ttftP95;
    return `<div class="bar-label"><span>${labels[k]}</span><strong>${value} ms</strong></div>
      <div class="track ${value<=limitMs?'within':'candidate'}"><b style="width:${100*value/max}%"></b><i style="left:${100*limitMs/max}%"></i></div>`;
  };
  const heading=stable.length
    ?t(`${stable.length} 种配置在四轮中均满足 1 秒目标`,`${stable.length} of 4 setups met the one-second target in every window`)
    :t('四轮测速中，没有一种配置始终达到 1 秒目标','No setup met the one-second target in every window');
  $('#intro').innerHTML=`<div class="eyebrow"><span class="tag">${t('V9 · 首字延迟专项','V9 · First-token latency')}</span>
    <span>${esc(data.info.started.slice(0,10))}</span>
    <a href="https://github.com/plii05/llm-eval-flywheel/actions/runs/${esc(data.info.runId)}">GitHub Actions ↗</a>
    <a href="https://github.com/plii05/llm-eval-flywheel/blob/main/docs/refund-v9-latency.md">${t('详细分析','Analysis (中文)')} ↗</a>
    <a href="#v91">${t('查看 V9.1 正式复测','See the V9.1 retest')} ↗</a>
    <a href="#v9">${t('返回 V9 发布判定','Back to V9 release checks')} ↗</a></div>
    <h1>${heading}</h1>
    <p>${t('固定 V9 模型、提示词和原题配比，轮换测试并发数量与连接复用。每组每轮 32 次，全部计时，包含首次建连。','Same V9 model, prompt and case mix. Each setup ran 32 requests per window in rotating order, including initial connections.')}</p>`;
  const reused=total('reused');
  const metric=(k,v)=>`<div><small>${k}</small><strong>${v}</strong></div>`;
  $('#story').innerHTML=`<div class="grid">
    <div class="card" id="transport-chart"><h2>${t('四轮合计 · 首字 P95','Pooled first-token P95')}</h2>
      ${keys.map(bar).join('')}<small class="legend">${t('每组 128 次，按耗时升序取第 122 个值。虚线为 1 秒目标。','Rank 122 of 128 per setup. The dashed line marks one second.')}</small></div>
    <div class="card"><h2>${t('哪种配置进入正式复测？','Which setup advanced to the retest?')}</h2>
      <p id="transport-finding">${t(`「${labels[best]}」首字 P95 最低，为 ${pooled[best].ttftP95} ms。全部 ${total('over1s')} 次超标中，${total('afterSetupOver1s')} 次扣除建连时间后仍超过 1 秒。`,`${labels[best]} had the lowest first-token P95 at ${pooled[best].ttftP95} ms. Of ${total('over1s')} slow requests, ${total('afterSetupOver1s')} still exceeded one second after subtracting setup time.`)}</p>
      <div class="stats">${metric(t('V9 正式首字 P95','Official V9 P95'),official.performance.candidate.ttftP95+' ms')}
      ${metric(t('原发布判定','Original checks'),passed+' / '+official.gates.length)}
      ${metric(t('本次真实请求','API requests'),data.rows.length)}
      ${metric(t('估算费用','Estimated spend'),'$'+summary.estimatedUsd.toFixed(4))}</div>
      <p>${t('本次使用独立的 HTTPS 客户端，只测速度。正式发布仍需在实际调用环境下通过全部 12 项检查。','This study measured latency with a dedicated HTTPS client. Release still requires all 12 checks under the target workload.')}</p>
    </div></div>`;
  const header=`<tr><th scope="col">${t('配置','Setup')}</th>${windows.map((_,i)=>`<th scope="col">${t('第'+(i+1)+'轮','W'+(i+1))}</th>`).join('')}</tr>`;
  const diff=n=>n>0?'+'+n:n;
  $('#detail').innerHTML=`<div id="transport">
    <h2>${t('分时段首字 P95（毫秒）','First-token P95 by window (ms)')}</h2>
    <p>${t('每轮取第 31 个值，单元格标红代表超过 1 秒。各轮开始时间至少相隔两分钟。','Each window uses rank 31 of 32. Red values exceed one second. Starts are at least two minutes apart.')}</p>
    <table id="transport-windows"><thead>${header}</thead><tbody>
      ${keys.map(k=>`<tr><th scope="row">${labels[k]}</th>${windows.map(w=>`<td class="${w.stats[k].withinLimit?'met':'missed'}">${w.stats[k].ttftP95}</td>`).join('')}</tr>`).join('')}
    </tbody></table>
    <small>${t('开始时间（北京时间）','Start times (UTC+8)')} · ${windows.map(w=>clock(w.start)).join(' / ')}</small>
    <h2>${t('慢请求发生在哪个阶段？','Where was the delay?')}</h2>
    <p>${t('按实际套接字记录连接复用。最后一列统计扣除建连后仍超过 1 秒的次数，只帮助定位延迟，不改变首字判定。','Reuse is recorded per socket. The last column counts requests still above one second after connection setup. This breakdown has no effect on release checks.')}</p>
    <table id="transport-stage"><thead><tr><th scope="col">${t('配置','Setup')}</th><th scope="col">${t('复用次数','Reused')}</th>
      <th scope="col">${t('首字 > 1 秒','First token > 1s')}</th><th scope="col">${t('响应头 > 1 秒','Headers > 1s')}</th>
      <th scope="col">${t('扣除建连后 > 1 秒','Still > 1s')}</th></tr></thead>
      <tbody>${keys.map(k=>{
        const a=pooled[k];
        return `<tr><th scope="row">${labels[k]}</th><td>${a.reused}</td><td>${a.over1s}</td><td>${a.headersOver1s}</td><td>${a.afterSetupOver1s}</td></tr>`;
      }).join('')}</tbody></table>
    <small>${t(`共复用 ${reused} 次。响应头之前的等待还包括网络、排队和模型处理，客户端计时无法分清各自影响。`,`${reused} socket reuses. Client timings alone cannot separate network, queue and model time before response headers.`)}</small>
    <h2>${t('同题比较，改动一项有多大差别？','What changed on matched cases?')}</h2>
    <p>${t('以同轮、同题、同次回放配对，计算改动后减去改动前的首字耗时。负值表示变快。各组依次执行，短期服务波动也会影响结果。','Pair by window, case and replay. A negative median difference means faster starts. Consecutive blocks can also reflect temporary service fluctuations.')}</p>
    <table><thead><tr><th scope="col">${t('配置变动','Change')}</th><th scope="col">${t('更快次数','Faster')}</th>
      <th scope="col">${t('配对差值中位数','Median difference')}</th></tr></thead>
      <tbody>${contrasts.map(c=>`<tr><th scope="row">${labels[c.base]} → ${labels[c.test]}</th><td>${c.faster}/128</td><td>${diff(c.medianDelta)} ms</td></tr>`).join('')}</tbody></table>
    <h2>${t('逐次核对原始计时','Inspect individual timings')}</h2>
    <div class="filters"><select id="transport-arm" aria-label="${t('选择配置','Select setup')}">${keys.map(k=>`<option value="${k}">${labels[k]}</option>`).join('')}</select>
      <label><input id="transport-slow" type="checkbox" checked> ${t('只看首字超过 1 秒','First token above one second')}</label>
      <span id="transport-count" aria-live="polite"></span></div>
    <small>${t('按首字耗时从慢到快排列。每项耗时均从请求发起时算起，单位为毫秒。','Sorted by first-token time, slowest first. All times in ms from dispatch.')}</small>
    <table id="transport-rows"><thead><tr><th scope="col">${t('题号 · 时间','Case · Time')}</th><th scope="col">${t('建连','Setup')}</th>
      <th scope="col">${t('响应头','Headers')}</th><th scope="col">${t('首字','First token')}</th><th scope="col">${t('完整','Full')}</th></tr></thead><tbody></tbody></table>
    </div>`;
  function filter() {
    const arm=$('#transport-arm').value;
    const all=data.rows.filter(r=>r.arm===arm);
    const rows=all.filter(r=>!$('#transport-slow').checked||r.metrics.ttftMs>limitMs)
      .sort((a,b)=>b.metrics.ttftMs-a.metrics.ttftMs);
    $('#transport-count').textContent=rows.length+' / '+all.length;
    $('#transport-rows tbody').innerHTML=rows.map(({id,repeat,metrics:m})=>`<tr><th scope="row">${esc(id)} #${repeat}<small>${clock(m.startedAt)}</small></th>
      <td>${m.reused?t('复用','Reused'):m.setupMs}</td><td>${m.headersMs}</td><td><b>${m.ttftMs}</b></td><td>${m.latencyMs}</td></tr>`).join('');
  }
  $('#transport-arm').onchange=filter;
  $('#transport-slow').onchange=filter;
  filter();
}

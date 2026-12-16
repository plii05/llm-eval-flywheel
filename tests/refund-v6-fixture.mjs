// In-memory test double. No credentials, network, published output or cached results.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { runStudy, verifyStudy, v6Fixtures, v7Fixtures, v8Fixtures, v9Fixtures } from '../scripts/refund-retest.mjs';

export async function offlineRecord(phase='v6') {
  const windowed=['v8','v9'].includes(phase),expanded=windowed||phase==='v7';
  let replays=0,judges=0;
  const answers={v6:v6Fixtures,v7:v7Fixtures,v8:v8Fixtures,v9:v9Fixtures}[phase].unseen.cases;
  assert.equal(answers.length,expanded?30:20);
  assert.equal(answers.filter(s=>s.turns).length,expanded?10:5);
  globalThis.fetch=async (url,init)=>{
    const body=JSON.parse(init.body);
    assert.equal(url,'https://api.openai.com/v1/chat/completions');
    assert.equal(body.max_completion_tokens,640);
    const usage={prompt_tokens:200,completion_tokens:30};
    const input=JSON.parse(body.messages.at(-1).content);
    if(body.stream){
      replays++;
      assert.deepEqual(Object.keys(input).sort(),['context','input']);
      const part=JSON.stringify({usage,choices:[{delta:{content:'订单详情，7 天。'}}]});
      return new Response('data: '+part+'\n\ndata: [DONE]\n',{headers:{'Content-Type':'text/event-stream'}});
    }
    judges++;
    assert.equal(body.model,'gpt-6.1-terra');
    for(const key of ['variant','score','passed','expected']) assert.ok(!(key in input));
    const content=JSON.stringify({faithfulness:100,relevance:100,instruction:100,reasoning:'offline',
      mustMet:!answers.some(s=>s.input===input.input),violationQuote:'',unsupportedQuotes:[]});
    return Response.json({usage,choices:[{message:{content}}]});
  };
  process.env.REFUND_EVAL_MODE=phase;
  await import('../scripts/refund-budget.mjs?test='+phase);
  const now=Date.now;
  let result,offset=0;
  try {
    Date.now=()=>now()+offset;
    result=await runStudy({LLM_BASE_URL:'https://api.openai.com/v1',LLM_API_KEY:'stub'},phase,async ms=>{offset+=ms;});
  } finally { Date.now=now; }
  assert.ok(result.complete);
  assert.deepEqual([replays,judges],windowed?[372,378]:expanded?[279,369]:[189,279]);
  const record={...result,info:{runId:'123',commit:'0'.repeat(40),started:'2026-12-16T00:00:00Z'}};
  return record;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const phase=process.argv[2]||'v6';
  const study=verifyStudy(await offlineRecord(phase),phase);
  process.stdout.write(JSON.stringify(study));
}

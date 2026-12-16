// Preload only for the bounded refunds-2 live experiment.
const send = globalThis.fetch;
const limits = { live: 128, 'multi-turn': 20, 'grounding-blind': 10, 'policy-controls': 6, 'judge-controls': 20, 'latency-block': 4, retest: 222, confirm: 258, context: 258, v6: 468 };
const mode = process.env.REFUND_EVAL_MODE ?? 'live';
if (!Object.hasOwn(limits, mode)) throw Error('Unknown refund evaluation mode');
const maxRequests = limits[mode];
let requests = 0;
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body);
  const lunaReplay = ['retest','confirm','context','v6'].includes(mode) && body.model === 'gpt-6-luna' &&
    body.stream === true && !body.response_format;
  if (url !== 'https://api.openai.com/v1/chat/completions' ||
      (body.model !== 'gpt-6.1-terra' && !lunaReplay) || ++requests > maxRequests ||
      Buffer.byteLength(JSON.stringify(body.messages)) > 4800) {
    throw Error('Refund evaluation request exceeds the approved limits.');
  }
  if (body.response_format?.type === 'json_object') {
    const score = { type: 'integer', minimum: 0, maximum: 100 };
    body.response_format = { type: 'json_schema', json_schema: {
      name: 'refund_grade', strict: true, schema: {
        type: 'object', additionalProperties: false,
        properties: { faithfulness: score, relevance: score, instruction: score, reasoning: { type: 'string' }, mustMet: { type: 'boolean' }, violationQuote: { type: 'string' }, unsupportedQuotes: { type: 'array', items: { type: 'string' } } },
        required: ['faithfulness', 'relevance', 'instruction', 'reasoning', 'mustMet', 'violationQuote', 'unsupportedQuotes']
      }
    } };
  }
  body.max_completion_tokens = 640;
  body.reasoning_effort = 'none';
  return send(url, { ...options, redirect: 'error', body: JSON.stringify(body) });
};

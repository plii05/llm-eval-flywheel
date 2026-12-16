// Preload only for the bounded refunds-2 live experiment.
const send = globalThis.fetch;
const limits = { live: 128, 'multi-turn': 20, 'grounding-blind': 10, 'policy-controls': 6, 'judge-controls': 20, 'latency-block': 4, retest: 222, confirm: 258, context: 258, v6: 468, v7: 648, v8: 750, v9: 750, v91: 698 };
const mode = process.env.REFUND_EVAL_MODE ?? 'live';
if (!Object.hasOwn(limits, mode)) throw Error('Unknown refund evaluation mode');
const maxRequests = limits[mode];
let requests = 0;
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body);
  const lunaReplay = ['retest','confirm','context','v6','v7','v8','v9','v91'].includes(mode) && body.model === 'gpt-6-luna' &&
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
  const response = await send(url, { ...options, redirect: 'error', body: JSON.stringify(body) });
  if (response.status === 401) {
    // API messages may contain parts of the key. Only report a fixed category.
    const code = (await response.json().catch(()=>null))?.error?.code;
    const allowed = ['invalid_api_key', 'invalid_organization', 'organization_deactivated',
      'account_deactivated', 'ip_not_authorized', 'project_archived', 'insufficient_permissions'];
    const category = allowed.includes(code) ? code : 'authentication_failed';
    throw Object.assign(Error('HTTP 401'), {category});
  }
  return response;
};

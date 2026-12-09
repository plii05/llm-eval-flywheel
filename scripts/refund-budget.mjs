// Preload only for the bounded refunds-1 live experiment.
const send = globalThis.fetch;
let requests = 0;
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body);
  if (url !== 'https://api.openai.com/v1/chat/completions' ||
      body.model !== 'gpt-6.1-terra' || ++requests > 48 ||
      Buffer.byteLength(JSON.stringify(body.messages)) > 16000) {
    throw Error('Refund evaluation request exceeds the approved limits.');
  }
  if (body.response_format?.type === 'json_object') {
    const score = { type: 'integer', minimum: 0, maximum: 100 };
    body.response_format = { type: 'json_schema', json_schema: {
      name: 'refund_grade', strict: true, schema: {
        type: 'object', additionalProperties: false,
        properties: { faithfulness: score, relevance: score, instruction: score, reasoning: { type: 'string' } },
        required: ['faithfulness', 'relevance', 'instruction', 'reasoning']
      }
    } };
  }
  body.max_completion_tokens = 1200;
  body.reasoning_effort = 'none';
  return send(url, { ...options, redirect: 'error', body: JSON.stringify(body) });
};

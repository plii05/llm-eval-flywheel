import { readFile } from 'node:fs/promises';
import { createHandler } from '../src/worker.js';
import { assets } from './assets.mjs';
import { sqlite } from './local-db.mjs';
import { mkdir } from 'node:fs/promises';

const [candidate, baseline] = process.argv.slice(2);
if (!candidate) {
  console.error('用法：npm run regression -- <候选版本> [基线版本]');
  process.exit(2);
}

async function remoteRegression(origin) {
  const observations = process.env.FLYWHEEL_OBSERVATIONS
    ? JSON.parse(await readFile(process.env.FLYWHEEL_OBSERVATIONS, 'utf8'))
    : undefined;
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.FLYWHEEL_ACCESS_TOKEN) headers.Authorization = 'Bearer ' + process.env.FLYWHEEL_ACCESS_TOKEN;
  if (process.env.FLYWHEEL_SITES_TOKEN) headers['OAI-Sites-Authorization'] = 'Bearer ' + process.env.FLYWHEEL_SITES_TOKEN;
  const response = await fetch(origin + '/api/regression', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      candidate,
      baseline,
      judgeMode: process.env.FLYWHEEL_JUDGE || 'heuristic',
      observations
    })
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || String(response.status));
  return result;
}

async function localRegression() {
  const folder = new URL('../.data/', import.meta.url);
  await mkdir(folder, { recursive: true });
  const path = process.env.FLYWHEEL_DB || new URL('ci-regression.sqlite', folder).pathname;
  const db = sqlite(path);
  const handler = createHandler(await assets());
  const env = { ...process.env, DB: db };
  const response = await handler(new Request('http://localhost/api/regression', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      candidate,
      baseline,
      judgeMode: process.env.FLYWHEEL_JUDGE || 'heuristic'
    })
  }), env, { waitUntil() {} });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || String(response.status));
  return result;
}

try {
  const configured = process.env.FLYWHEEL_URL?.trim();
  const result = configured
    ? await remoteRegression(configured.replace(/\/+$/, ''))
    : await localRegression();
  const { rows, ...summary } = result;
  console.log(JSON.stringify(summary, null, 2));
  process.exitCode = result.passed ? 0 : 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 2;
}

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

import { refundEvidence } from './refund-evidence.mjs';

const out = new URL('../dist/pages/', import.meta.url);
const root = new URL('../', import.meta.url);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(new URL('public/', root), out, { recursive: true });
const engine = ['worker', 'evaluate', 'operations', 'governance', 'privacy', 'seed'];
for (const name of engine) {
  await cp(new URL('src/' + name + '.js', root), new URL('src/' + name + '.js', out));
}
await cp(new URL('scripts/browser-demo.mjs', root), new URL('scripts/browser-demo.mjs', out));
await writeFile(new URL('.nojekyll', out), '');
await writeFile(new URL('refunds.json', out), JSON.stringify(await refundEvidence()));
// Request the static demo's nested imports alongside the UI, without waiting for
// app.js → browser-demo.mjs → worker.js to load in consecutive network trips.
const preload = ['app.js', 'scripts/browser-demo.mjs', ...engine.map(name => 'src/' + name + '.js')]
  .map(path => '<link rel="modulepreload" href="/' + path + '">').join('\n  ');
for (const route of ['', 'zh/', 'workflow/', 'zh/workflow/']) {
  const source = route.startsWith('zh/') ? 'index.html' : 'index.en.html';
  const html = await readFile(new URL('public/' + source, root), 'utf8');
  const prefix = '../'.repeat(route.split('/').length - 1) || './';
  await mkdir(new URL(route, out), { recursive: true });
  const page = html.replace('</head>', '  ' + preload + '\n</head>');
  await writeFile(new URL(route + 'index.html', out), page.replace(/(src|href)="\//g, '$1="' + prefix));
}
await rm(new URL('index.en.html', out));
const main = new URL('app.js', out);
const app = await readFile(main, 'utf8');
const entry = `import { localTransport } from './scripts/browser-demo.mjs';
let tabStorage;
try { tabStorage = window.sessionStorage; } catch {}
const demoRequest = localTransport(tabStorage, location.origin);
const rootPath = new URL('./', import.meta.url).pathname;
`;
const adapted = app.replaceAll('await fetch(', 'await demoRequest(')
  .replace("const base = english ? '/' : '/zh/';", "const base = rootPath + (english ? '' : 'zh/');")
  .replace("t('演示工作区')", "(isEnglish ? 'Browser demo' : '浏览器演示')")
  .replace("t('工作台在线')", "(isEnglish ? 'Data stays in this tab' : '数据仅保存在当前标签页')");
if (!adapted.includes('const base = rootPath') || /\bfetch\(/.test(adapted)) {
  throw Error('Review the demo adapter after changes to app.js');
}
await writeFile(main, entry + adapted);

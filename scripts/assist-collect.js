// @ts-check
/**
 * 自動收看畫面打牌的樣本：自己開伺服器（--collect）與瀏覽器，注入 scripts/assist-collect.browser.js。
 *
 *   node scripts/assist-collect.js --prefix c4 --limit 3000 [--port 8792] [--cdp 9334] [--out output/assist/samples]
 *
 * 收完（或 Ctrl+C）會關掉自己開的伺服器與瀏覽器。瀏覽器視窗要保持顯示（分頁被藏起來時計時器會變慢）。
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser } from './assist/cdp.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (/** @type {string} */ k, /** @type {string} */ d) => {
  const i = argv.indexOf(k);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d;
};
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

const prefix = opt('--prefix', 'c4');
const limit = Number(opt('--limit', '3000'));
const port = Number(opt('--port', '8792'));
const out = opt('--out', 'output/assist/samples');

const server = spawn(process.execPath, [path.join(ROOT, 'scripts/serve.js'), '--port', String(port), '--collect', out], { stdio: 'ignore', cwd: ROOT });
/** @type {Browser|null} */
let browser = null;
const cleanup = () => {
  browser?.close();
  server.kill();
};
process.on('SIGINT', () => { cleanup(); process.exit(0); });
try {
  await sleep(800);
  browser = await Browser.launch({ url: `http://127.0.0.1:${port}/dev.html`, port: Number(opt('--cdp', '9334')), profile: path.join(ROOT, 'output/assist/collect-profile'), x: 80, y: 80 });
  await browser.waitSandbox();
  let script = readFileSync(path.join(ROOT, 'scripts/assist-collect.browser.js'), 'utf8');
  script = script.replace(/const PREFIX = '[^']*'/, `const PREFIX = ${JSON.stringify(prefix)}`).replace(/const LIMIT = \d+/, `const LIMIT = ${limit}`);
  await browser.eval(`${script}\n;true`); // 腳本是 async IIFE：不要等它跑完
  let last = -1;
  for (;;) {
    await sleep(10000);
    /** @type {any} */
    const st = await browser.eval('window.__collect && {n: __collect.n, acts: __collect.acts, err: __collect.err}');
    if (!st) continue;
    if (st.n !== last) console.log(`${prefix}：${st.n} 張，替你決定 ${st.acts} 次${st.err ? `，錯誤 ${st.err}` : ''}`);
    if (st.n >= limit || st.n === last) break;
    last = st.n;
  }
} finally {
  cleanup();
}

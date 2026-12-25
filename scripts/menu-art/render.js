// @ts-check
/**
 * 選單的主視覺：牌、金幣、漆面桌用光線追蹤算出來，存成 scripts/menu-art/*.webp（都是自己畫的，不用別人的圖）。改場景才需要重跑。
 *
 *   node scripts/menu-art/render.js [名稱,名稱] [--spp 144] [--scale 0.8] [--jobs 3] [--out 資料夾] [--png]
 *
 * 用無畫面 Chrome 的 WebGL2，處理器算、優先權最低：用顯示卡算會讓同時在打的遊戲點不動（實測一張牌要按好幾次）。
 * 牌面用系統的標楷體，沒有那個字型會換成別的字。
 */
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Browser } from '../assist/cdp.js';

const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { spp: { type: 'string', default: '144' }, scale: { type: 'string', default: '0.8' }, jobs: { type: 'string', default: '3' }, out: { type: 'string', default: fileURLToPath(new URL('.', import.meta.url)) }, png: { type: 'boolean', default: false } } });
const jobs = Number(o.jobs), spp = Number(o.spp), scale = Number(o.scale);
os.setPriority(os.constants.priority.PRIORITY_LOW);
const pages = await Promise.all(Array.from({ length: jobs }, (_, i) => Browser.launch({ url: new URL('./render.html', import.meta.url).href, port: 9480 + i, profile: mkdtempSync(path.join(os.tmpdir(), 'menu-art-')), headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-watchdog'] })));
await Promise.all(pages.map((b) => b.eval("new Promise((r) => { const t = setInterval(() => { if (document.readyState === 'complete') { clearInterval(t); r(true); } }, 50); })")));
const run = (/** @type {Browser} */ b, /** @type {string} */ name, /** @type {object} */ how) => b.eval(`render(${JSON.stringify(name)}, ${JSON.stringify({ scale, png: o.png, ...how })})`);
try {
  mkdirSync(o.out, { recursive: true });
  for (const name of positionals[0]?.split(',') ?? await pages[0].eval('Object.keys(SCENES)')) {
    const t0 = Date.now(), at = (/** @type {number} */ i) => Math.round(spp * i / jobs);
    // 每個瀏覽器算不同的幾輪，加起來
    const parts = (await Promise.all(pages.map((b, i) => run(b, name, { from: at(i), to: at(i + 1) })))).map((s) => { const u = Uint8Array.from(Buffer.from(s, 'base64')); return new Float32Array(u.buffer); });
    const sum = parts.reduce((a, b) => a.map((v, i) => v + b[i])), data = Buffer.from((await run(pages[0], name, { sum: Buffer.from(sum.buffer).toString('base64') })).split(',')[1], 'base64');
    writeFileSync(path.join(o.out, `${name}.${o.png ? 'png' : 'webp'}`), data);
    console.log(`${name}　${Math.round((Date.now() - t0) / 1000)} 秒　${Math.round(data.length / 1024)} KB`);
  }
} finally { for (const b of pages) b.close(); }
process.exitCode = 0;

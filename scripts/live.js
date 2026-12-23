#!/usr/bin/env node
// @ts-check
/**
 * 看畫面打牌：唯一的執行入口，把網站轉接層、主控、截圖與點擊組起來。只在 Windows 上能用。
 *
 *   node scripts/live.js --site godcome            資料夾裡有 GO 這個檔才真的點，沒有就只顯示建議（隨時可切換）
 *   node scripts/live.js --site godcome --watch    只顯示建議，不點
 *   node scripts/live.js --site godcome --click    直接點
 *   node scripts/live.js --site godcome --stop     叫正在跑的那支停下來：等不是輪到自己、沒有動作在等結果才結束
 *
 * 選項：--min-coins N 寄幣低於 N 就停在大廳；--no-overlay 不顯示提示框
 * 紀錄、截圖、樣板快取放在 output/live/<網站>/（環境變數 MAJ_DATA 可以換地方）：
 *   <日期>.ndjson 一行一筆，給分析工具讀；live.log 同樣內容的中文版；shots/ 截圖（只留最新的）
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { encodePng } from '../platform/png.js';
import { Overlay } from '../platform/windows/overlay.js';
import { fitWindow } from '../platform/windows/resize.js';
import { Screen } from '../platform/windows/screen.js';
import { createController } from '../src/live/controller.js';
import { lineOf } from '../src/live/describe.js';

const argv = process.argv.slice(2), has = (/** @type {string} */ k) => argv.includes(k), opt = (/** @type {string} */ k) => (has(k) ? argv[argv.indexOf(k) + 1] : undefined);
const site = opt('--site');
if (!site || !/^[a-z]+$/.test(site) || !existsSync(new URL(`../sites/${site}/index.js`, import.meta.url))) { console.error('用法：node scripts/live.js --site godcome [--watch|--click|--stop]'); process.exit(1); }

const DATA = path.resolve(process.env.MAJ_DATA ?? `output/live/${site}`), SHOTS = path.join(DATA, 'shots'), STOP = path.join(DATA, 'STOP'), GO = path.join(DATA, 'GO');
mkdirSync(SHOTS, { recursive: true });
if (has('--stop')) { writeFileSync(STOP, ''); console.log('已通知停止：等不是輪到自己時會結束'); process.exit(0); }
rmSync(STOP, { force: true });

/** 截圖最多留幾張、同一種最快多久存一次、蓋住多久才提醒 */
const KEEP = 1500, SHOT_EVERY = 2000, LOOK_EVERY = 4000;
const sleep = (/** @type {number} */ ms) => /** @type {Promise<void>} */ (new Promise((r) => { setTimeout(r, ms); }));

/** @param {import('../src/live/controller.js').Entry} e */
function record(e) {
  const when = new Date(e.at);
  appendFileSync(path.join(DATA, `${when.toISOString().slice(0, 10)}.ndjson`), `${JSON.stringify(e)}\n`);
  const text = lineOf(e);
  if (!text) return;
  const line = `${when.toISOString().slice(11, 23)} ${text}`;
  console.log(line);
  appendFileSync(path.join(DATA, 'live.log'), `${line}\n`);
}
const note = (/** @type {string} */ text) => record({ t: 'note', at: Date.now(), hand: 0, text });

const { createAdapter } = await import(`../sites/${site}/index.js`);
/** @type {import('../src/live/table-state.js').SiteAdapter} */
const adapter = await createAdapter({ cacheDir: path.join(DATA, 'cache') });
const screen = new Screen(), overlay = has('--no-overlay') ? null : new Overlay();
const { title, ...frame } = adapter.window, area = adapter.overlay ?? { x: 0, y: 0, w: frame.width, h: frame.height };

let client = { x: 0, y: 0, w: 0, h: 0 }, hwnd = 0, placed = '', looked = 0, covered = 0;
/** 同一種截圖上次存的時間 @type {Map<string, number>} */
const shotAt = new Map();
let shots = 0;
function prune() { for (const f of readdirSync(SHOTS).sort().slice(0, -KEEP)) rmSync(path.join(SHOTS, f), { force: true }); }
prune();

/** 視窗被整個蓋住時瀏覽器會停止更新，截到的一直是同一張舊畫面：提醒使用者 */
async function lookAround() {
  if (Date.now() - looked < LOOK_EVERY) return;
  looked = Date.now();
  const seen = await screen.visible(hwnd, { x: client.x + area.x, y: client.y + area.y, w: area.w, h: area.h });
  covered = seen ? 0 : covered + 1;
  if (covered === 2) { note('遊戲視窗被整個蓋住，瀏覽器會停止更新畫面：請把視窗露出一部分'); await overlay?.show(null, '遊戲視窗被蓋住了，請露出一部分'); }
}

/** @type {import('../src/live/controller.js').Io} */
const io = {
  async capture() {
    // 每次都重新找：分頁切走、網頁跳回首頁時不能拿別的畫面來判斷
    hwnd = await screen.findWindow(title);
    if (!hwnd) throw new Error(`找不到標題含「${title}」的視窗，請把遊戲分頁切到最前面`);
    let shot = await screen.captureWindow(hwnd);
    if (shot.client.w !== frame.width || shot.client.h !== frame.height) {
      if (!await fitWindow(screen, hwnd, frame, note)) throw new Error('視窗大小不對');
      shot = await screen.captureWindow(hwnd);
    }
    ({ client } = shot);
    const at = `${client.x},${client.y}`;
    if (at !== placed) { placed = at; await overlay?.area({ x: client.x + area.x, y: client.y + area.y, w: area.w, h: area.h }); if (overlay) overlay.last = ''; }
    await lookAround();
    return shot.img;
  },
  click: (x, y) => screen.click(hwnd, x, y),
  now: Date.now,
  sleep,
  enabled: () => has('--click') || (!has('--watch') && existsSync(GO)),
  record,
  show(text, box) { void overlay?.show(box && { x: client.x + box.x, y: client.y + box.y, w: box.w, h: box.h }, text); },
  hide() { if (covered < 2) void overlay?.clear(); },
  snapshot(name, im) {
    const now = Date.now(), kind = name.split('-')[0];
    if (now - (shotAt.get(kind) ?? 0) < SHOT_EVERY) return;
    shotAt.set(kind, now);
    // 壓縮要一點時間：排到後面做，不耽誤點擊
    setTimeout(() => { writeFileSync(path.join(SHOTS, `${now}-${name}.png`), encodePng(im)); if (++shots % 200 === 0) prune(); }, 0);
  },
};

const minCoins = opt('--min-coins');
const controller = createController({ adapter, io, options: minCoins ? { minCoins: Number(minCoins) } : {} });
note(`開始：${title}（${has('--click') ? '自動點擊' : has('--watch') ? '只顯示建議' : `有 ${path.relative('.', GO)} 才點，現在${existsSync(GO) ? '會點' : '不點'}`}）`);
let ending = false;
process.on('SIGINT', () => { if (ending) process.exit(1); ending = true; note('收到中斷：等不是輪到自己時結束（再按一次馬上結束）'); });
await controller.run(() => ending || existsSync(STOP));
rmSync(STOP, { force: true });
note('結束');
overlay?.close();
screen.close();
await adapter.close();
process.exit(0);

#!/usr/bin/env node
// @ts-check
/**
 * 看畫面打牌：唯一的執行入口，把網站轉接層、主控、截圖與點擊組起來。只在 Windows 上能用。
 *
 *   node scripts/live.js --site godcome            資料夾裡有 GO 這個檔才真的點，沒有就只顯示建議（隨時可切換）
 *   node scripts/live.js --site godcome --watch    只顯示建議，不點
 *   node scripts/live.js --site godcome --click    直接點
 *   node scripts/live.js --site godcome --stop     叫正在跑的那支停下來：等不是輪到自己、沒有動作在等結果才結束
 *   node scripts/open.js 神來也                    開瀏覽器讓你登入，進到遊戲就自動接手（下面的選項也能接在後面）
 *   node scripts/live.js --site sandbox …          同一套主控，看本機沙盒的視窗（npm start 打開的那頁）
 *
 * 選項：--min-coins N 寄幣低於 N 就不再進下一桌；--no-overlay 不顯示提示框。同時只能跑一支（會點的，整台電腦只能有一支）。
 * 用 scripts/open.js 開的視窗，整個蓋住也照常打。平常的瀏覽器視窗被整個蓋住時會停止更新，看到的是舊畫面，所以先不點。
 * 紀錄、截圖、樣板快取放在 repo 的 output/live/<網站>/（環境變數 MAJ_DATA 可以換地方）：
 *   <日期>.ndjson 一行一筆，給分析工具讀；live.log 同樣內容的中文版；shots/ 截圖（只留最新的）
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../platform/png.js';
import { Overlay } from '../platform/windows/overlay.js';
import { fitWindow } from '../platform/windows/resize.js';
import { canvasShift, shiftDown } from '../platform/align.js';
import { staysAwake } from '../platform/windows/browser.js';
import { Screen } from '../platform/windows/screen.js';
import { createController } from '../src/live/controller.js';
import { lineOf } from '../src/live/describe.js';
import { liveGame } from '../src/live/games.js';
import { stakesText } from '../src/live/policies/g11-stakes.js';
import { clickBan, rulesOf } from '../src/live/site-rules.js';
import { BROKE, USAGE, dataDir, lastStakes, lock, mayClick, parseArgs, pointer, reloader, running, saveStakes, sharedDir, startEntry, unlock } from './live-options.js';

const quit = (/** @type {string} */ text) => { console.error(text); process.exit(1); };
const parsed = parseArgs(process.argv.slice(2)), opt = 'error' in parsed ? quit(`${parsed.error}\n${USAGE}`) : parsed, { site, mode } = opt;
if (!existsSync(new URL(`../sites/${site}/index.js`, import.meta.url))) quit(`沒有這個網站：${site}\n${USAGE}`);

// 固定用 repo 的位置算，不看在哪個資料夾執行：不然 --stop 會寫到別的地方，正在跑的那支看不到
const ROOT = fileURLToPath(new URL('..', import.meta.url)), at = dataDir(ROOT, site, process.env.MAJ_DATA), DATA = 'error' in at ? quit(at.error) : at.dir;
const SHOTS = path.join(DATA, 'shots'), STOP = path.join(DATA, 'STOP'), GO = path.join(DATA, 'GO');
const sleep = (/** @type {number} */ ms) => /** @type {Promise<void>} */ (new Promise((r) => { setTimeout(r, ms); }));
mkdirSync(SHOTS, { recursive: true });
if (mode === 'stop') {
  const pid = running(DATA);
  if (pid == null) { console.log(`沒有在跑（${DATA}）`); process.exit(0); }
  writeFileSync(STOP, '');
  console.log(`已通知停止（程序 ${pid}）：等不是輪到自己時會結束`);
  while (running(DATA) === pid) await sleep(500);
  console.log('已經停了');
  process.exit(0);
}
const other = lock(DATA);
if (other != null) quit(`已經有一支在跑（程序 ${other}）。要換掉它，先執行：node scripts/live.js --site ${site} --stop`);
process.on('exit', () => unlock(DATA));
// 同一台電腦可能有好幾份程式（好幾個 worktree）：會點的只能有一支，不然兩支搶著點同一個視窗
if (mode !== 'watch') {
  const shared = sharedDir(site);
  mkdirSync(shared, { recursive: true });
  const elsewhere = lock(shared);
  if (elsewhere != null) quit(`別的資料夾已經有一支在點這個遊戲（程序 ${elsewhere}）：先到那邊執行 --stop，或改用 --watch（紀錄在 ${path.join(shared, 'PID')}）`);
  process.on('exit', () => unlock(shared));
}
rmSync(STOP, { force: true });

/** 截圖最多留幾張、同一種最快多久存一次、蓋住多久才提醒 */
const KEEP = 1500, SHOT_EVERY = 2000, LOOK_EVERY = 1000;
/** 磁碟剩不到這麼多就不存截圖 */
const ROOM = 2e9;
const room = () => { try { const d = statfsSync(DATA); return d.bavail * d.bsize > ROOM; } catch { return true; } };

/** 寫檔失敗（磁碟滿了、檔案被鎖住）不能讓牌打到一半停下來：說一次，繼續打 */
let broken = false;
const safely = (/** @type {() => void} */ write) => { try { write(); broken = false; } catch (e) { if (!broken) console.error(`紀錄寫不進去，先繼續打：${/** @type {Error} */ (e).message}`); broken = true; } };

/** @param {import('../src/live/controller.js').Entry} e */
function record(e) {
  const when = new Date(e.at);
  safely(() => appendFileSync(path.join(DATA, `${when.toISOString().slice(0, 10)}.ndjson`), `${JSON.stringify(e)}\n`));
  // 記下底台：停在結算畫面再重開時，那裡看不到
  const stakes = /** @type {any} */ (e).state?.stakes;
  if (stakes) safely(() => saveStakes(DATA, { base: stakes[0], perTai: stakes[1] }, e.at));
  const text = lineOf(e);
  if (!text) return;
  const line = `${when.toISOString().slice(11, 23)} ${text}`;
  console.log(line);
  safely(() => appendFileSync(path.join(DATA, 'live.log'), `${line}\n`));
}
const note = (/** @type {string} */ text) => record({ t: 'note', at: Date.now(), hand: 0, text });

const { createAdapter } = await import(`../sites/${site}/index.js`);
/** @type {import('../src/live/table-state.js').SiteAdapter} */
const adapter = await createAdapter({ cacheDir: path.join(DATA, 'cache') });
const screen = new Screen(), overlay = opt.overlay ? new Overlay() : null;
/** 沒寫大小的網站（畫面跟著視窗縮放）就不調視窗，提示框蓋整個內容區 */
const { title, width, height } = adapter.window, frame = width && height ? { width, height } : null;

let client = { x: 0, y: 0, w: 0, h: 0 }, area = client, hwnd = 0, placed = '', looked = 0, covered = 0;
/** awake：這個視窗蓋住也照常更新；asked：問過的是哪個視窗；hidden：現在整個被蓋住，提示框先收起來，不要畫在別的視窗上 */
let awake = false, asked = 0, hidden = false;
/** 遊戲畫面比平常高幾像素（沒有書籤列）；看不出來時沿用上次的 */
let lift = 0;
/** 同一種截圖上次存的時間 @type {Map<string, number>} */
const shotAt = new Map();
let shots = 0;
function prune() { for (const f of readdirSync(SHOTS).sort().slice(0, -KEEP)) rmSync(path.join(SHOTS, f), { force: true }); }
prune();
/** 空間不夠：不存截圖，紀錄照寫 */
let full = false;
function checkRoom() { full = !room(); if (full) note(`磁碟剩不到 ${ROOM / 1e9} GB：先不存截圖`); }
checkRoom();
/** 不准自動點的原因：規則還有不確定的（null）就只顯示建議 */
const ban = clickBan(adapter), rules = rulesOf(adapter.rules, adapter.game), flat = liveGame(adapter.game).stakes === false;

/** 視窗被整個蓋住時瀏覽器會停止更新，截到的一直是同一張舊畫面：先不點，並提醒使用者 */
async function lookAround() {
  if (Date.now() - looked < LOOK_EVERY) return;
  looked = Date.now();
  if (asked !== hwnd) { asked = hwnd; awake = staysAwake(await screen.argsOf(hwnd).catch(() => '')); note(awake ? '這個視窗整個蓋住也能打（不要縮到最小）' : '這個視窗整個蓋住會停止更新，請留一部分露在外面；要蓋住也能打，請用 scripts/open.js 開遊戲'); }
  const seen = await screen.visible(hwnd, { x: client.x + area.x, y: client.y + area.y, w: area.w, h: area.h });
  if (!seen && !hidden && awake) void overlay?.clear();
  hidden = !seen;
  if (awake) { covered = 0; return; }
  if (seen && covered >= 2) note('遊戲視窗露出來了，繼續');
  covered = seen ? 0 : covered + 1;
  if (covered === 2) { note('遊戲視窗被整個蓋住，瀏覽器會停止更新畫面：先不點，請把視窗露出一部分'); await overlay?.show(null, '遊戲視窗被蓋住了，請露出一部分'); }
}

/** @type {import('../src/live/controller.js').Io} */
const io = {
  async capture() {
    // 每次都確認標題：分頁切走、網頁跳回首頁時不能拿別的畫面來判斷
    // 找不到時記得原本是哪個視窗：分頁切回來就接著用，不會換到標題差不多的別的視窗
    const found = await screen.pickWindow(title, hwnd);
    if (!found) throw new Error(`找不到標題是「${title}」的視窗，請把遊戲分頁切到最前面`);
    hwnd = found;
    let shot = await screen.captureWindow(hwnd);
    if (frame && (shot.client.w !== frame.width || shot.client.h !== frame.height)) {
      if (!await fitWindow(screen, hwnd, frame, note)) throw new Error('視窗大小不對');
      shot = await screen.captureWindow(hwnd);
    }
    const dy = adapter.window.canvas ? canvasShift(shot.img, adapter.window.canvas) : null;
    if (dy != null && dy !== lift) { lift = dy; note(`遊戲畫面的高低差 ${Math.abs(dy)} 像素，已自動對準`); }
    shiftDown(shot.img, lift);
    client = { ...shot.client, y: shot.client.y - lift };
    area = adapter.overlay ?? { x: 0, y: 0, w: client.w, h: client.h };
    const at = [client.x, client.y, area.w, area.h].join();
    if (at !== placed) { placed = at; await overlay?.area({ x: client.x + area.x, y: client.y + area.y, w: area.w, h: area.h }); if (overlay) overlay.last = ''; }
    await lookAround();
    return shot.img;
  },
  ...pointer(screen, title, () => hwnd, () => lift),
  // 送 F5 遊戲會吃掉，所以按瀏覽器自己的鈕；只有我們開的那種視窗才知道鈕在哪、也才能替使用者按
  reload: reloader(screen, title, () => (awake ? hwnd : 0)),
  now: Date.now,
  sleep,
  enabled: () => mayClick({ ban, covered, mode, go: existsSync(GO) }),
  record,
  show(text, box) { if (!(awake && hidden)) void overlay?.show(box && { x: client.x + box.x, y: client.y + box.y, w: box.w, h: box.h }, text); },
  hide() { if (covered < 2) void overlay?.clear(); },
  snapshot(name, im) {
    const now = Date.now(), kind = name.split('-')[0];
    if (full || now - (shotAt.get(kind) ?? 0) < SHOT_EVERY) return;
    shotAt.set(kind, now);
    // 壓縮要一點時間：排到後面做，不耽誤點擊
    setTimeout(() => safely(() => { writeFileSync(path.join(SHOTS, `${now}-${name}.png`), encodePng(im)); if (++shots % 200 === 0) { prune(); checkRoom(); } }), 0);
  },
};

const controller = createController({ adapter, io, rules, options: { once: opt.once, untilBroke: opt.untilBroke, ...(opt.minCoins == null ? {} : { minCoins: opt.minCoins }), ...(opt.stakes == null ? {} : { stakes: opt.stakes }), ...(opt.readyMin == null ? {} : { readyMin: opt.readyMin }) } });
if (!flat) controller.memory.stakes = lastStakes(DATA, Date.now());
record(startEntry({ site, rules, stakes: flat ? null : opt.stakes }, Date.now()));
if (opt.once) note('只打一桌，整桌結算後停止');
note(`開始：${title}（${ban ? `只顯示建議：${ban}` : mode === 'click' ? '自動點擊' : mode === 'watch' ? '只顯示建議' : `有 ${path.relative('.', GO)} 才點，現在${existsSync(GO) ? '會點' : '不點'}`}；底台：${flat ? '這種麻將不分底台' : opt.stakes === 'max' ? '能打多大就打多大' : opt.stakes === 'min' ? '只打最小的桌' : `固定 ${stakesText(opt.stakes ?? rules)}`}）`);
let ending = false;
process.on('SIGINT', () => { if (ending) process.exit(1); ending = true; note('收到中斷：等不是輪到自己時結束（再按一次馬上結束）'); });
await controller.run(() => ending || existsSync(STOP));
rmSync(STOP, { force: true });
note('結束');
overlay?.close();
screen.close();
await adapter.close();
process.exit(controller.broke ? BROKE : 0);

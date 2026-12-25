#!/usr/bin/env node
// @ts-check
/**
 * 開啟一個網站：開瀏覽器視窗讓使用者自己登入，看到遊戲視窗就交給 scripts/live.js 開始打。
 *
 *   node scripts/open.js                             先開選單，選遊戲和打多大的桌
 *   node scripts/open.js 神來也                      開啟、登入、自動打
 *   node scripts/open.js 神來也 --stakes 100/50      後面可以接 live.js 的選項（--watch 只顯示建議、不點）
 *   node scripts/open.js 明星三缺一                  還沒有轉接層的網站：只開視窗
 *   node scripts/open.js 日麻沙盒                    本機的練習沙盒：自己玩，這支程式開著當伺服器
 *
 * 登入過的帳號會直接進遊戲。存了好幾個帳號時，這個帳號沒有打得起的桌就記下今天沒錢了、關掉視窗，換下一個接著打；當天不會再自動選到它。都換完了就回到選單。
 * 帳號、密碼只由使用者在瀏覽器裡輸入，這支程式不碰也不記。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openWindow, profileOf } from '../platform/windows/browser.js';
import { Screen } from '../platform/windows/screen.js';
import { SITES } from '../sites/list.js';
import { createAccounts, profileFor } from './accounts.js';
import { closeAll, isMenu, sameProfile, signedIn, windowGone, windowsOf } from './enter.js';
import { BROKE, openArgs, running, sharedDir } from './live-options.js';
import { openMenu, wantsMenu } from './menu.js';

/** 等使用者登入、進到遊戲最多等多久；多久看一次 */
const PATIENCE = 30 * 60000, EVERY = 1000;
/** 自動換過去的帳號等多久：沒登入過就跳過，不要一直停在那裡 */
const NEXT = 5 * 60000;
/** 打的時候多久看一次遊戲視窗還在不在；使用者關掉了的代號（不是結束代碼） */
const GLANCE = 5000, CLOSED = -1;
const sleep = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });
const here = (/** @type {string} */ f) => fileURLToPath(new URL(f, import.meta.url));
const argv = process.argv.slice(2);
const book = createAccounts();
/** 選單開在哪個瀏覽器：上次那個遊戲、那個帳號的 */
const home = profileFor(book.game(), book.of(book.game()).last());

/** 沒說要開哪個：開選單等使用者選。reply 告訴選單那一頁接著去哪 */
async function ask() {
  const menu = await openMenu({ sites: SITES, extra: argv, accounts: book });
  if ('error' in menu) return menu;
  openWindow(menu.url, home);
  console.log('已開啟選單：請選遊戲和模式，再按開始');
  const picked = await Promise.race([menu.chosen, menu.left]);
  if (!picked) { menu.close(); return { error: '選單關掉很久了，先結束' }; }
  return { ...picked.plan, reply: picked.reply };
}
const plan = wantsMenu(argv) ? await ask() : openArgs(argv, SITES);
if ('error' in plan) { console.error(plan.error); process.exit(1); }
/** 帳號跟著遊戲：每個遊戲各有一份，沒指定就用上次那個 */
const { site, args } = plan, name = site.names[0], accounts = book.of(site.id), account = 'account' in plan && plan.account ? plan.account : accounts.last(), profile = profileFor(site.id, account);
/** 開遊戲的頁面（code：選單頁照自己的語言說的是哪一句）：選單就開在這個帳號的瀏覽器時用同一個視窗，不再多開一個；不是就開在這個帳號的瀏覽器 @param {string|null} go @param {string} text @param {string} code */
async function show(go, text, code) {
  const same = 'reply' in plan && (site.url.startsWith('http://127.0.0.1') || sameProfile(profile, home));
  if (go && !same) openWindow(go, profile);
  if ('reply' in plan) await plan.reply({ go: same ? go : null, text: go && !same ? `已經在「${accounts.all().find((a) => a.id === account)?.name}」的視窗開啟 ${name}` : text, code: go && !same ? 'opened' : code, who: accounts.all().find((a) => a.id === account)?.name });
  console.log(text);
}

// 本機的沙盒要先有伺服器
const answers = async () => Boolean((await fetch(site.url).catch(() => null))?.ok);
/** @type {import('node:child_process').ChildProcess|null} */
let server = null;
if (site.url.startsWith('http://127.0.0.1') && !await answers()) {
  server = spawn(process.execPath, [here('serve.js'), '--port', new URL(site.url).port], { stdio: 'ignore' });
  process.on('exit', () => server?.kill());
  for (let i = 0; i < 50 && !await answers(); i++) await sleep(200);
  if (!await answers()) { console.error(`打不開 ${site.url}：可能有舊版的沙盒伺服器還佔著，先把它關掉再試一次`); process.exit(1); }
}

if (site.solo || !existsSync(here(`../sites/${site.id}/index.js`))) {
  if (site.url.startsWith('http://127.0.0.1')) {
    await show(site.url, `已開啟 ${name}，自己玩就好`, 'opened');
    // 伺服器是自己開的就留著，網頁才能重新整理；結束這支程式就一起關掉
    if (server) await new Promise((done) => server?.once('exit', done));
    process.exit(0);
  }
  accounts.use(account);
  await show(site.url, `已開啟 ${name}，請登入。這個網站還沒有做認牌，只能開視窗、不會幫你打`, 'opened');
  process.exit(0);
}

const screen = new Screen(), find = () => screen.pickWindow(site.title), page = site.play ?? site.url;
const pid = running(sharedDir(site.id)), local = site.url.startsWith('http://127.0.0.1');
const nameOf = (/** @type {string} */ id) => accounts.all().find((a) => a.id === id)?.name;
/** 開著的遊戲視窗，和它是不是別的帳號的（沒經過選單就沒有指定帳號，開著哪個就接哪個） */
async function look() {
  const hwnd = await find(), at = hwnd && !local ? profileOf(await screen.argsOf(hwnd)) : null;
  return { hwnd, at, other: Boolean(hwnd) && !local && 'reply' in plan && !sameProfile(at, profile) };
}
let open = await look();
if (pid == null && !local) accounts.use(account);
if (pid != null) await show(open.hwnd ? null : page, `已經有一支在顧 ${name}（程序 ${pid}），會照它原本的模式接著打。要換模式或帳號，先執行 node scripts/live.js --site ${site.id} --stop 再重開`, 'busy');
else if (open.other) {
  // 不能接手別的帳號：等使用者關掉
  const text = `另一個帳號的 ${name} 還開著，請先關掉那個視窗，關掉後會自動打開你選的帳號`;
  if ('reply' in plan) await plan.reply({ go: null, text, code: 'other' });
  console.log(text);
  for (const until = Date.now() + PATIENCE; open.other && Date.now() < until; open = await look()) await sleep(EVERY);
  if (open.other) { console.error('一直沒關掉，先結束'); process.exit(1); }
  if (!open.hwnd) openWindow(page, profile);
} else if (open.hwnd) await show(null, `${name} 的遊戲視窗已經開著，直接接手`, 'ready');
else await show(page, `已開啟 ${name}：登入過會直接進遊戲；還沒登入就先登入，之後會自動進遊戲、開始打`, 'opened');
screen.close();
if (pid != null) process.exit(0);

// 中斷交給 live.js 處理：它會等不是輪到自己時才結束
let halted = false;
process.on('SIGINT', () => { if (halted) process.exit(1); halted = true; });

/** 等遊戲畫面出現；使用者登入完就替他進遊戲 @param {string|null} at 哪個帳號的瀏覽器 @param {number} patience */
async function arrive(at, patience) {
  const eyes = new Screen(), back = signedIn(site.home), known = new Map();
  try {
    for (const until = Date.now() + patience; Date.now() < until && !halted; await sleep(EVERY)) {
      if (await eyes.pickWindow(site.title)) return true;
      if (site.play && back((await windowsOf(eyes, at, known)).map((w) => w.title))) { console.log('登入好了，進遊戲'); openWindow(site.play, at); }
    }
    return false;
  } finally { eyes.close(); }
}
/** @param {string} file @param {string[]} more @param {(kill:() => void) => void} [started] @returns {Promise<number>} */
const run = (file, more, started) => new Promise((done) => { const child = spawn(process.execPath, [here(file), ...more], { stdio: 'inherit' }); child.on('exit', (code) => done(code ?? 1)); started?.(() => child.kill()); });
/** 沒有遊戲可以打了，不要讓使用者面對空空的桌面：回首頁，可以新增帳號或改玩別的 @param {string} why */
async function goHome(why) {
  console.log(`${why}，回到選單`);
  process.exit(await run('open.js', wantsMenu(argv) ? argv : []));
}
/** 打到結束；使用者自己把遊戲視窗關掉就停下來（CLOSED） @param {string[]} more */
async function play(more) {
  const eyes = new Screen(), gone = windowGone(() => eyes.windows(), () => eyes.pickWindow(site.title));
  let over = false, closed = false, kill = () => {};
  const code = run('live.js', [...args, ...more], (k) => { kill = k; }).finally(() => { over = true; });
  while (!over) {
    await Promise.race([code, sleep(GLANCE)]);
    if (!over && !halted && await gone().catch(() => false)) { closed = true; kill(); break; }
  }
  const last = await code;
  eyes.close();
  return closed ? CLOSED : last;
}

// 接手的視窗可能是別的帳號的（沒經過選單）：照視窗用的設定檔認
let now = open.hwnd && !local ? accounts.all().find((a) => sameProfile(profileFor(site.id, a.id), open.at))?.id ?? null : account;
/** 沒錢了要不要關掉、換帳號：平常用的瀏覽器不替使用者關 */
const rotate = now != null && profileFor(site.id, now) != null && !local && !args.includes('--watch') && !args.includes('--once');
/** 這次輪過的 @type {Set<string|null>} */
const done = new Set();
for (let first = true; ; first = false) {
  done.add(now);
  const found = await arrive(now ? profileFor(site.id, now) : open.at, first ? PATIENCE : NEXT);
  if (halted) process.exit(0);
  if (found) {
    // 選單已經沒用了（伺服器關了，重新整理會連不上）：順手關掉。使用者換到別的分頁就不會是這個標題
    if (first && 'reply' in plan) { const eyes = new Screen(); try { for (const w of await windowsOf(eyes, home)) if (isMenu(w.title)) await eyes.closeWindow(w.hwnd).catch(() => {}); } finally { eyes.close(); } }
    console.log(`看到遊戲視窗，開始${now && !local ? `（${nameOf(now)}）` : ''}`);
    const code = await play(rotate ? ['--until-broke'] : []);
    if (code === CLOSED) await goHome('遊戲視窗關掉了');
    if (code !== BROKE || !now) process.exit(code);
    accounts.runOut(now);
    console.log(`「${nameOf(now)}」今天沒錢了，關掉它的視窗`);
  } else if (first || !rotate) { console.error(`等不到遊戲畫面，先結束；登入後再執行一次就好`); process.exit(1); } else console.log(`「${now && nameOf(now)}」等了 ${NEXT / 60000} 分鐘沒有進遊戲（可能還沒登入），跳過`);
  // 同時只能開一個帳號的遊戲視窗，不然不知道該看哪一個
  const eyes = new Screen(), shut = now != null && await closeAll(eyes, profileFor(site.id, now), { sleep });
  eyes.close();
  if (!shut) { console.error('上一個帳號的視窗關不掉，先結束'); process.exit(1); }
  if (halted) process.exit(0);
  const next = accounts.after(/** @type {string} */ (now)).find((id) => !done.has(id));
  if (!next) {
    await goHome('沒有別的帳號可以換了');
    break;
  }
  now = next;
  accounts.use(now);
  console.log(`換「${nameOf(now)}」接著打`);
  openWindow(page, profileFor(site.id, now));
}

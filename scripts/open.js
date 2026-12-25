#!/usr/bin/env node
// @ts-check
/**
 * 開啟一個網站：開瀏覽器視窗讓使用者自己登入，看到遊戲視窗就交給 scripts/live.js 開始打。
 *
 *   node scripts/open.js                             先開選單，選遊戲和打多大的桌
 *   node scripts/open.js 神來也                      開啟、登入、自動打
 *   node scripts/open.js 神來也 --stakes 100/50      後面可以接 live.js 的選項（--watch 只顯示建議、不點）
 *   node scripts/open.js 明星三缺一                  還沒有轉接層的網站：只開視窗
 *
 * 帳號、密碼只由使用者在瀏覽器裡輸入，這支程式不碰也不記。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openWindow } from '../platform/windows/browser.js';
import { Screen } from '../platform/windows/screen.js';
import { SITES } from '../sites/list.js';
import { openArgs, running, sharedDir } from './live-options.js';
import { openMenu, wantsMenu } from './menu.js';

/** 等使用者登入、進到遊戲最多等多久；多久看一次 */
const PATIENCE = 30 * 60000, EVERY = 1000;
const sleep = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });
const here = (/** @type {string} */ f) => fileURLToPath(new URL(f, import.meta.url));
const argv = process.argv.slice(2);

/** 沒說要開哪個：開選單等使用者選。reply 告訴選單那一頁接著去哪 */
async function ask() {
  const menu = await openMenu({ sites: SITES, extra: argv });
  if ('error' in menu) return menu;
  openWindow(menu.url);
  console.log('已開啟選單：請選遊戲和模式，再按開始');
  // unref：選完之後不要讓這個計時器拖住程式
  const late = new Promise((r) => { setTimeout(r, PATIENCE, null).unref(); }), picked = await Promise.race([menu.chosen, late]);
  if (!picked) { menu.close(); return { error: `等了 ${PATIENCE / 60000} 分鐘都沒有選，先結束` }; }
  return { ...picked.plan, reply: picked.reply };
}
const plan = wantsMenu(argv) ? await ask() : openArgs(argv, SITES);
if ('error' in plan) { console.error(plan.error); process.exit(1); }
/** 開遊戲的頁面：從選單來的就用選單那個視窗，不再多開一個 @param {string|null} go @param {string} text */
const show = async (go, text) => { if ('reply' in plan) await plan.reply({ go, text }); else if (go) openWindow(go); console.log(text); };
const { site, args } = plan, name = site.names[0];

// 本機的沙盒要先有伺服器
if (site.url.startsWith('http://127.0.0.1') && !await fetch(site.url).catch(() => null)) {
  const server = spawn(process.execPath, [here('serve.js'), '--port', new URL(site.url).port], { stdio: 'ignore' });
  process.on('exit', () => server.kill());
  for (let i = 0; i < 50 && !await fetch(site.url).catch(() => null); i++) await sleep(200);
}

if (!existsSync(here(`../sites/${site.id}/index.js`))) {
  await show(site.url, `已開啟 ${name}，請登入。這個網站還沒有做認牌，只能開視窗、不會幫你打`);
  process.exit(0);
}

const screen = new Screen(), find = () => screen.pickWindow(site.title);
const pid = running(sharedDir(site.id)), open = await find();
if (pid != null) await show(open ? null : site.url, `已經有一支在顧 ${name}（程序 ${pid}），會照它原本的模式接著打。要換模式，先執行 node scripts/live.js --site ${site.id} --stop 再重開`);
else if (open) await show(null, `${name} 的遊戲視窗已經開著，直接接手`);
else await show(site.url, `已開啟 ${name}：請登入，再按進遊戲。看到遊戲畫面就會自動開始`);

if (pid != null) {
  screen.close();
} else {
  const until = Date.now() + PATIENCE;
  while (!await find() && Date.now() < until) await sleep(EVERY);
  const found = await find();
  screen.close();
  if (!found) { console.error(`等了 ${PATIENCE / 60000} 分鐘都沒看到遊戲視窗，先結束；登入後再執行一次就好`); process.exit(1); }
  console.log('看到遊戲視窗，開始');
  const live = spawn(process.execPath, [here('live.js'), ...args], { stdio: 'inherit' });
  // 中斷交給 live.js 處理：它會等不是輪到自己時才結束
  process.on('SIGINT', () => {});
  live.on('exit', (code) => process.exit(code ?? 1));
}

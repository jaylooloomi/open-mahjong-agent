#!/usr/bin/env node
// @ts-check
/**
 * 開啟一個網站：開瀏覽器視窗讓使用者自己登入，看到遊戲視窗就交給 scripts/live.js 開始打。
 *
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

/** 等使用者登入、進到遊戲最多等多久；多久看一次 */
const PATIENCE = 30 * 60000, EVERY = 1000;
const sleep = (/** @type {number} */ ms) => new Promise((r) => { setTimeout(r, ms); });
const here = (/** @type {string} */ f) => fileURLToPath(new URL(f, import.meta.url));
const plan = openArgs(process.argv.slice(2), SITES);
if ('error' in plan) { console.error(plan.error); process.exit(1); }
const { site, args } = plan, name = site.names[0];

// 本機的沙盒要先有伺服器
if (site.url.startsWith('http://127.0.0.1') && !await fetch(site.url).catch(() => null)) {
  const server = spawn(process.execPath, [here('serve.js'), '--port', new URL(site.url).port], { stdio: 'ignore' });
  process.on('exit', () => server.kill());
  for (let i = 0; i < 50 && !await fetch(site.url).catch(() => null); i++) await sleep(200);
}

if (!existsSync(here(`../sites/${site.id}/index.js`))) {
  openWindow(site.url);
  console.log(`已開啟 ${name}，請登入。這個網站還沒有做認牌，只能開視窗、不會幫你打`);
  process.exit(0);
}

const screen = new Screen(), find = () => screen.pickWindow(site.title);
if (await find()) console.log(`${name} 的遊戲視窗已經開著，不再開新的`);
else { openWindow(site.url); console.log(`已開啟 ${name}：請登入，再按進遊戲。看到遊戲畫面就會自動開始`); }

const pid = running(sharedDir(site.id));
if (pid != null) {
  console.log(`已經有一支在顧這個遊戲（程序 ${pid}），進到遊戲後它會自己接著打`);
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

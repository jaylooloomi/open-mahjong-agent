// @ts-check
/** 開瀏覽器視窗。只在 Windows 上能用。 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

/** Chrome 優先，沒有才用 Edge */
const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
/** 瀏覽器在哪；都沒裝回 undefined */
export const findBrowser = () => BROWSERS.find((p) => existsSync(p));

/**
 * 用使用者平常的瀏覽器開一個新視窗（登入過的還在）。帳號、密碼由使用者自己輸入，程式不碰。
 * 新視窗自己一個，不跟別的分頁擠：切走分頁就看不到遊戲了。
 * @param {string} url
 */
export function openWindow(url) {
  const exe = findBrowser();
  if (!exe) throw new Error('找不到 Chrome 或 Edge');
  spawn(exe, ['--new-window', url], { detached: true, stdio: 'ignore' }).unref();
}

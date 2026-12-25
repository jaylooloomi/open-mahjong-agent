// @ts-check
/** 開瀏覽器視窗。只在 Windows 上能用。 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Chrome 優先，沒有才用 Edge */
const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
];
/** 瀏覽器在哪；都沒裝回 undefined */
export const findBrowser = () => BROWSERS.find((p) => existsSync(p));

/** 關掉「視窗看不到就停止更新」：整個蓋住也照常更新、收得到點擊。只有第一次啟動時有用，所以要用自己的設定檔，不能沿用已經開著的瀏覽器 */
const AWAKE = '--disable-backgrounding-occluded-windows';
const FLAGS = [AWAKE, '--disable-features=CalculateNativeWinOcclusion', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--no-first-run', '--no-default-browser-check'];
/** 遊戲專用的瀏覽器設定檔：裡面有登入狀態，放在使用者自己的資料夾，不放進 repo */
export const profileDir = (base = process.env.LOCALAPPDATA ?? os.homedir()) => path.join(base, 'open-mahjong', 'browser');
/** 開遊戲視窗用的參數 @param {string} url @param {string} [profile] */
export const windowArgs = (url, profile = profileDir()) => [`--user-data-dir=${profile}`, ...FLAGS, '--new-window', url];
/** 這個視窗整個蓋住也會更新嗎 @param {string} commandLine 開視窗的程式的指令列 */
export const staysAwake = (commandLine) => commandLine.split(' ').includes(AWAKE);

/**
 * 開一個遊戲專用的視窗：跟平常的瀏覽器分開，第一次要登入，之後會記得。帳號、密碼由使用者自己輸入，程式不碰。
 * @param {string} url
 */
export function openWindow(url) {
  const exe = findBrowser();
  if (!exe) throw new Error('找不到 Chrome 或 Edge');
  spawn(exe, windowArgs(url), { detached: true, stdio: 'ignore' }).unref();
}

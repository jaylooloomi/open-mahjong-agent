// @ts-check
/** 開瀏覽器視窗。只在 Windows 上能用。 */
import { execFileSync, spawn } from 'node:child_process';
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
/** Chrome 的系統設定 WindowOcclusionEnabled＝0：平常用的 Chrome 蓋住也不停止更新。要管理員權限才能加，程式只看有沒有，不自己改 */
const POLICY = ['HKLM\\SOFTWARE\\Policies\\Google\\Chrome', '/v', 'WindowOcclusionEnabled'];
/** reg query 印出來的是不是「關掉」 @param {string} text */
export const policyOff = (text) => /WindowOcclusionEnabled\s+REG_DWORD\s+0x0\s*$/m.test(text);
/** 平常用的 Chrome 蓋住也會更新嗎；沒加設定、查不到都當成不會 */
export function chromeAwake() {
  try { return policyOff(execFileSync('reg', ['query', ...POLICY], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })); } catch { return false; }
}
/** 遊戲專用的瀏覽器設定檔：裡面有登入狀態，放在使用者自己的資料夾，不放進 repo */
export const profileDir = (base = process.env.LOCALAPPDATA ?? os.homedir()) => path.join(base, 'open-mahjong', 'browser');
/** 開遊戲視窗用的參數；profile 是 null 就用平常的瀏覽器（登入狀態都在） @param {string} url @param {string|null} [profile] */
export const windowArgs = (url, profile = profileDir()) => profile == null ? ['--new-window', url] : [`--user-data-dir=${profile}`, ...FLAGS, '--new-window', url];
/** 這個視窗整個蓋住也會更新嗎 @param {string} commandLine 開視窗的程式的指令列 @param {() => boolean} [set] 平常用的 Chrome 有沒有加設定 */
export const staysAwake = (commandLine, set = chromeAwake) => commandLine.split(' ').includes(AWAKE) || (/[\\/]chrome\.exe/i.test(commandLine) && set());

/** 這個視窗用的是哪個設定檔；平常用的瀏覽器沒有寫，回 null @param {string} commandLine */
export const profileOf = (commandLine) => /--user-data-dir=(.+?)(?="|\s--|$)/.exec(commandLine)?.[1] ?? null;

/**
 * 開遊戲的視窗：平常用的 Chrome 蓋住也會更新就直接用它；不會的話開一個遊戲專用的，第一次要登入，之後會記得。帳號、密碼由使用者自己輸入，程式不碰。
 * @param {string} url @param {string|null} [profile] 指定設定檔（null 是平常用的瀏覽器）
 */
export function openWindow(url, profile) {
  const exe = findBrowser();
  if (!exe) throw new Error('找不到 Chrome 或 Edge');
  const at = profile !== undefined ? profile : /[\\/]chrome\.exe$/i.test(exe) && chromeAwake() ? null : profileDir();
  spawn(exe, windowArgs(url, at), { detached: true, stdio: 'ignore' }).unref();
}

/** 專用瀏覽器視窗裡「重新整理」鈕的中心（視窗內容區的實體像素；實測） */
export const RELOAD = Object.freeze({ x: 95, y: 63 });

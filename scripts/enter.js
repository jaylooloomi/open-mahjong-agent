// @ts-check
/** 開遊戲到接手之間：登入完自動進遊戲；沒錢了關掉這個帳號的視窗。只看視窗標題，不碰登入的內容。 */
import path from 'node:path';
import { profileOf } from '../platform/windows/browser.js';

/** @typedef {import('../platform/windows/screen.js').Win} Win */

/** 視窗標題後面瀏覽器自己加的字 */
const TAIL = / - (Google Chrome|Microsoft.? Edge)$/;
/** 登入用的頁面（Google、Facebook、LINE、Apple） */
const SIGN_IN = /google (帳戶|帳號|accounts?)|facebook|\bline\b|apple|sign in|log ?in|登入/i;
/** 登入完替使用者進遊戲最多幾次：一直進不去就不要再開新視窗 */
const TRIES = 3;
/** 連續幾次看不到遊戲視窗才算關掉了 */
const GONE = 3;

/** 看過登入頁、現在回到官網了：就是登入完了。回傳的函式每次給現在的視窗標題，true 是該進遊戲了 @param {string|undefined} home 官網標題的開頭 */
export function signedIn(home) {
  let away = false, n = 0;
  return (/** @type {string[]} */ titles) => {
    if (!home) return false;
    const own = titles.map((t) => t.replace(TAIL, '')), back = own.some((t) => t.startsWith(home));
    if (own.some((t) => !t.startsWith(home) && SIGN_IN.test(t))) { away = true; return false; }
    if (!away || !back || n >= TRIES) return false;
    away = false; n++;
    return true;
  };
}

/** 選單的視窗標題（三種語言） */
export const isMenu = (/** @type {string} */ title) => ['選擇牌局', 'Choose a table', '対局を選ぶ'].includes(title.replace(TAIL, ''));

/** 同一個設定檔嗎（Windows 的路徑不分大小寫） @param {string|null} a @param {string|null} b */
export const sameProfile = (a, b) => (a == null || b == null ? a === b : path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase());

/**
 * 遊戲視窗被關掉了沒：每次呼叫看一次，連續 GONE 次都沒有才算。只是切到別的分頁、縮到最小，視窗還在，不算；關了又重開會改看新的。
 * @param {() => Promise<Win[]>} windows @param {() => Promise<number>} find 找遊戲視窗，沒有回 0
 */
export function windowGone(windows, find) {
  let hwnd = 0, n = 0;
  return async () => {
    const now = await find();
    if (now) { hwnd = now; n = 0; return false; }
    if (!hwnd || (await windows()).some((w) => w.hwnd === hwnd)) { n = 0; return false; }
    return ++n >= GONE;
  };
}

/** 這個設定檔開著的視窗 @param {Pick<import('../platform/windows/screen.js').Screen, 'windows'|'argsOf'>} screen @param {string|null} profile @param {Map<number, string>} [known] 查過的程序，不重複查 */
export async function windowsOf(screen, profile, known = new Map()) {
  /** @type {Win[]} */
  const mine = [];
  for (const w of await screen.windows()) {
    if (!known.has(w.pid)) known.set(w.pid, await screen.argsOf(w.hwnd).catch(() => ''));
    const line = known.get(w.pid);
    if (line && sameProfile(profileOf(line), profile)) mine.push(w);
  }
  return mine;
}

/**
 * 關掉遊戲專用瀏覽器的視窗。先照一般方式關（登入狀態會存好），一直關不掉（跳出「要離開嗎」）才結束那個程序。平常用的瀏覽器一律不關。
 * @param {Pick<import('../platform/windows/screen.js').Screen, 'windows'|'argsOf'|'closeWindow'>} screen @param {string|null} profile @param {{sleep:(ms:number) => Promise<unknown>, kill?:(pid:number) => void, tries?:number}} o @returns {Promise<boolean>}
 */
export async function closeAll(screen, profile, { sleep, kill = (pid) => process.kill(pid), tries = 10 }) {
  if (profile == null) return false;
  const known = new Map();
  let left = await windowsOf(screen, profile, known);
  for (const w of left) await screen.closeWindow(w.hwnd).catch(() => {});
  for (let i = 0; i < tries && left.length; i++) { await sleep(1000); left = await windowsOf(screen, profile, known); }
  for (const pid of new Set(left.map((w) => w.pid))) try { kill(pid); } catch { /* 剛好自己關掉了 */ }
  if (left.length) { await sleep(1000); left = await windowsOf(screen, profile, known); }
  return !left.length;
}

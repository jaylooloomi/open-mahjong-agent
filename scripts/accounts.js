// @ts-check
/**
 * 選單上的「帳號」：每個帳號用自己的瀏覽器設定檔，登入互不影響，登入一次之後直接選。
 * 這裡只記使用者取的名稱和上次用哪一個，不碰帳號、密碼；登入狀態由瀏覽器自己存在設定檔裡。
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromeAwake, profileDir } from '../platform/windows/browser.js';

/** @typedef {{id:string, name:string}} Account  id：1、2…；usual 是平常用的瀏覽器 */

/** 平常用的 Chrome（蓋住也會更新時才能選） */
export const USUAL = 'usual';
const MAX = 8, LONGEST = 12;

/** 這個帳號的設定檔在哪；平常用的瀏覽器是 null。第一個沿用以前的，已經登入的不用重來 @param {string} id @param {string} [base] */
export const profileFor = (id, base) => (id === USUAL ? null : `${profileDir(base)}${id === '1' ? '' : `-${id}`}`);

/** @param {{base?:string, usual?:boolean}} [o] base：放在哪（測試用）；usual：能不能用平常的瀏覽器 */
export function createAccounts({ base, usual = chromeAwake() } = {}) {
  const dir = path.dirname(profileDir(base)), file = path.join(dir, 'accounts.json');
  /** @type {{last:string|null, list:Account[]}} */
  let state = { last: null, list: [] };
  try {
    const { last, list } = JSON.parse(readFileSync(file, 'utf8'));
    // id 會變成資料夾名稱：只收數字
    state = { last: typeof last === 'string' ? last : null, list: list.filter((/** @type {any} */ a) => /^[1-9]\d?$/.test(a?.id) && typeof a.name === 'string') };
  } catch { /* 第一次用，或檔案壞了：從一個帳號開始 */ }
  if (!state.list.length) state.list = [{ id: '1', name: '帳號 1' }];
  const all = () => [...(usual ? [{ id: USUAL, name: '平常的 Chrome' }] : []), ...state.list];
  const save = () => { mkdirSync(dir, { recursive: true }); writeFileSync(`${file}.tmp`, JSON.stringify(state)); renameSync(`${file}.tmp`, file); };
  /** 名稱能不能用；可以就回整理過的 @param {unknown} said @param {string} [except] 正在改名的那個 @returns {{name:string}|{error:string}} */
  const check = (said, except) => {
    const name = typeof said === 'string' ? said.replace(/\s+/g, ' ').trim() : '';
    if (!name || [...name].length > LONGEST || /\p{C}/u.test(name)) return { error: `名稱要 1 到 ${LONGEST} 個字` };
    return all().some((a) => a.name === name && a.id !== except) ? { error: '已經有這個名稱了' } : { name };
  };
  return {
    all,
    has: (/** @type {unknown} */ id) => all().some((a) => a.id === id),
    /** 上次用的；沒用過就是第一個 */
    last: () => (all().find((a) => a.id === state.last) ?? all()[0]).id,
    use(/** @type {string} */ id) { state.last = id; save(); },
    /** @param {unknown} said @returns {Account|{error:string}} */
    add(said) {
      const ok = check(said);
      if ('error' in ok) return ok;
      if (state.list.length >= MAX) return { error: `最多 ${MAX} 個帳號` };
      const added = { id: String(1 + Math.max(...state.list.map((a) => Number(a.id)))), name: ok.name };
      state.list.push(added); save();
      return added;
    },
    /** @param {unknown} id @param {unknown} said @returns {Account|{error:string}} */
    rename(id, said) {
      const a = state.list.find((x) => x.id === id), ok = check(said, String(id));
      if (!a) return { error: '沒有這個帳號' };
      if ('error' in ok) return ok;
      a.name = ok.name; save();
      return a;
    },
  };
}

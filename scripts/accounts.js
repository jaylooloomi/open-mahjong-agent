// @ts-check
/**
 * 選單上的「帳號」：跟著遊戲走，每個遊戲有自己的一份清單。每個帳號用自己的瀏覽器設定檔，登入互不影響，登入一次之後直接選。
 * 這裡只記使用者取的名稱和上次用哪一個，不碰帳號、密碼；登入狀態由瀏覽器自己存在設定檔裡。
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromeAwake, profileDir } from '../platform/windows/browser.js';

/** @typedef {{id:string, name:string, out?:string}} Account  id：1、2…；usual 是平常用的瀏覽器；out：哪一天打到沒錢（2026-12-25），那天不再自動選它 */

/** 平常用的 Chrome（蓋住也會更新時才能選） */
export const USUAL = 'usual';
/** 最早只有神來也：它的第一個帳號沿用原本的設定檔 */
const FIRST = 'godcome', SITE = /^[a-z]+$/, ID = /^[1-9]\d{0,3}$/;
const MAX = 8, LONGEST = 12;

/**
 * 這個帳號的設定檔在哪；平常用的瀏覽器是 null。每個遊戲的每個帳號各一個，登入互不影響。
 * 神來也的第一個沿用以前的，已經登入的不用重來。 @param {string} site @param {string} id @param {string} [base]
 */
export const profileFor = (site, id, base) => (id === USUAL ? null : `${profileDir(base)}${site === FIRST ? '' : `-${site}`}${site === FIRST && id === '1' ? '' : `-${id}`}`);

/** 選單有哪幾種語言 */
const LANGS = ['zh', 'en', 'ja'];
/** 早上幾點換日：神來也 5 點開始免費補幣，半夜就換日的話會在還沒補之前又試一次，把新的一天也記成沒錢 */
const DAWN = 5;
/** 這台電腦的今天，早上 5 點才算新的一天 @param {Date} [now] */
export const dayOf = (now = new Date()) => { const d = new Date(now); d.setHours(d.getHours() - DAWN); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** @param {{base?:string, usual?:boolean, today?:() => string}} [o] base：放在哪（測試用）；usual：能不能用平常的瀏覽器 */
export function createAccounts({ base, usual = chromeAwake(), today = dayOf } = {}) {
  const dir = path.dirname(profileDir(base)), file = path.join(dir, 'accounts.json');
  /** next：下一個新帳號的 id，刪掉的不再用（不然新帳號會沿用舊的登入狀態）；gone：刪掉了、登入資料還沒清的；last：上次開的是哪個遊戲；lang：選單用哪種語言，沒選過照瀏覽器的 @type {{last:string, lang?:string, games:Record<string, {last:string|null, next?:number, list:Account[]}>, gone:{site:string, id:string}[]}} */
  const state = { last: FIRST, games: {}, gone: [] };
  try {
    const { last, lang, games, gone } = JSON.parse(readFileSync(file, 'utf8'));
    if (LANGS.includes(lang)) state.lang = lang;
    if (Array.isArray(gone)) state.gone = gone.filter((g) => SITE.test(g?.site) && ID.test(g?.id));
    // 遊戲代號、id 會變成資料夾名稱：只收小寫字母、數字
    if (typeof last === 'string' && SITE.test(last)) state.last = last;
    for (const [site, g] of Object.entries(/** @type {Record<string, any>} */ (games))) {
      if (SITE.test(site) && Array.isArray(g?.list)) state.games[site] = { last: typeof g.last === 'string' ? g.last : null, ...(Number.isInteger(g.next) && g.next > 0 ? { next: g.next } : {}), list: g.list.filter((/** @type {any} */ a) => ID.test(a?.id) && typeof a.name === 'string').map((/** @type {any} */ a) => ({ id: a.id, name: a.name, ...(typeof a.out === 'string' ? { out: a.out } : {}) })) };
    }
  } catch { /* 第一次用，或檔案壞了：從一個帳號開始 */ }
  const save = () => { mkdirSync(dir, { recursive: true }); writeFileSync(`${file}.tmp`, JSON.stringify(state)); renameSync(`${file}.tmp`, file); };

  // 刪掉的帳號：這時候選單還沒開，清掉它的登入資料；還開著的刪不掉，下次再清
  if (state.gone.length) {
    const left = state.gone.filter(({ site, id }) => { try { rmSync(/** @type {string} */ (profileFor(site, id, base)), { recursive: true, force: true }); return false; } catch { return true; } });
    if (left.length < state.gone.length) { state.gone = left; save(); }
  }

  /** 一個遊戲的帳號 @param {string} site */
  function of(site) {
    const game = state.games[site] ??= { last: null, list: [] };
    if (!game.list.length && !game.next) game.list = [{ id: '1', name: '帳號 1' }];
    const all = () => [...(usual ? [{ id: USUAL, name: '平常的 Chrome' }] : []), ...game.list];
    /** 名稱能不能用；可以就回整理過的 @param {unknown} said @param {string} [except] 正在改名的那個 @returns {{name:string}|{error:string, code:string}} */
    const check = (said, except) => {
      const name = typeof said === 'string' ? said.replace(/\s+/g, ' ').trim() : '';
      if (!name || [...name].length > LONGEST || /\p{C}/u.test(name)) return { error: `名稱要 1 到 ${LONGEST} 個字`, code: 'badName' };
      return all().some((a) => a.name === name && a.id !== except) ? { error: '已經有這個名稱了', code: 'taken' } : { name };
    };
    /** 今天已經打到沒錢了嗎 @param {string} id */
    const isOut = (id) => game.list.some((a) => a.id === id && a.out === today());
    /** 從這個帳號往下繞一圈，不含自己 @param {string} id */
    const round = (id) => { const ids = game.list.map((a) => a.id), i = ids.indexOf(id); return i < 0 ? [] : [...ids.slice(i + 1), ...ids.slice(0, i)]; };
    return {
      all, isOut,
      /** 記下今天打到沒錢 @param {string} id */
      runOut(id) { const a = game.list.find((x) => x.id === id); if (a) { a.out = today(); save(); } },
      has: (/** @type {unknown} */ id) => all().some((a) => a.id === id),
      /** 上次用的；沒用過就是第一個。今天已經沒錢了就換下一個還有的，全部都沒錢才照舊。都刪光了就是下一個新的，use 的時候才加進清單 */
      last() { const id = (all().find((a) => a.id === game.last) ?? all()[0])?.id ?? String(game.next); return isOut(id) ? round(id).find((x) => !isOut(x)) ?? id : id; },
      /** 沒錢了接著換誰：從這個帳號往下繞一圈，今天已經沒錢的跳過；不含平常的瀏覽器（不能替使用者關掉它） @param {string} id @returns {string[]} */
      after: (id) => round(id).filter((x) => !isOut(x)),
      use(/** @type {string} */ id) { if (!all().length) { game.list.push({ id, name: '帳號 1' }); game.next = Number(id) + 1; } state.last = site; game.last = id; save(); },
      /** @param {unknown} said @returns {Account|{error:string}} */
      add(said) {
        const ok = check(said);
        if ('error' in ok) return ok;
        if (game.list.length >= MAX) return { error: `一個遊戲最多 ${MAX} 個帳號`, code: 'full' };
        const id = Math.max(game.next ?? 1, 1 + Math.max(...game.list.map((a) => Number(a.id)))), added = { id: String(id), name: ok.name };
        game.next = id + 1; game.list.push(added); save();
        return added;
      },
      /** 從清單拿掉，登入資料下次開程式時清掉（現在選單可能就開在它的瀏覽器裡）。可以刪到一個都不剩 @param {unknown} id @returns {{id:string}|{error:string, code?:string}} */
      remove(id) {
        const a = game.list.find((x) => x.id === id);
        if (!a) return { error: '沒有這個帳號' };
        game.next = Math.max(game.next ?? 1, 1 + Math.max(...game.list.map((x) => Number(x.id))));
        game.list = game.list.filter((x) => x !== a); state.gone.push({ site, id: a.id });
        save();
        return { id: a.id };
      },
      /** @param {unknown} id @param {unknown} said @returns {Account|{error:string}} */
      rename(id, said) {
        const a = game.list.find((x) => x.id === id), ok = check(said, String(id));
        if (!a) return { error: '沒有這個帳號' };
        if ('error' in ok) return ok;
        a.name = ok.name; save();
        return a;
      },
    };
  }
  return { of, lang: () => state.lang ?? null, /** @param {unknown} said */ setLang(said) { if (!LANGS.includes(/** @type {string} */ (said))) return false; state.lang = /** @type {string} */ (said); save(); return true; }, /** 上次開的是哪個遊戲 */ game: () => state.last };
}

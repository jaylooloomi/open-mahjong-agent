// @ts-check
/**
 * 開始前的選單：在本機開一頁讓使用者選遊戲與打多大，選完把同一個視窗帶到遊戲的登入頁。
 * 只聽 127.0.0.1，網址帶一次性的亂數：別的網頁不能替使用者按開始。
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { openArgs, parseArgs } from './live-options.js';

/** @typedef {import('../sites/list.js').SiteEntry} SiteEntry */
/** @typedef {import('./accounts.js').Account} Account */
/** @typedef {ReturnType<typeof import('./accounts.js').createAccounts>} Accounts */
/** @typedef {{site:SiteEntry, args:string[], account?:string}} Plan  account：用哪個帳號的瀏覽器 */
/** @typedef {{go:string|null, text:string, code?:string, who?:string}} Reply  go：接著帶去哪一頁（遊戲已經開著就是 null）；text：給使用者看的話；code、who：選單頁用別的語言說時要的（menu.html 的 SAY） */

/** 打多大，對應 live.js 的 --stakes */
export const MODES = Object.freeze(['max', 'min']);

/** 沒說要開哪個網站（只寫選項也算）：先讓使用者選 @param {string[]} argv */
export const wantsMenu = (argv) => (argv.length === 0 || argv[0].startsWith('--')) && !argv.includes('--stop');

/** 有沒有轉接層：沒有的只能開視窗 @param {string} id */
export const canPlay = (id) => existsSync(new URL(`../sites/${id}/index.js`, import.meta.url));

/** 使用者選的 → 怎麼打；選單上沒有的組合都不收 @param {unknown} picked @param {readonly SiteEntry[]} sites @param {string[]} extra 指令列另外寫的選項 @returns {Plan|{error:string}} */
export function planOf(picked, sites, extra = []) {
  const { site: id, mode } = /** @type {{site?:unknown, mode?:unknown}} */ (picked ?? {}), site = sites.find((s) => s.id === id);
  if (!site) return { error: '沒有這個遊戲' };
  if (site.modes && !MODES.includes(/** @type {string} */ (mode))) return { error: '沒有這個模式' };
  return openArgs([site.id, ...extra, ...(site.modes ? ['--stakes', /** @type {string} */ (mode)] : [])], sites);
}

/** 選單上先放位置、還沒做的；不在 SITES 裡，所以按不了開始，說「開啟沙盒」也不會認錯 */
const SOON = Object.freeze([{ id: 'riichi-sandbox', name: '日麻沙盒', icon: null, modes: false, next: false, riichi: true, plays: false, soon: true }]);
/** 自己畫的圖（menu-art/render.js 算出來的）；只給這幾張 */
const ART = Object.freeze(['hero', 'big', 'small', 'icon-tw', 'icon-jp']);
const PAGE = new URL('./menu.html', import.meta.url);
const HEADERS = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; img-src 'self' https://is1-ssl.mzstatic.com; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'" };

/** 選單那一頁這麼多分鐘沒有來問，就當作關掉了 */
const QUIET = 30;
/** 今天沒錢了的帳號（換日之後那一頁要跟著變） @param {readonly SiteEntry[]} sites @param {Accounts} [accounts] */
const outOf = (sites, accounts) => (accounts ? sites.flatMap((s) => accounts.of(s.id).all().filter((a) => accounts.of(s.id).isOut(a.id)).map((a) => `${s.id}/${a.id}`)) : []);

/** 選單頁 @param {readonly SiteEntry[]} sites @param {(id:string) => boolean} [plays] @param {Accounts} [accounts] */
export function pageOf(sites, plays = canPlay, accounts) {
  const json = (/** @type {unknown} */ x) => JSON.stringify(x).replace(/</g, '\\u003c');
  const data = sites.map((s) => ({ id: s.id, name: s.names[0], icon: s.icon ?? null, modes: s.modes ?? false, next: s.next ?? false, riichi: s.riichi ?? false, plays: plays(s.id), soon: false, local: s.url.startsWith('http://127.0.0.1') }));
  return readFileSync(PAGE, 'utf8').replace('/*SITES*/[]', () => json([...data, ...SOON])).replace('/*LANG*/null', () => json(accounts?.lang() ?? null)).replace('/*ACCOUNTS*/null', () => json(accounts ? Object.fromEntries(data.filter((s) => !s.local).map(({ id }) => [id, { list: accounts.of(id).all().map((a) => ({ id: a.id, name: a.name, out: accounts.of(id).isOut(a.id) })), last: accounts.of(id).last() }])) : null));
}

/**
 * 開選單。chosen 等到使用者按開始；準備好之後用 reply 告訴那一頁接著去哪，選單就關掉。left：選單那一頁關掉很久了（開著的時候每分鐘會來問一次）。
 * @param {{sites:readonly SiteEntry[], extra?:string[], accounts?:Accounts, minute?:number}} o @returns {Promise<{url:string, left:Promise<null>, chosen:Promise<{plan:Plan, reply:(r:Reply) => Promise<void>}>, close:() => void}|{error:string}>}
 */
export async function openMenu({ sites, extra = [], accounts, minute = 60000 }) {
  // 選項寫錯要先說，不要等選完才說
  const checked = parseArgs(['--site', 'x', ...extra]);
  if ('error' in checked) return checked;
  const key = `/${randomBytes(16).toString('hex')}/`;
  /** @type {(c:{plan:Plan, reply:(r:Reply) => Promise<void>}) => void} */
  let choose = () => {};
  /** @type {Promise<{plan:Plan, reply:(r:Reply) => Promise<void>}>} */
  const chosen = new Promise((r) => { choose = r; });
  let taken = false, quiet = 0;
  /** @type {(v:null) => void} */
  let leave = () => {};
  /** @type {Promise<null>} */
  const left = new Promise((r) => { leave = r; });
  // 數次數、不看時間：電腦睡著的時候不算
  const ticking = setInterval(() => { if (++quiet >= QUIET) leave(null); }, minute);
  ticking.unref();
  const server = http.createServer(async (req, res) => {
    const send = (/** @type {number} */ code, /** @type {unknown} */ body) => new Promise((done) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' }); res.end(JSON.stringify(body), () => done(undefined)); });
    if (req.url?.startsWith(key)) quiet = 0;
    if (req.method === 'GET' && req.url === `${key}out`) { await send(200, outOf(sites, accounts)); return; }
    if (req.method === 'GET' && req.url === key) { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' }); res.end(pageOf(sites, canPlay, accounts)); return; }
    const art = req.method === 'GET' ? ART.find((name) => req.url === `${key}art/${name}.webp`) : null;
    if (art) { res.writeHead(200, { ...HEADERS, 'Content-Type': 'image/webp' }); res.end(readFileSync(new URL(`./menu-art/${art}.webp`, import.meta.url))); return; }
    if (req.method !== 'POST' || (req.url !== `${key}start` && !(accounts && (req.url === `${key}account` || req.url === `${key}lang`)))) { await send(404, { error: '找不到' }); return; }
    let text = '';
    for await (const part of req) { text += part; if (text.length > 1000) { await send(413, { error: '太長' }); return; } }
    /** @type {unknown} */
    let picked = null;
    try { picked = JSON.parse(text); } catch { /* 下面會說沒有這個遊戲 */ }
    if (accounts && req.url === `${key}lang`) { const ok = accounts.setLang(/** @type {any} */ (picked)?.lang); await send(ok ? 200 : 400, ok ? {} : { error: '沒有這種語言' }); return; }
    if (accounts && req.url === `${key}account`) {
      // 新增，有給 id 就是改名，remove 是刪掉；帳號跟著遊戲
      const { site, id, name, remove } = /** @type {{site?:unknown, id?:unknown, name?:unknown, remove?:unknown}} */ (picked ?? {}), game = sites.find((s) => s.id === site);
      if (!game) { await send(400, { error: '沒有這個遊戲' }); return; }
      const own = accounts.of(game.id), done = remove === true ? own.remove(id) : id === undefined ? own.add(name) : own.rename(id, name);
      await send('error' in done ? 400 : 200, done);
      return;
    }
    const plan = planOf(picked, sites, extra);
    if ('error' in plan) { await send(400, plan); return; }
    const account = /** @type {{account?:unknown}} */ (picked).account;
    if (accounts && account !== undefined) {
      if (!accounts.of(plan.site.id).has(account)) { await send(400, { error: '沒有這個帳號' }); return; }
      plan.account = /** @type {string} */ (account);
    }
    if (taken) { await send(409, { error: '已經開始了' }); return; }
    taken = true;
    choose({ plan, reply: async (r) => { await send(200, r); clearInterval(ticking); server.close(); } });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', () => r(undefined)); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  return { url: `http://127.0.0.1:${port}${key}`, chosen, left, close: () => { clearInterval(ticking); server.close(); server.closeAllConnections(); } };
}

// @ts-check
/** scripts/live.js 的參數、資料夾檢查、「同時只能跑一支」。都不碰畫面，可以單獨測。 */
import { RELOAD } from '../platform/windows/browser.js';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findSite } from '../sites/list.js';

export const USAGE = `用法：node scripts/live.js --site godcome [選項]
  --watch          只顯示建議，不點
  --click          直接點（都不寫：資料夾裡有 GO 這個檔才點）
  --stop           叫正在跑的那支停下來，等它結束
  --once           只打一桌，整桌結算後補讀寄幣就停，不再選桌
  --until-broke    沒有打得起的桌就結束，結束代碼是 3（scripts/open.js 用它換下一個帳號）
  --stakes 100/50  只打這種底台（沒寫就照網站的設定）；打完按「再玩一局」
  --stakes max     能打多大就打多大：選桌時挑打得起的最大桌，打完有「玩大局」就按，沒有就回去重新挑
  --stakes min     只打最小的桌（不到一圈的不算）；打完回去重新挑，不按「玩大局」
  --min-coins N    寄幣低於 N 就不再進下一桌
  --ready-min N    聽的牌剩 N 張以上才按聽（沒寫就照網站的設定；神來也是 5）
  --no-overlay     不顯示提示框`;

/** @typedef {{site:string, mode:'watch'|'click'|'go'|'stop', once?:boolean, untilBroke?:boolean, minCoins:number|undefined, readyMin?:number, stakes?:import('../src/live/table-state.js').StakesRule, overlay:boolean}} LiveOptions */

/** 打錯的參數要直接說，不能當作沒看到就開始打 @param {string[]} argv @returns {LiveOptions|{error:string}} */
export function parseArgs(argv) {
  /** @type {LiveOptions} */
  const o = { site: '', mode: 'go', minCoins: undefined, overlay: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--site') o.site = argv[++i] ?? '';
    else if (k === '--once') o.once = true;
    else if (k === '--until-broke') o.untilBroke = true;
    else if (k === '--watch' || k === '--click' || k === '--stop') {
      if (o.mode !== 'go') return { error: '--watch、--click、--stop 只能選一個' };
      o.mode = /** @type {LiveOptions['mode']} */ (k.slice(2));
    } else if (k === '--min-coins') {
      const v = argv[++i];
      if (!/^\d+$/.test(v ?? '')) return { error: '--min-coins 後面要寫數字' };
      o.minCoins = Number(v);
    } else if (k === '--ready-min') {
      const v = argv[++i];
      if (!/^[1-9]\d*$/.test(v ?? '')) return { error: '--ready-min 後面要寫 1 以上的數字' };
      o.readyMin = Number(v);
    } else if (k === '--stakes') {
      const v = argv[++i] ?? '', m = /^([1-9]\d*)\/([1-9]\d*)$/.exec(v);
      if (m) o.stakes = { base: Number(m[1]), perTai: Number(m[2]) };
      else if (v === 'max' || v === 'min') o.stakes = v;
      else return { error: '--stakes 後面要寫 max、min，或底/台，例如 100/50' };
    } else if (k === '--no-overlay') o.overlay = false;
    else return { error: `不認得的參數：${k}` };
  }
  return /^[a-z]+$/.test(o.site) ? o : { error: '要用 --site 指定網站' };
}

/**
 * scripts/open.js 的參數：先說網站（「開啟神來也」、「神來也」），後面可以接 live.js 的選項。沒寫 --watch 就會自動點。
 * @param {string[]} argv @param {readonly import('../sites/list.js').SiteEntry[]} sites
 * @returns {{site:import('../sites/list.js').SiteEntry, args:string[]}|{error:string}} args：接手時給 live.js 的參數
 */
export function openArgs(argv, sites) {
  const cut = argv.findIndex((a) => a.startsWith('--')), said = argv.slice(0, cut < 0 ? undefined : cut).join(''), own = cut < 0 ? [] : argv.slice(cut);
  const site = findSite(said, sites);
  if (!site) return { error: `要開哪個網站？可以說：${sites.map((s) => s.names[0]).join('、')}` };
  if (own.includes('--stop')) return { error: `要停下來請用：node scripts/live.js --site ${site.id} --stop` };
  const args = ['--site', site.id, ...(own.includes(site.options[0]) ? [] : site.options), ...own, ...(own.includes('--watch') || own.includes('--click') ? [] : ['--click'])];
  const checked = parseArgs(args);
  return 'error' in checked ? checked : { site, args };
}

/** 沒有打得起的桌、換下一個帳號：live.js 的結束代碼 */
export const BROKE = 3;

/** 整台電腦共用：哪一支正在點這個網站（可能從別的 worktree 開的） @param {string} site */
export const sharedDir = (site) => path.join(os.tmpdir(), `open-mahjong-live-${site}`);

/**
 * 紀錄與截圖放哪。截圖裡有帳號、其他玩家的名稱：在 repo 裡只能放在 output/（git 不收）。
 * @param {string} root repo 根目錄 @param {string} site @param {string|undefined} custom 環境變數 MAJ_DATA @returns {{dir:string}|{error:string}}
 */
export function dataDir(root, site, custom) {
  const out = path.join(root, 'output'), dir = custom ? path.resolve(custom) : path.join(out, 'live', site);
  const inside = (/** @type {string} */ base) => { const r = path.relative(base, dir); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  return inside(root) && !inside(out) ? { error: `MAJ_DATA 不能放在 repo 裡 output/ 以外的地方（截圖有帳號名稱）：${dir}` } : { dir };
}

/** scripts/sandbox-verify.js 的紀錄與瀏覽器設定檔放哪：一樣吃 MAJ_DATA，放在裡面自己的資料夾，不跟實戰的紀錄混在一起 @param {string} root @param {string|undefined} custom @returns {{dir:string, profile:string}|{error:string}} */
export function verifyDirs(root, custom) {
  const [at, profile] = ['sandbox-verify', 'sandbox-profile'].map((name) => dataDir(root, name, custom && path.join(custom, name)));
  return 'error' in at ? at : 'error' in profile ? profile : { dir: at.dir, profile: profile.dir };
}

/**
 * 開始那一筆紀錄：這次照什麼底台、抽成打。寄幣是抽完才進帳的，分析工具要靠它換回抽之前的輸贏。
 * @param {{site:string, rules:import('../src/core/taiwan/rules.js').Rules, stakes?:import('../src/live/table-state.js').StakesRule|null}} o  stakes：null 是這種麻將不分底台 @param {number} at
 */
export function startEntry({ site, rules, stakes = rules }, at) {
  return { t: 'start', at, hand: 0, site, ...(stakes == null ? { stakes: null } : { stakes: typeof stakes === 'string' ? stakes : [stakes.base, stakes.perTai], feePercent: rules.feePercent }) };
}

/**
 * 現在可不可以真的點。
 * @param {{ban:string|null, covered:number, mode:LiveOptions['mode'], go:boolean}} o  ban：不准自動點的原因；covered：視窗連續幾次整個被蓋住（畫面是舊的）；go：資料夾裡有沒有 GO 這個檔
 */
export const mayClick = ({ ban, covered, mode, go }) => ban == null && covered === 0 && (mode === 'click' || (mode === 'go' && go));

/**
 * 主控的點擊與滾輪：送到現在那個視窗，每次都附上標題，點之前才能再確認沒有被切到別的分頁。
 * @param {Pick<import('../platform/windows/screen.js').Screen, 'click'|'wheel'>} screen @param {string} title @param {() => number} hwnd 現在的視窗（可能會換） @param {() => number} [dy] 截圖往下移了幾像素：點的時候要換算回去
 */
export const pointer = (screen, title, hwnd, dy = () => 0) => ({
  click: (/** @type {number} */ x, /** @type {number} */ y) => screen.click(hwnd(), x, y - dy(), title),
  wheel: (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ notches) => screen.wheel(hwnd(), x, y - dy(), notches, title),
});

/** 上次打的底台記多久 */
const RECENT = 5 * 60000;
/** 記下現在打的底台：程式停在結算畫面再重開時，那裡看不到底台 @param {string} dir @param {{base:number, perTai:number}} stakes @param {number} now */
export const saveStakes = (dir, { base, perTai }, now) => writeFileSync(path.join(dir, 'stakes.json'), JSON.stringify({ base, perTai, at: now }));
/** 剛才打的底台；太久以前、沒記過都是 null @param {string} dir @param {number} now @returns {{base:number, perTai:number}|null} */
export function lastStakes(dir, now) {
  try {
    const { base, perTai, at } = JSON.parse(readFileSync(path.join(dir, 'stakes.json'), 'utf8'));
    return now - at < RECENT && base > 0 && perTai > 0 ? { base, perTai } : null;
  } catch { return null; }
}

/** 那個程序還在不在 @param {number} pid */
export function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return /** @type {NodeJS.ErrnoException} */ (e).code === 'EPERM'; }
}
/** 正在跑的那支的 pid；沒有回 null @param {string} dir */
export function running(dir) {
  const file = path.join(dir, 'PID');
  if (!existsSync(file)) return null;
  const pid = Number(readFileSync(file, 'utf8'));
  return Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid) ? pid : null;
}
/** 兩支同時點同一個視窗會打錯牌：已經有一支在跑就不能再開。成功回 null，否則回那支的 pid @param {string} dir */
export function lock(dir) {
  const other = running(dir);
  if (other == null) writeFileSync(path.join(dir, 'PID'), String(process.pid));
  return other;
}
/** @param {string} dir */
export const unlock = (dir) => rmSync(path.join(dir, 'PID'), { force: true });

/** 重新整理遊戲網頁：按瀏覽器的鈕；不是專用瀏覽器（hwnd 給 0）就不按、回 false @param {Pick<import('../platform/windows/screen.js').Screen, 'click'>} screen @param {string} title @param {() => number} hwnd */
export const reloader = (screen, title, hwnd) => async () => {
  const h = hwnd();
  if (!h) return false;
  await screen.click(h, RELOAD.x, RELOAD.y, title);
  return true;
};

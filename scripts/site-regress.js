#!/usr/bin/env node
// @ts-check
/**
 * 辨識回歸：每個網站的 sites/<id>/regress.json，截圖走轉接層的 read()，跟主控實際用的是同一條路。
 *   node scripts/site-regress.js --site godcome        全部跑一次，有一筆不對就 exit 1
 * npm test 也跑同一套（test/sites/）。
 *
 * 一筆案例：{ name, file, at:[x,y], as?, swap?, shift?, gray?, hue?, expect }
 *   file、at  regress/ 裡的裁切圖，貼回整個視窗的哪裡
 *   as        裁切後看不出是哪種畫面時自己給（例如 "table"）
 *   swap      讀之前把兩塊一樣大的地方對調：[[x,y], [x,y], [w,h]]（按鈕換位置時還要按對）
 *   shift     [右, 下]：整張往旁邊移幾個像素再讀（按鈕稍微換位置時還要認得到）
 *   gray      轉成灰階再讀（驗證不靠顏色的認法）
 *   hue       整張換色相幾度再讀（網站把按鈕換顏色；白字、灰鈕不會變）
 *   expect    要讀到什麼；欄位見 SHOW，牌用空白隔開、副露的組用 | 隔開；四家依座位 0～3，其中 null＝這家不檢查、"讀不到"＝要老實回報讀不到
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { loadPng, placeAt } from '../platform/png.js';
import { SURE, litButton, tableFor, tablesOf } from '../src/live/table-state.js';

/** @typedef {import('../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../src/live/table-state.js').Field} Field */
/** @typedef {import('../src/live/table-state.js').SiteAdapter} SiteAdapter */
/** @typedef {{name:string, file:string, at:[number, number], as?:'table', swap?:[number[], number[], number[]], shift?:[number, number], gray?:boolean, hue?:number, expect:Record<string, any>}} Case */

const NEAR = 15;
const wind = (/** @type {number|null|undefined} */ w) => (w == null ? null : '東南西北'[w]);
const row = (/** @type {{value:string[]|null}|undefined} */ r) => r?.value?.join(' ') ?? null;
const ACTIONS = /** @type {const} */ (['chow', 'pong', 'kong', 'ready', 'win', 'abort']);

/** 欄位：要讀什麼、把狀態寫成好比對的樣子 @type {Record<string, [Field[], (s:TableState) => any]>} */
const SHOW = {
  screen: [[], (s) => s.screen],
  hand: [['hand'], (s) => row(s.hand)],
  drawn: [['hand'], (s) => s.drawn?.value ?? null],
  prompt: [['buttons'], (s) => s.prompt?.value ?? null],
  lit: [['buttons'], (s) => ACTIONS.filter((a) => litButton(s, a, SURE)).join(',')],
  /** 報聽鈕已經按下去 */
  pressed: [['buttons'], (s) => (s.buttons ?? []).some((b) => b.action === 'ready' && b.pressed === true)],
  /** 按下去了、在等別家決定的鈕 */
  held: [['buttons'], (s) => ACTIONS.filter((a) => (s.buttons ?? []).some((b) => b.action === a && !b.lit && b.pressed === true)).join(',')],
  /** 靠字認出來的胡鈕（自摸、胡） */
  byText: [['hand', 'buttons'], (s) => (s.buttons ?? []).some((b) => b.action === 'win' && b.byText === true)],
  /** 胡鈕是胡專用的顏色 */
  byColor: [['hand', 'buttons'], (s) => (s.buttons ?? []).some((b) => b.action === 'win' && b.lit && b.byColor === true)],
  melds: [['melds0', 'melds1', 'melds2', 'melds3'], (s) => [0, 1, 2, 3].map((i) => s.melds?.[i]?.value?.map((m) => m.tiles.join(' ')).join('|') ?? null)],
  rivers: [['rivers'], (s) => [0, 1, 2, 3].map((i) => row(s.rivers?.[i]))],
  /** 四家的牌河最後面有幾格被蓋住、看不出有沒有牌 */
  riverCut: [['rivers'], (s) => s.riverCut ?? null],
  flowers: [['flowers'], (s) => [0, 1, 2, 3].map((i) => row(s.flowers?.[i]))],
  /** 剛打出的牌：[座位, 牌]，沒有是 false */
  lastDiscard: [['lastDiscard'], (s) => { const d = s.lastDiscard?.value; return d ? [d.seat, d.tile] : d ?? null; }],
  wall: [['wall'], (s) => s.wall?.value ?? null],
  roundWind: [['roundWind'], (s) => wind(s.roundWind?.value)],
  seatWind: [['seatWind'], (s) => wind(s.seatWind?.value)],
  /** [座位, 連幾] */
  dealer: [['dealer'], (s) => (s.dealer?.value ? [s.dealer.value.seat, s.dealer.value.streak] : null)],
  ready: [['ready'], (s) => s.ready?.map((r) => r.value) ?? null],
  stakes: [['stakes'], (s) => (s.stakes?.value ? [s.stakes.value.base, s.stakes.value.perTai] : null)],
  coins: [['coins'], (s) => s.coins?.value ?? null],
  /** 吃法選擇框的 x */
  tables: [['buttons'], (s) => tablesOf(s).map((t) => `${t.stakes.base}/${t.stakes.perTai}`).join(' ')],
  /** 選桌清單每一列打幾圈（讀不出來是「?」） */
  rounds: [['buttons'], (s) => tablesOf(s).map((t) => t.rounds ?? '?').join(' ')],
  biggest: [['buttons'], (s) => { const t = tableFor(tablesOf(s), 'max'); return t && [`${t.stakes.base}/${t.stakes.perTai}`, t.x, t.y]; }],
  choices: [['choices'], (s) => s.choices?.value?.map((c) => c.x) ?? null],
  /** 日麻：寶牌指示牌、四家點數、[本場, 立直棒]、第幾局、四家第幾張是橫放的、手牌裡不能打的、副露 [拿來的排第幾, 跟誰拿的] */
  dora: [['dora'], (s) => row(s.dora)],
  points: [['points'], (s) => s.points?.value ?? null],
  sticks: [['honba', 'deposits'], (s) => [s.honba?.value ?? null, s.deposits?.value ?? null]],
  roundHand: [['roundWind'], (s) => s.roundHand?.value ?? null],
  riverSide: [['rivers'], (s) => s.riverSide?.map((n) => n ?? -1) ?? null],
  banned: [['hand', 'buttons'], (s) => row(s.banned)],
  called: [['melds0', 'melds1', 'melds2', 'melds3'], (s) => [0, 1, 2, 3].map((i) => s.melds?.[i]?.value?.map((m) => `${m.called ?? '-'}${m.from ?? '-'}`).join(' ') ?? null)],
  litTiles: [['litTiles'], (s) => s.litTiles?.value?.map(Number).join('') ?? null],
};
/** 照案例的寫法把狀態寫出來（做新案例用） @param {TableState} s @param {string[]} keys */
export const show = (s, keys) => Object.fromEntries(keys.map((k) => [k, SHOW[k][1](s)]));
/** click：{動作: [x,y] 或 null}——該按的地方（差 NEAR 像素以內）；avoid：[[x,y], …]——一定要在付費鈕的範圍裡 */
const CLICK = 'click', AVOID = 'avoid';
/** 付費鈕的範圍有沒有蓋到這一點（跟主控的「付費鈕一律不按」同一種算法） @param {import('../src/live/table-state.js').Button} b @param {number} x @param {number} y */
const covers = (b, x, y) => b.size != null && Math.abs(x - b.x) <= b.size.w / 2 && Math.abs(y - b.y) <= b.size.h / 2;

/** 換色相：繞著灰色軸轉幾度（白、灰、黑不變） @param {Uint8Array|Uint8ClampedArray} d @param {number} degrees */
function turnHue(d, degrees) {
  const a = (degrees * Math.PI) / 180, c = Math.cos(a), k = (1 - c) / 3, q = Math.sin(a) / Math.sqrt(3), byte = (/** @type {number} */ v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [d[i], d[i + 1], d[i + 2]];
    d[i] = byte((c + k) * r + (k - q) * g + (k + q) * b);
    d[i + 1] = byte((k + q) * r + (c + k) * g + (k - q) * b);
    d[i + 2] = byte((k - q) * r + (k + q) * g + (c + k) * b);
  }
}

/** @param {string} site */
export const casesOf = (site) => /** @type {Case[]} */ (JSON.parse(readFileSync(new URL(`../sites/${site}/regress.json`, import.meta.url), 'utf8')));
/** 裁切圖貼回整個視窗；網站沒寫視窗大小（畫面跟著視窗縮放）時，圖就是整個視窗 @param {string} site @param {Case} c @param {{width?:number, height?:number}} frame */
export function imageOf(site, c, frame) {
  const shot = loadPng(new URL(`../sites/${site}/regress/${c.file}`, import.meta.url)), { width = shot.width, height = shot.height } = frame, [right, down] = c.shift ?? [0, 0];
  const im = placeAt(shot, [c.at[0] + right, c.at[1] + down], width, height), d = im.data;
  if (c.swap) {
    const [[ax, ay], [bx, by], [w, h]] = c.swap;
    for (let y = 0; y < h; y++) {
      const a = 4 * ((ay + y) * width + ax), b = 4 * ((by + y) * width + bx), row = d.slice(a, a + 4 * w);
      d.copyWithin(a, b, b + 4 * w);
      d.set(row, b);
    }
  }
  if (c.gray) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.round((d[i] + d[i + 1] + d[i + 2]) / 3);
  if (c.hue) turnHue(d, c.hue);
  return im;
}

const equal = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(a) === JSON.stringify(b);
const UNREAD = '讀不到';
const same = (/** @type {any} */ got, /** @type {any} */ want) => (Array.isArray(want) && want.length === 4 && Array.isArray(got) ? want.every((w, i) => w === null || equal(got[i], w === UNREAD ? null : w)) : equal(got, want));

/**
 * 一筆案例哪裡不對（空的＝通過）
 * @param {{adapter:SiteAdapter, asTable:SiteAdapter}} adapters asTable：不看畫面判斷、一律當牌桌的轉接層
 * @param {string} site @param {Case} c @returns {Promise<string[]>}
 */
export async function check({ adapter, asTable }, site, c) {
  const a = c.as === 'table' ? asTable : adapter, keys = Object.keys(c.expect);
  const unknown = keys.filter((k) => k !== CLICK && k !== AVOID && !SHOW[k]);
  if (unknown.length || !keys.length) return [`看不懂的欄位 ${unknown.join('、') || '（沒有要檢查的）'}`];
  const want = [...new Set(keys.flatMap((k) => (k === CLICK || k === AVOID ? /** @type {Field[]} */ (['buttons']) : SHOW[k][0])))];
  const state = await a.read(imageOf(site, c, adapter.window), want), errs = [];
  // 不管案例要檢查什麼：付費鈕一定要有大小，而且不能蓋到關閉鈕（蓋到的話主控就關不掉）
  const pay = (state.buttons ?? []).filter((b) => b.action === 'buy'), close = litButton(state, 'close');
  if (pay.some((b) => !b.size)) errs.push('付費鈕沒有大小');
  if (close && pay.some((b) => covers(b, close.x, close.y))) errs.push('付費鈕的範圍蓋到關閉鈕');
  for (const k of keys) {
    if (k === AVOID) {
      for (const [x, y] of c.expect.avoid) if (!pay.some((b) => covers(b, x, y))) errs.push(`付費鈕 ${JSON.stringify(pay.map((b) => [b.x, b.y, b.size]))} 沒有包含 ${x},${y}`);
      continue;
    }
    if (k === CLICK) {
      for (const [action, at] of Object.entries(c.expect.click)) {
        // 選桌頁有好幾桌：這裡檢查的是網站設定的那一種底台
        const b = action === 'pickTable' && state.screen === 'pick' ? tableFor(tablesOf(state), /** @type {any} */ (adapter.rules)) : litButton(state, /** @type {any} */ (action));
        if (at ? !b || Math.abs(b.x - at[0]) >= NEAR || Math.abs(b.y - at[1]) >= NEAR : b) errs.push(`${action} 鈕 ${b ? `${b.x},${b.y}` : '沒有'} ≠ ${at ?? '沒有'}`);
      }
      continue;
    }
    const got = SHOW[k][1](state);
    if (!same(got, c.expect[k])) errs.push(`${k} ${JSON.stringify(got)} ≠ ${JSON.stringify(c.expect[k])}`);
  }
  return errs;
}

/** 測試用的兩個轉接層（不開背景執行緒） @param {string} site @param {string|null} [cacheDir] */
export async function openAdapters(site, cacheDir = null) {
  const { createAdapter } = await import(new URL(`../sites/${site}/index.js`, import.meta.url).href);
  return { adapter: await createAdapter({ cacheDir, threads: false }), asTable: await createAdapter({ cacheDir, threads: false, isTable: () => true }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = process.argv[process.argv.indexOf('--site') + 1];
  if (!process.argv.includes('--site') || !site) { console.error('用法：node scripts/site-regress.js --site godcome|sandbox|riichisandbox'); process.exit(1); }
  const adapters = await openAdapters(site, process.env.MAJ_DATA ? `${process.env.MAJ_DATA}/cache` : null), cases = casesOf(site);
  let bad = 0;
  for (const c of cases) {
    const t = performance.now(), errs = await check(adapters, site, c);
    if (errs.length) bad++;
    console.log(`${errs.length ? '✖' : '✔'} ${c.name}（${(performance.now() - t).toFixed(0)} 毫秒）${errs.length ? '：' + errs.join('；') : ''}`);
  }
  console.log(`${cases.length - bad}/${cases.length} 通過`);
  process.exit(bad ? 1 : 0);
}

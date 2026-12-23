// @ts-check
/** 測試用：假時鐘、假轉接層。桌面狀態直接給，不用真的截圖。 */
import { createMemory } from '../../src/live/memory.js';
import { seen, sameStakes } from '../../src/live/table-state.js';
import { viewOf } from '../../src/live/view.js';

/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../../src/live/table-state.js').Button} Button */
/** @typedef {import('../../src/live/table-state.js').ButtonAction} ButtonAction */
/** @typedef {import('../../src/live/memory.js').Memory} Memory */

/** "1m 2m E" → ['1m','2m','E'] @param {string} text */
export const tiles = (text) => (text ? text.split(' ') : []);
/** "1m 1m 1m|C C C" → 兩組 @param {string} text */
export const groups = (text) => (text ? text.split('|').map(tiles) : []);

/** 每種鈕放在不同的 x，看點了哪裡就知道按了什麼 @type {Record<string, number>} */
export const X = { chow: 100, pong: 200, kong: 300, ready: 400, win: 500, pass: 600, again: 700, close: 800, pickTable: 900, cancelAuto: 1000, buy: 1100, back: 1200, bigger: 1300 };
/**
 * 亮著的鈕。寫法："win"、"kong?"（不太確定）、"ready*"（已經按下去）、"win~"（靠字形認出來、不太確定）、"win^"（顏色也是胡專用的）、"win^~"（顏色、字形都對）、"chow!"（按過了、變暗，在等別家）
 * @param {string} text 用空白隔開 @returns {Button[]}
 */
export const lit = (text) => tiles(text).map((t) => {
  const action = /** @type {ButtonAction} */ (t.replace(/[?*~!^]+$/, ''));
  return { action, lit: !t.endsWith('!'), x: X[action], y: 50, score: /[?~]$/.test(t) && !t.includes('^') ? 0.5 : 1, ...(t.includes('^') ? { byColor: true } : {}), ...(/[*!]$/.test(t) ? { pressed: true } : {}), ...(t.endsWith('~') ? { byText: true } : {}) };
});

/**
 * 一張牌桌截圖讀到的狀態（文字寫法）；沒寫的欄位就是沒讀到
 * @param {{hand?:string, drawn?:string, buttons?:string, prompt?:'claim'|'turn'|'none', wall?:number|null, coins?:number, melds?:(string|null)[], rivers?:string[], flowers?:string[], badges?:number[],
 *   last?:[number, string]|false, litTiles?:string, choices?:number[], roundWind?:number, seatWind?:number, dealer?:[number, number|null], stakes?:[number, number], at?:number}} o
 * @returns {TableState}
 */
export function table(o = {}) {
  /** @type {TableState} */
  const s = { at: o.at ?? 0, screen: 'table', buttons: lit(o.buttons ?? ''), prompt: seen(o.prompt ?? 'none') };
  if (o.hand !== undefined) { s.hand = seen(tiles(o.hand)); s.drawn = seen(o.drawn ?? ''); }
  if (o.wall !== undefined) s.wall = seen(o.wall);
  if (o.coins !== undefined) s.coins = seen(o.coins);
  if (o.melds) s.melds = o.melds.map((m) => (m == null ? undefined : seen(groups(m).map((t) => /** @type {any} */ ({ type: 'pong', tiles: t })))));
  if (o.rivers) s.rivers = o.rivers.map((r) => seen(tiles(r)));
  if (o.flowers) s.flowers = o.flowers.map((r) => seen(tiles(r)));
  if (o.badges) s.ready = o.badges.map((b) => seen(Boolean(b)));
  if (o.last !== undefined) s.lastDiscard = seen(o.last && { seat: o.last[0], tile: o.last[1], floating: true });
  if (o.litTiles !== undefined) s.litTiles = seen([...o.litTiles].map((c) => c === '1'));
  if (o.choices) s.choices = seen(o.choices.map((x) => ({ x, y: 60 })));
  if (o.roundWind !== undefined) s.roundWind = seen(o.roundWind);
  if (o.seatWind !== undefined) s.seatWind = seen(o.seatWind);
  if (o.dealer) s.dealer = seen({ seat: o.dealer[0], streak: o.dealer[1] });
  if (o.stakes) s.stakes = seen({ base: o.stakes[0], perTai: o.stakes[1] });
  return s;
}

/** 記憶：只寫要改的 @param {Partial<Memory>} [o] @returns {Memory} */
export const memoryOf = (o = {}) => Object.assign(createMemory(), o);
/** 報聽之後的記憶 @param {string} hand @param {string} [own] 自己的副露 @returns {Memory} */
export const readyMemory = (hand, own = '') => memoryOf({ ready: { tiles: tiles(hand), melds: groups(own).length }, own: { read: groups(own), known: [] } });
/** @param {Parameters<typeof table>[0]} o @param {Memory} [memory] @param {number} [now] */
export const view = (o, memory = createMemory(), now = 0) => viewOf(table(o), memory, now);
/** @type {import('../../src/live/policies/index.js').Settings} */
export const SETTINGS = { now: 0, readyWait: 1500, stakes: { base: 100, perTai: 50 }, minCoins: 0 };

/**
 * 會動的假牌桌：主控看到什麼由 look() 決定，點了什麼會記下來並告訴 onClick。
 * @param {{look:(at:number) => TableState, onClick?:(x:number, at:number) => void, enabled?:boolean, poll?:number, stableFrames?:{claim:number, turn:number}}} o
 */
export function fakeTable({ look, onClick, enabled = true, poll = 150, stableFrames = { claim: 1, turn: 2 } }) {
  let now = 1000;
  /** @type {{x:number, at:number}[]} */
  const clicks = [];
  /** @type {import('../../src/live/controller.js').Entry[]} */
  const log = [];
  /** @type {string[]} */
  const shown = [];
  /** 每張截圖要求讀了哪些欄位 @type {string[][]} */
  const asked = [];
  /** 截圖就是那一刻的狀態 @type {WeakMap<object, TableState>} */
  const states = new WeakMap();
  /** 手牌第 i 張（0 起算）在 x＝1000＋10×i，摸牌在 x＝2000 @type {import('../../src/live/table-state.js').SiteAdapter['locate']} */
  const locate = (intent, s) => {
    if (intent.type === 'discard') {
      const i = s.hand?.value?.indexOf(intent.tile) ?? -1, x = s.drawn?.value && (intent.fromDrawn || s.drawn.value === intent.tile) ? 2000 : i >= 0 ? 3000 + 10 * i : -1;
      return x < 0 ? null : [{ x, y: 0 }, { x, y: 0, after: 300 }];
    }
    if (intent.type === 'chow' && intent.choice.of > 1 && s.choices?.value?.length) { const c = s.choices.value[intent.choice.index]; return c ? [c] : null; }
    if (intent.type === 'scroll') return [{ x: 1900, y: 0, wheel: intent.down ? -1 : 1 }];
    if (intent.type === 'pickTable' && s.screen === 'pick') { const t = s.buttons?.find((b) => intent.stakes && sameStakes(b.stakes, intent.stakes)); return t ? [{ x: t.x, y: t.y }] : null; }
    const action = intent.type === 'concealedKong' || intent.type === 'addedKong' ? 'kong' : intent.type, b = s.buttons?.filter((x) => x.action === action && x.lit).sort((a, b) => b.score - a.score)[0];
    return b ? [{ x: b.x, y: b.y }] : null;
  };
  /** @type {import('../../src/live/table-state.js').SiteAdapter} */
  const adapter = {
    id: 'fake', window: { title: '', width: 0, height: 0 }, rules: { base: 100, perTai: 50 },
    defaults: { autoClick: true, timing: { poll, retry: 700, readyWait: 1500, choiceWait: 2000, lobby: 3000 }, stableFrames, minCoins: 0 },
    async read(im, want) {
      const s = /** @type {TableState} */ (states.get(im));
      asked.push([...want]);
      /** @type {any} */
      const out = { at: 0, screen: s.screen };
      const keys = new Set(want.flatMap((f) => (f === 'hand' ? ['hand', 'drawn'] : f === 'buttons' ? ['buttons', 'prompt'] : f.startsWith('melds') ? [] : [f])));
      for (const k of keys) out[k] = /** @type {any} */ (s)[k] ?? (k === 'buttons' ? [] : ['ready', 'rivers', 'flowers'].includes(k) ? [0, 1, 2, 3].map(() => ({ value: null, score: 0 })) : { value: null, score: 0 });
      for (const f of want) if (f.startsWith('melds')) (out.melds ??= [])[Number(f[5])] = s.melds?.[Number(f[5])] ?? { value: null, score: 0 };
      return out;
    },
    locate, close() {},
  };
  /** @type {import('../../src/live/controller.js').Io} */
  const io = {
    async capture() { const im = /** @type {any} */ ({}); states.set(im, look(now)); return im; },
    async click(x) { clicks.push({ x, at: now }); onClick?.(x, now); },
    now: () => now,
    async sleep(ms) { now += ms; },
    enabled: () => enabled,
    record: (e) => { log.push(e); },
    show: (text) => { shown.push(text); },
  };
  return { adapter, io, clicks, log, shown, asked, locate, get now() { return now; }, advance(/** @type {number} */ ms) { now += ms; } };
}
/** 跑到 ms 毫秒後 @param {import('../../src/live/controller.js').Controller} controller @param {ReturnType<typeof fakeTable>} fake @param {number} ms */
export async function runFor(controller, fake, ms) {
  const end = fake.now + ms;
  while (fake.now < end) { await controller.tick(); fake.advance(fake.adapter.defaults.timing.poll); }
}

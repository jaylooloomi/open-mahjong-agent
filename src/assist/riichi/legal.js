// @ts-check
/**
 * 日本麻將：現在能做什麼。能不能胡、立直、喊流局、槓，網站都算好了（鈕亮不亮），這裡只把細節列出來：
 * 能打哪幾張、立直能打哪幾張、怎麼吃。回傳的形狀跟引擎的 requestFor() 一樣。
 */
import { waits } from '../../core/riichi/shape.js';
import { isRedFive } from '../../core/riichi/tiles.js';
import { countsOfIds, kindOf, rankOf } from '../../core/tiles.js';

/** 亮著哪些鈕 @typedef {Partial<Record<'win'|'ready'|'kong'|'abort'|'pong'|'chow', boolean>>} Lit */

/** 吃了之後不能打的牌種（食替） @param {number} k 吃的那張 @param {number} base 順子最小的那張 */
export function swapKinds(k, base) {
  const out = new Set([k]);
  if (k === base && rankOf(k) + 3 <= 9) out.add(k + 3);
  if (k === base + 2 && rankOf(k) - 3 >= 1) out.add(k - 3);
  return out;
}

/** 輪到自己 @param {any} obs @param {Lit} lit @param {ReadonlySet<number>} [banned] 不能打的牌種 */
export function turnRequest(obs, lit, banned = new Set()) {
  const me = obs.seats[0], all = [...me.hand, ...(me.drawn === null ? [] : [me.drawn])], counts = countsOfIds(all), need = 4 - me.melds.length;
  /** @type {any[]} */
  const options = [];
  if (lit.win) options.push({ type: 'tsumo' });
  if (lit.abort) options.push({ type: 'abort' });
  if (lit.kong) {
    for (let k = 0; k < 34; k++) if (counts[k] === 4) options.push({ type: 'concealedKong', kind: k });
    for (const m of me.melds) if (m.type === 'pong' && counts[kindOf(m.tiles[0])]) options.push({ type: 'addedKong', kind: kindOf(m.tiles[0]) });
  }
  const free = all.filter((id) => !banned.has(kindOf(id))), legal = free.length ? free : all;
  for (const id of legal) options.push({ type: 'discard', tile: id });
  if (lit.ready) for (const id of legal) {
    const c = counts.slice();
    c[kindOf(id)]--;
    if (waits(c, need).length) options.push({ type: 'discard', tile: id, ready: true });
  }
  return { kind: 'turn', seat: 0, options, tile: null, fromSeat: null, forbiddenDiscards: all.filter((id) => !legal.includes(id)) };
}

/** 別人打出一張 @param {any} obs @param {number} from @param {number} tile @param {Lit} lit */
export function claimRequest(obs, from, tile, lit) {
  const { hand } = obs.seats[0], counts = countsOfIds(hand), k = kindOf(tile);
  /** @type {any[]} */
  const options = [];
  /** 用掉這幾張、再扣掉不能打的，手上還要有牌能打 @param {number[]} used @param {Set<number>} banned */
  const left = (used, banned) => { const c = [...counts]; for (const x of used) c[x]--; return c.every((n) => n >= 0) && c.some((n, x) => n > 0 && !banned.has(x)); };
  if (lit.win) options.push({ type: 'ron' });
  if (lit.pong && left([k, k], new Set([k]))) options.push({ type: 'pong' });
  if (lit.kong && counts[k] >= 3) options.push({ type: 'kong' });
  if (lit.chow && k < 27) for (const base of [k - 2, k - 1, k]) {
    if (base < 0 || Math.floor(base / 9) !== Math.floor(k / 9) || base % 9 > 6) continue;
    const others = [base, base + 1, base + 2].filter((x) => x !== k);
    if (left(others, swapKinds(k, base))) options.push({ type: 'chow', base });
  }
  return { kind: 'claim', seat: 0, options: [...options, { type: 'pass' }], tile, fromSeat: from, forbiddenDiscards: [] };
}

/** 選吃法的框：由小到大；同一種五赤的、普通的都有時各一框，赤的在前 @param {any[]} options @param {number} tile @param {number[]} hand @returns {{base:number, tiles:[number, number]}[]} */
export function chowBoxes(options, tile, hand) {
  const k = kindOf(tile);
  return options.filter((o) => o.type === 'chow').flatMap(({ base }) => {
    const [a, b] = [base, base + 1, base + 2].filter((x) => x !== k).map((x) => { const have = hand.filter((id) => kindOf(id) === x); return [have.find(isRedFive), have.find((id) => !isRedFive(id))].filter((id) => id !== undefined); });
    return a.flatMap((x) => b.map((y) => ({ base, tiles: /** @type {[number, number]} */ ([x, y]) })));
  });
}

// @ts-check
/** 從看得到的資訊整理場面：剩牌、打牌的先後順序、每個對手有多危險。只用 observe() 給自己的那一份。 */
import { countsOfIds, kindOf } from '../../core/tiles.js';
import { countDora, doraOf, isRedFive } from '../../core/riichi/tiles.js';
import { unseenCounts } from '../../core/unseen.js';
import { OUTSIDE, openLoss, outsideOf, riskTiles, tenpaiRate } from './danger.js';
import { LOSS } from './tables.js';

/**
 * @typedef {{seat:number, riichi:boolean, open:boolean, p:number, loss:number, risk:Float64Array}} Threat  p：聽牌的機率 0..1；risk：放槍率 0..1
 * @typedef {Object} Table
 * @property {number} seat
 * @property {any} me
 * @property {number[]} ids           暗手（含剛摸的）
 * @property {Uint8Array} counts
 * @property {number} need            還要幾組面子
 * @property {number[]} left          每種牌剩幾張看不到（寶牌指示牌已扣掉）
 * @property {number[]} indicators
 * @property {number[]} dora          寶牌的牌種
 * @property {number} roundWind       牌種 27..30
 * @property {number} seatWind
 * @property {number} turns           自己大約還能摸幾次
 * @property {number} turn            現在第幾巡（1 起）
 * @property {number} honba
 * @property {number} deposits
 * @property {number} points          自己的點數
 * @property {number[]} all         四家的點數
 * @property {number} handsLeft       這局之後還有幾局（不算連莊、延長）
 * @property {Threat[]} threats
 */

/**
 * 四家打牌的先後順序。從莊家開始走：被吃碰槓走的下一張由拿走的人打，否則輪到下家。
 * @param {any[]} seats @returns {{seat:number, index:number, tile:number, kind:number}[]}
 */
export function discardOrder(seats) {
  const at = [0, 0, 0, 0], out = [], owner = new Map();
  for (const s of seats) for (const m of s.melds) if (m.claimedTile !== null && m.claimedTile !== undefined) owner.set(m.claimedTile, s.seat);
  let seat = seats.findIndex((s) => s.isDealer);
  while (seat >= 0 && at[seat] < seats[seat].discards.length) {
    const index = at[seat]++, d = seats[seat].discards[index];
    out.push({ seat, index, tile: d.tile, kind: kindOf(d.tile) });
    seat = d.claimed && owner.has(d.tile) ? owner.get(d.tile) : (seat + 1) % 4;
  }
  return out;
}

/** 一個對手對我們有多危險 @param {any} s @param {ReturnType<typeof discardOrder>} order @param {Pick<Table, 'left'|'dora'|'indicators'|'roundWind'>} t @returns {Threat} */
function threatOf(s, order, t) {
  const safe = new Uint8Array(34), n = s.discards.length;
  for (const d of s.discards) safe[kindOf(d.tile)] = 1;
  // 立直後大家打過沒被胡的牌都安全；沒立直的人，他上次打牌之後別人打過的牌，這一巡也不能胡
  const declared = s.discards.findIndex((/** @type {any} */ d) => d.readyDeclared), since = s.ready.declared && declared >= 0 ? declared : n - 1;
  const from = order.findIndex((o) => o.seat === s.seat && o.index === since);
  if (from >= 0) for (let i = from + 1; i < order.length; i++) safe[order[i].kind] = 1;
  const turns = Math.max(1, n), risk = riskTiles({ turns, safe, left: t.left, dora: t.dora, roundWind: t.roundWind, seatWind: 27 + s.wind });
  for (let k = 0; k < 34; k++) risk[k] /= 100;
  const early = new Set();
  for (const d of s.discards.slice(0, Math.min(5, declared < 0 ? n : declared))) if (!d.fromDrawn) for (const k of outsideOf(kindOf(d.tile))) early.add(k);
  for (const k of early) risk[k] *= OUTSIDE;

  const dealer = s.isDealer ? 1.5 : 1;
  if (s.ready.declared) return { seat: s.seat, riichi: true, open: false, p: 1, loss: (s.ready.ippatsu ? LOSS.ippatsu : LOSS.riichi) * dealer, risk };
  const open = s.melds.some((/** @type {any} */ m) => m.kong !== 'concealed');
  if (!open) return { seat: s.seat, riichi: false, open: false, p: tenpaiRate({ melds: s.melds.length, open, discards: n, handCuts: 0 }) / 100, loss: LOSS.silent * dealer, risk };
  // 最後一次副露之後手切幾張：副露當下打的那張不算
  let last = -1;
  for (const m of s.melds) last = Math.max(last, order.findIndex((o) => o.tile === m.claimedTile));
  let first = order.findIndex((o, i) => i > last && o.seat === s.seat);
  first = first < 0 ? n : order[first].index + 1;
  // 看畫面打牌時分不出手切還是摸切（null）：當作一半一半
  const handCuts = Math.round(s.discards.slice(first).reduce((/** @type {number} */ sum, /** @type {any} */ d) => sum + (d.fromDrawn === null ? 0.5 : d.fromDrawn ? 0 : 1), 0));
  const ids = s.melds.flatMap((/** @type {any} */ m) => m.tiles).filter((/** @type {any} */ x) => x !== null), dora = countDora(ids, t.indicators) + ids.filter(isRedFive).length;
  return { seat: s.seat, riichi: false, open: true, p: tenpaiRate({ melds: s.melds.length, open, discards: n, handCuts }) / 100, loss: openLoss(dora) * dealer, risk };
}

/** @param {any} obs @param {number} seat @returns {Table} */
export function readTable(obs, seat) {
  const me = obs.seats[seat], ids = [...me.hand, ...(me.drawn === null ? [] : [me.drawn])], indicators = obs.dora ?? [];
  const left = [...unseenCounts({ ...obs, seats: obs.seats.map((/** @type {any} */ s) => (s.seat === seat ? s : { ...s, hand: null, drawn: null })) }, seat)];
  for (const id of indicators) left[kindOf(id)] = Math.max(0, left[kindOf(id)] - 1);
  const m = obs.match ?? {}, base = { left, indicators, dora: indicators.map((/** @type {number} */ id) => doraOf(kindOf(id))), roundWind: 27 + (m.roundWind ?? 0) };
  const order = discardOrder(obs.seats);
  return {
    ...base, seat, me, ids, counts: countsOfIds(ids), need: 4 - me.melds.length, seatWind: 27 + me.wind, turns: Math.floor(obs.wall.drawable / 4), turn: me.discards.length + 1,
    honba: m.honba ?? 0, deposits: m.deposits ?? 0, points: m.points?.[seat] ?? 25000, all: m.points?.slice() ?? [25000, 25000, 25000, 25000], handsLeft: Math.max(0, ((m.roundsTotal ?? 2) - 1 - (m.roundWind ?? 0)) * 4 + 3 - (m.roundHand ?? 0)), threats: obs.seats.filter((/** @type {any} */ s) => s.seat !== seat).map((/** @type {any} */ s) => threatOf(s, order, base)),
  };
}

// @ts-check
/**
 * 日本麻將的計分：役、符、點數。
 *
 * scoreWin() 把所有拆法、胡的那張放在哪一組都試過，取點數最高的一種；沒有役回傳 null（不能胡）。
 */
import { decompositions } from '../analysis.js';
import { countsOfIds, kindOf } from '../tiles.js';
import { isSevenPairs, isThirteenOrphans } from './shape.js';
import { countDora, isRedFive, isYaochu } from './tiles.js';

/**
 * @typedef {Object} WinInput
 * @property {import('./rules.js').RiichiRules} rules
 * @property {number[]} concealed   暗手的牌 id（含胡的那張）
 * @property {number} winTile       胡的那張 id
 * @property {{type:'chow'|'pong'|'kong', kong:'exposed'|'concealed'|'added'|null, tiles:number[]}[]} [melds]
 * @property {boolean} tsumo        自摸
 * @property {number} seatWind      自風 0 東..3 北（0 就是莊家）
 * @property {number} roundWind     場風
 * @property {0|1|2} [riichi]       1 立直、2 兩立直
 * @property {boolean} [ippatsu]
 * @property {boolean} [rinshan]    嶺上開花
 * @property {boolean} [robKong]    搶槓
 * @property {boolean} [lastTile]   海底、河底
 * @property {'heavenly'|'earthly'|null} [opening]
 * @property {number[]} [dora]      寶牌指示牌 id
 * @property {number[]} [ura]       裏寶牌指示牌 id（沒立直就不算）
 *
 * @typedef {{name:string, tai:number, yakuman?:number, dora?:boolean}} YakuItem  tai：翻數（役滿記 13 × 倍數）
 * @typedef {{items:YakuItem[], han:number, fu:number, yakuman:number, base:number, limit:string}} Score
 *
 * @typedef {{type:'sequence'|'triplet', kind:number, kong:boolean, open:boolean}} Part  open：副露；胡別人的牌湊成的刻子也算明刻
 */

const DRAGONS = [31, 32, 33], DRAGON_NAMES = ['中', '發', '白'], WINDS = ['東', '南', '西', '北'];
const GREENS = new Set([19, 20, 21, 23, 25, 32]);

const LIMITS = Object.freeze({ mangan: 2000, haneman: 3000, baiman: 4000, sanbaiman: 6000, yakuman: 8000 });

/** 翻、符 → 基本點 @param {number} han @param {number} fu @param {{countedYakuman?:boolean, roundUpMangan?:boolean}} [rules] */
export function basePoints(han, fu, { countedYakuman = true, roundUpMangan = false } = {}) {
  if (han >= 13) return countedYakuman ? { base: LIMITS.yakuman, limit: '累計役滿' } : { base: LIMITS.sanbaiman, limit: '三倍滿' };
  if (han >= 11) return { base: LIMITS.sanbaiman, limit: '三倍滿' };
  if (han >= 8) return { base: LIMITS.baiman, limit: '倍滿' };
  if (han >= 6) return { base: LIMITS.haneman, limit: '跳滿' };
  const base = fu * 2 ** (han + 2);
  if (han >= 5 || base >= LIMITS.mangan || (roundUpMangan && base === 1920)) return { base: LIMITS.mangan, limit: '滿貫' };
  return { base, limit: '' };
}

const up100 = (/** @type {number} */ n) => Math.ceil(n / 100) * 100;

/**
 * 付款明細（不含場上的立直棒）。
 * @param {{base:number, winner:number, loser:number|null, dealer:number, honba?:number, liable?:{seat:number, base:number}|null}} o
 *   liable：包牌的人與他要負責的那部分基本點
 * @returns {{from:number, to:number, amount:number}[]}
 */
export function payments({ base, winner, loser, dealer, honba = 0, liable = null }) {
  const rate = winner === dealer ? 6 : 4;
  /** @type {number[]} */
  const pay = [0, 0, 0, 0];
  if (liable) {
    const rest = base - liable.base, whole = up100(liable.base * rate);
    if (loser === null) pay[liable.seat] += whole;
    else { pay[loser] += whole / 2; pay[liable.seat] += whole / 2; }
    if (rest > 0) for (const p of payments({ base: rest, winner, loser, dealer })) pay[p.from] += p.amount;
    pay[liable.seat] += 300 * honba;
  } else if (loser !== null) pay[loser] = up100(base * rate) + 300 * honba;
  else for (let s = 0; s < 4; s++) if (s !== winner) pay[s] = up100(base * (winner === dealer || s === dealer ? 2 : 1)) + 100 * honba;
  return pay.map((amount, from) => ({ from, to: winner, amount })).filter((p) => p.amount > 0);
}

/** @param {WinInput} o @returns {Score|null} */
export function scoreWin(o) {
  const { rules, winTile, tsumo } = o, melds = o.melds ?? [], counts = countsOfIds(o.concealed), win = kindOf(winTile);
  const closed = melds.every((m) => m.kong === 'concealed'), all = [...o.concealed, ...melds.flatMap((m) => m.tiles)], kinds = all.map(kindOf);
  /** @type {Part[]} */
  const fixed = melds.map((m) => ({ type: m.type === 'chow' ? 'sequence' : 'triplet', kind: Math.min(...m.tiles.map(kindOf)), kong: m.type === 'kong', open: m.kong !== 'concealed' }));

  // 跟牌型無關的役
  /** @type {YakuItem[]} */
  const common = [];
  const add = (/** @type {YakuItem[]} */ list, /** @type {string} */ name, /** @type {number} */ tai) => { list.push({ name, tai }); };
  if (o.riichi === 2) add(common, '兩立直', 2); else if (o.riichi) add(common, '立直', 1);
  if (o.riichi && o.ippatsu && rules.ippatsu) add(common, '一發', 1);
  if (closed && tsumo) add(common, '門前清自摸和', 1);
  if (o.rinshan) add(common, '嶺上開花', 1);
  if (o.robKong) add(common, '搶槓', 1);
  if (o.lastTile && !o.rinshan) add(common, tsumo ? '海底摸月' : '河底撈魚', 1);
  if (kinds.every((k) => !isYaochu(k)) && (closed || rules.openTanyao)) add(common, '斷么九', 1);
  const suits = new Set(kinds.filter((k) => k < 27).map((k) => (k / 9) | 0)), honors = kinds.some((k) => k >= 27);
  if (suits.size === 1) add(common, honors ? '混一色' : '清一色', (honors ? 3 : 6) - (closed ? 0 : 1));
  if (honors && suits.size && kinds.every(isYaochu)) add(common, '混老頭', 2);

  /** @type {YakuItem[]} */
  const opening = [];
  const top = (/** @type {YakuItem[]} */ list, /** @type {string} */ name, double = false) => { const n = double && rules.doubleYakuman ? 2 : 1; list.push({ name, tai: 13 * n, yakuman: n }); };
  if (o.opening === 'heavenly') top(opening, '天和');
  if (o.opening === 'earthly') top(opening, '地和');
  if (!suits.size) top(opening, '字一色');
  if (!honors && kinds.every(isYaochu)) top(opening, '清老頭');
  if (kinds.every((k) => GREENS.has(k))) top(opening, '綠一色');

  /** @type {YakuItem[]} */
  const bonus = [];
  const dora = countDora(all, o.dora ?? []), red = rules.redFives ? all.filter(isRedFive).length : 0, ura = o.riichi && rules.ura ? countDora(all, o.ura ?? []) : 0;
  if (dora) bonus.push({ name: '寶牌', tai: dora, dora: true });
  if (red) bonus.push({ name: '赤寶牌', tai: red, dora: true });
  if (ura) bonus.push({ name: '裏寶牌', tai: ura, dora: true });

  /** @type {Score|null} */
  let best = null;
  const consider = (/** @type {YakuItem[]} */ yaku, /** @type {YakuItem[]} */ tops, /** @type {number} */ fu) => {
    /** @type {Score} */
    let score;
    if (tops.length) {
      const yakuman = tops.reduce((n, i) => n + (i.yakuman ?? 0), 0);
      score = { items: tops, han: 13 * yakuman, fu, yakuman, base: LIMITS.yakuman * yakuman, limit: ['役滿', '兩倍役滿', '三倍役滿', '四倍役滿', '五倍役滿', '六倍役滿'][yakuman - 1] ?? `${yakuman} 倍役滿` };
    } else {
      if (!yaku.length) return;
      const items = [...yaku, ...bonus], han = items.reduce((n, i) => n + i.tai, 0);
      score = { items, han, fu, yakuman: 0, ...basePoints(han, fu, rules) };
    }
    // 點數一樣時：真的役滿優先於累計役滿，再看翻數、符數
    const rank = (/** @type {Score} */ x) => [x.base, x.yakuman, x.han, x.fu];
    const [now, old] = [rank(score), best ? rank(best) : []], at = now.findIndex((v, i) => v !== old[i]);
    if (!best || (at >= 0 && now[at] > old[at])) best = score;
  };

  if (closed && !melds.length && isThirteenOrphans(counts)) { const tops = opening.filter((i) => i.name !== '清老頭'); top(tops, counts[win] === 2 ? '國士無雙十三面' : '國士無雙', counts[win] === 2); consider([], tops, 25); return best; }
  if (closed && !melds.length && isSevenPairs(counts)) consider([...common, { name: '七對子', tai: 2 }], opening, 25);

  const need = 4 - melds.length;
  for (const dec of decompositions(counts, need)) {
    // 胡的那張可能算在好幾組裡，每一種都試；−1 = 將
    const spots = dec.sets.flatMap((s, i) => ((s.type === 'triplet' ? win === s.kind : win >= s.kind && win <= s.kind + 2) ? [i] : []));
    if (dec.pair === win) spots.push(-1);
    for (const at of spots) {
      /** @type {Part[]} */
      const parts = [...fixed, ...dec.sets.map((s, i) => ({ ...s, kong: false, open: i === at && !tsumo && s.type === 'triplet' }))];
      const winSet = at < 0 ? null : dec.sets[at];
      consider(...judge({ o, parts, pair: dec.pair, winSet, win, closed, counts, common, opening, top }));
    }
  }
  return best;
}

/**
 * 一種拆法的役與符。
 * @param {{o:WinInput, parts:Part[], pair:number, winSet:{type:string, kind:number}|null, win:number, closed:boolean, counts:Uint8Array, common:YakuItem[], opening:YakuItem[], top:(list:YakuItem[], name:string, double?:boolean)=>void}} a
 * @returns {[YakuItem[], YakuItem[], number]}
 */
function judge({ o, parts, pair, winSet, win, closed, counts, common, opening, top }) {
  const { rules, tsumo } = o, runs = parts.filter((p) => p.type === 'sequence'), sets = parts.filter((p) => p.type === 'triplet');
  const setKinds = new Set(sets.map((p) => p.kind)), hidden = sets.filter((p) => !p.open).length, kongs = sets.filter((p) => p.kong).length;
  const seat = 27 + o.seatWind, round = 27 + o.roundWind;

  // 符
  const pairFu = (pair >= 31 ? 2 : 0) + (pair === seat ? 2 : 0) + (pair === round ? 2 : 0);
  const waitFu = !winSet ? 2 : winSet.type === 'triplet' ? 0 : win === winSet.kind + 1 || (winSet.kind % 9 === 0 && win === winSet.kind + 2) || (winSet.kind % 9 === 6 && win === winSet.kind) ? 2 : 0;
  const setFu = sets.reduce((n, p) => n + 2 * (p.open ? 1 : 2) * (isYaochu(p.kind) ? 2 : 1) * (p.kong ? 4 : 1), 0);
  const plain = pairFu + waitFu + setFu === 0, pinfu = plain && closed;
  let fu = pinfu ? (tsumo ? 20 : 30) : Math.ceil((20 + (closed && !tsumo ? 10 : 0) + (tsumo ? 2 : 0) + pairFu + waitFu + setFu) / 10) * 10;
  if (!closed && fu === 20) fu = 30; // 吃碰過的平和型：最少三十符

  // 役滿
  const tops = opening.slice();
  if (hidden === 4) top(tops, winSet ? '四暗刻' : '四暗刻單騎', !winSet);
  const dragons = DRAGONS.filter((k) => setKinds.has(k)).length, winds = [27, 28, 29, 30].filter((k) => setKinds.has(k)).length;
  if (dragons === 3) top(tops, '大三元');
  if (winds === 4) top(tops, '大四喜', true);
  if (winds === 3 && pair >= 27 && pair <= 30) top(tops, '小四喜');
  if (kongs === 4) top(tops, '四槓子');
  if (closed && !kongs) {
    const base = pair < 27 ? 9 * ((pair / 9) | 0) : -1;
    if (base >= 0 && [0, 1, 2, 3, 4, 5, 6, 7, 8].every((r) => counts[base + r] >= (r === 0 || r === 8 ? 3 : 1)) && counts.reduce((a, b) => a + b, 0) === 14 && counts.slice(base, base + 9).reduce((a, b) => a + b, 0) === 14) {
      const pure = counts[win] === (win % 9 === 0 || win % 9 === 8 ? 4 : 2);
      top(tops, pure ? '純正九蓮寶燈' : '九蓮寶燈', pure);
    }
  }

  // 一般的役
  const yaku = common.slice(), add = (/** @type {string} */ name, /** @type {number} */ tai) => { yaku.push({ name, tai }); };
  if (pinfu) add('平和', 1);
  if (closed) {
    const seen = new Map();
    for (const r of runs) seen.set(r.kind, (seen.get(r.kind) ?? 0) + 1);
    const twins = [...seen.values()].reduce((n, c) => n + (c >> 1), 0);
    if (twins === 2) add('二盃口', 3); else if (twins === 1) add('一盃口', 1);
  }
  if (setKinds.has(seat)) add(`自風 ${WINDS[o.seatWind]}`, 1);
  if (setKinds.has(round)) add(`場風 ${WINDS[o.roundWind]}`, 1);
  DRAGONS.forEach((k, i) => { if (setKinds.has(k)) add(`役牌 ${DRAGON_NAMES[i]}`, 1); });
  const runKinds = new Set(runs.map((r) => r.kind)), open = closed ? 0 : 1;
  if ([0, 1, 2, 3, 4, 5, 6].some((r) => [0, 9, 18].every((s) => runKinds.has(s + r)))) add('三色同順', 2 - open);
  if ([0, 9, 18].some((s) => [0, 3, 6].every((r) => runKinds.has(s + r)))) add('一氣通貫', 2 - open);
  if ([0, 1, 2, 3, 4, 5, 6, 7, 8].some((r) => [0, 9, 18].every((s) => setKinds.has(s + r)))) add('三色同刻', 2);
  if (sets.length === 4) add('對對和', 2);
  if (hidden === 3) add('三暗刻', 2);
  if (kongs === 3) add('三槓子', 2);
  if (dragons === 2 && pair >= 31) add('小三元', 2);
  if (runs.length && isYaochu(pair) && sets.every((p) => isYaochu(p.kind)) && runs.every((r) => r.kind % 9 === 0 || r.kind % 9 === 6)) {
    if (pair >= 27 || sets.some((p) => p.kind >= 27)) add('混全帶么九', 2 - open); else add('純全帶么九', 3 - open);
  }
  return [yaku, tops, fu];
}

// @ts-check
/** 這張截圖＋記憶 → 做決定用的牌面：畫面讀不全的手牌用記憶補（只補這次的判斷，不改記憶）。 */
import { afterClaimHand } from './policies/g10-after-claim.js';
import { MISSING, seen } from './table-state.js';
import { wholeHand } from './memory.js';
import { promptOf } from './phase.js';

/** @typedef {import('./table-state.js').TableState} TableState */
/** @typedef {import('./memory.js').Memory} Memory */

/**
 * @typedef {Object} View
 * @property {TableState} state          補好手牌的畫面（轉接層照這個找位置）
 * @property {string[]|null} hand        不含摸牌；讀不到 null
 * @property {string} drawn              剛摸的牌；沒有 ''、看不出是哪張 '?'
 * @property {number|null} melds         自己有幾組副露（由手牌張數推）；算不出來 null
 * @property {boolean} whole             手牌張數對、每張都認得出
 * @property {string[][]} own            自己的副露（看不清的補 ['?','?','?']）
 * @property {'claim'|'turn'|'none'} prompt
 * @property {'screen'|'memory'|'rest'|'ready'} source  手牌從哪來
 */

/** 記得的這組是不是就是讀到的那組（碰後來變成槓也算同一組） @param {string[]} a @param {string[]} b */
const sameGroup = (a, b) => a.join() === b.join() || (a[0] === a[1] && b[0] === b[1] && a[0] === b[0]);
/** 自己的副露：畫面讀不全（剛吃碰完、牌還在動）就用記得的補；沒有副露時是空的 @param {Memory['own']} own @param {number} n 應該有幾組 @param {string[][]} [once] 最近一次讀到的，還沒讀到第二次：組數剛好才用（中途重開，總比不知道好） */
export function ownMelds({ read, known }, n, once = []) {
  if (n <= 0) return [];
  // 整組都是牌背（自己的暗槓）看不到是哪張：當作沒讀到，用記得的補
  const clear = (/** @type {string[][]} */ gs) => gs.slice(0, n).filter((g) => !g.includes('?') && !g.every((x) => x === 'back'));
  const ok = clear(read), again = once.length === n ? clear(once) : [];
  const out = ok.length >= n ? ok : known.length >= n ? known.slice(0, n) : again.length === n ? again : [...ok, ...known.filter((g) => !ok.some((x) => sameGroup(x, g))).slice(-(n - ok.length))];
  while (out.length < n) out.push(['?', '?', '?']);
  return out;
}

/** 記得的手牌還能用：看過摸牌、還不知道打了哪張時就過期了 @param {Memory} memory */
export const fresh = (memory) => memory.tiles != null && !memory.turn;

/** @param {TableState} state @param {Memory} memory @param {number} now @returns {View} */
export function viewOf(state, memory, now) {
  const prompt = promptOf(state), read = state.hand?.value ?? null;
  /** 由張數推自己有幾組副露 */
  const { size } = memory, meldsBy = (/** @type {string[]} */ tiles) => (size - tiles.length) / 3;
  let hand = read, drawn = state.drawn?.value ?? '';
  /** @type {View['source']} */
  let source = 'screen';
  if (memory.ready) {
    // 報聽後手牌變暗、鎖住，常讀不全：手牌固定，用宣告時記下的
    if (memory.ready.tiles) { hand = memory.ready.tiles; source = 'ready'; }
  } else if (prompt === 'claim' && memory.tiles && (fresh(memory) || (!memory.turn?.tiles.length && !wholeHand(read)))) {
    // 等你決定要不要吃碰時牌會變暗、亮起的會抬高：不重讀，用上次打完牌的手牌（剛輪過自己、那次又沒讀全：先看畫面，讀不全才用）
    hand = memory.tiles; drawn = ''; source = 'memory';
  } else {
    const rest = prompt === 'claim' ? null : afterClaimHand(read, drawn, memory.claim, now);
    if (rest) { ({ hand, drawn } = rest); source = 'rest'; } else if (drawn) {
      const kept = wholeHand(memory.tiles) ? memory.tiles : memory.turn?.drawn === drawn && wholeHand(memory.turn.tiles) ? memory.turn.tiles : null;
      // 讀到的比記得的少：多半是牌變暗、只讀到右邊一截；自己的副露也讀到多了那幾組，就是真的少了（使用者自己吃碰槓）
      const less = (/** @type {string[]} */ a, /** @type {string[]} */ b) => a.length < b.length && !(memory.own.read.length > meldsBy(b) && memory.own.read.length === meldsBy(a));
      if (kept && (!read || !wholeHand(read) || less(read, kept))) { hand = kept; source = 'memory'; }
    }
  }
  const n = hand?.length ?? 0, melds = memory.ready ? memory.ready.melds : !hand ? null : (size - n) % 3 === 0 ? (size - n) / 3 : !drawn && (size + 1 - n) % 3 === 0 ? (size + 1 - n) / 3 : null;
  // 等吃碰時牌會變暗，剛好少讀 3、6、9 張也像完整的：組數要跟自己的副露對得上
  const fits = source !== 'screen' || prompt !== 'claim' || memory.ready != null || [memory.own.read, memory.own.known, memory.meldsOnce[0]].some((gs) => gs.length === melds);
  return {
    state: { ...state, hand: hand ? seen(hand) : MISSING, drawn: seen(drawn) },
    hand, drawn, melds, whole: hand != null && melds != null && fits && !hand.includes('?') && (n === size - 3 * melds || (!drawn && prompt !== 'claim' && n === size + 1 - 3 * melds)), own: ownMelds(memory.own, melds ?? 0, memory.meldsOnce[0]), prompt, source,
  };
}

/** 畫面上一直在變的部分不算，只比會影響判斷的：連續幾張一樣才動作 @param {View} v */
export const viewKey = (v) => JSON.stringify([v.state.screen, v.prompt, v.hand, v.drawn, (v.state.buttons ?? []).filter((b) => b.lit).map((b) => [b.action, b.score >= 0.8, b.pressed ?? false, ...(b.stakes ? [b.stakes.base, b.stakes.perTai, b.y] : [])])]);

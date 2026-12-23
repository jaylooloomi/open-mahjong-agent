// @ts-check
/**
 * 跨截圖的記憶。轉接層只回報「這一張截圖看到什麼」，沿用上次、連續兩次才算、副露只增不減都在這裡。
 * 自己的手牌、副露、聽牌手只有在畫面確認動作成功後才改（confirm.js）。
 */
import { stick } from './policies/g09-melds-twice.js';
import { isNewHand } from './policies/g08-new-hand.js';
import { countsOf, sorted, without } from './table-state.js';

/** @typedef {import('./table-state.js').TableState} TableState */
/** @typedef {import('./table-state.js').Meld} Meld */
/** @typedef {import('./table-state.js').Intent} Intent */
/** @typedef {{tiles:string[]|null, melds:number, doubt?:number}} ReadyState  tiles：聽牌手（不知道是 null）；doubt：看不出聽鈕按成了沒，從什麼時候開始等「聽」標記 */
/** @typedef {{kind:'chow'|'pong', claimed:string, tiles:string[], rest:string[]|null, at:number, confirmed:boolean}} Claim  剛吃碰、還沒打牌；rest：扣掉用掉的兩張剩下的手牌 */
/** @typedef {{intent:Intent, step:'ready'|'choice'|'main', tries:number, at:number, since:number, before:{hand:string[], drawn:string, wall:number|null, own:number}, seen:number, key:string, shot?:string, asks?:string[], pressed?:boolean|'maybe'}} Pending  按了、還沒確認：since 第一次按、at 最近一次按、key 按的時候問的是什麼、shot 畫面長怎樣、asks 亮著哪些鈕、pressed 聽鈕按成了沒 */
/** @typedef {{t:string, at:number, hand:number, [key:string]:any}} Event */

/**
 * @typedef {Object} Memory
 * @property {number} hand                       第幾局（從啟動開始數）
 * @property {string[]|null} tiles               打完牌後手上剩的（不含摸牌）
 * @property {{tiles:string[], drawn:string}|null} turn  輪到自己時看到的手牌與摸牌，等畫面確認打了哪張
 * @property {{read:string[][], known:string[][]}} own  自己的副露：最近一次讀到的、確認過自己吃碰槓的
 * @property {string[][][]} melds                別家副露（1～3；0 不用）
 * @property {string[][][]} meldsOnce            上一次讀到的（連續兩次一樣才算）
 * @property {string[][]} rivers
 * @property {string[][]} flowers
 * @property {number[]} fewer                    每家的花上一次讀到幾張
 * @property {boolean[]} badges                  誰報聽了
 * @property {Claim|null} claim
 * @property {ReadyState|null} ready  報聽之後：聽牌手與當時的副露組數
 * @property {Pending|null} pending
 * @property {number|null} wall
 * @property {number} wallUp                     剩餘張數連續幾次比原本多（換局的證據）
 * @property {number} wallDrop                   連續幾次一下子少很多（多半是讀錯，連續兩次才信）
 * @property {number|null} wallOld               換局時看不到剩餘張數（結算面板還蓋著）：上一局最後剩幾張，看到變多再清一次
 * @property {boolean} wallSame                  最近一次讀剩餘張數：讀得到、而且沒變多（還是同一局）
 * @property {number} badgeUp                    自己頭上有「聽」標記、但還不知道自己報聽了，連續幾次
 * @property {number|null} roundWind
 * @property {number|null} seatWind
 * @property {{seat:number, streak:number|null, sure:boolean}|null} dealer
 * @property {import('./table-state.js').Stakes|null} stakes
 * @property {number|null} coins
 * @property {number|null} coinsOnce
 * @property {number|null} winAt                      最近一次按胡
 * @property {Record<string, number>} waits    在等什麼、從什麼時候開始等（等別人時清掉）
 * @property {number|null} closedAt                   最近一次關掉牌桌上的提示面板
 * @property {{tile:string, tiles:string[]}|null} asked  最近一次問要不要吃碰的那張，與當時的手牌
 * @property {string[]|null} waiting             等別人時上一次讀到的手牌（連續兩次一樣才採用）
 */

/** @returns {Memory} */
export function createMemory() {
  return {
    hand: 1, tiles: null, turn: null, own: { read: [], known: [] }, melds: [[], [], [], []], meldsOnce: [[], [], [], []],
    rivers: [[], [], [], []], flowers: [[], [], [], []], fewer: [-1, -1, -1, -1], badges: [false, false, false, false], claim: null, ready: null, pending: null,
    wall: null, wallUp: 0, wallDrop: 0, wallSame: false, wallOld: null, badgeUp: 0, roundWind: null, seatWind: null, dealer: null, stakes: null, coins: null, coinsOnce: null,
    winAt: null, closedAt: null, waits: {}, asked: null, waiting: null,
  };
}

/** 換局：這一局的都清掉；底台、寄幣、圈風、莊家沿用到讀到新的 @param {Memory} m */
export function newHand(m) {
  const { hand, roundWind, seatWind, dealer, stakes, coins, coinsOnce } = m;
  Object.assign(m, createMemory(), { hand: hand + 1, roundWind, seatWind, dealer: dealer && { ...dealer, streak: null }, stakes, coins, coinsOnce });
}

/**
 * 看一張截圖：只更新這次有讀到的。
 * @param {Memory} m @param {TableState} s @param {number} now @returns {Event[]}
 */
export function observe(m, s, now) {
  /** @type {Event[]} */
  const events = [];
  const log = (/** @type {string} */ t, /** @type {object} */ rest) => events.push({ t, at: now, hand: m.hand, ...rest });
  if (s.stakes?.value) m.stakes = s.stakes.value;
  if (s.screen !== 'table') return events;

  // 寄幣：連續兩次讀到同一個新數字才算，避免轉場時讀錯
  const coins = s.coins?.value;
  if (coins != null && coins !== m.coins) {
    if (coins === m.coinsOnce) {
      if (m.coins != null) log('handEnd', { coins: [m.coins, coins], stakes: m.stakes && [m.stakes.base, m.stakes.perTai], ready: m.ready != null, winner: coins > m.coins ? 0 : null, dealtIn: null });
      m.coins = coins;
    }
  }
  if (coins != null) m.coinsOnce = coins;

  const total = (/** @type {string[][]} */ rs) => rs.reduce((n, r) => n + r.length, 0);
  const rivers = s.rivers?.length === 4 && s.rivers.every((r) => r?.value) ? s.rivers.map((r) => /** @type {string[]} */ (r?.value)) : null;
  const wall = s.wall?.value ?? null;
  // 同一張截圖會分兩次讀（後來補讀的沒有剩餘張數）：沿用剛才的判斷
  const last = m.wall ?? m.wallOld;
  if (s.wall !== undefined) m.wallSame = wall != null && last != null && wall <= last;
  if (wall != null) {
    m.wallUp = last != null && wall > last + 2 ? m.wallUp + 1 : 0;
    m.wallDrop = m.wall != null && wall < m.wall - 8 ? m.wallDrop + 1 : 0;
  }
  if (isNewHand({ wallUp: m.wallUp, before: total(m.rivers), now: rivers ? total(rivers) : null, sameHand: m.wallSame })) {
    // 剛才換局時結算面板還蓋著，清掉後又看到上一局的牌河、「聽」標記：看到剩餘張數變多再清一次，還是同一次換局
    const again = m.wallOld != null;
    newHand(m);
    if (again) m.hand--; else log('newHand', { wall });
    m.wall = wall;
    m.wallOld = wall == null ? last : null;
  } else if (wall != null && m.wallUp === 0 && m.wallDrop !== 1) { m.wall = wall; m.wallOld = null; }

  // 牌河只會變長：動作列、放大圈會蓋住，某家變短就沿用上次的
  // 被放大圈蓋住、認不出的格子用之前看到的補
  s.rivers?.forEach((r, i) => { const old = m.rivers[i]; if (r?.value && r.value.length >= old.length) m.rivers[i] = r.value.map((t, k) => (t === '?' ? old[k] ?? '?' : t)); });
  // 花也只會變多：變少多半是被蓋住，連續兩次都比較少才信（之前多認了一張）
  s.flowers?.forEach((f, i) => { if (!f?.value) return; const n = f.value.length; if (n >= m.flowers[i].length || m.fewer[i] === n) m.flowers[i] = f.value; m.fewer[i] = n; });
  s.ready?.forEach((r, i) => { if (r.value != null) m.badges[i] = r.value; });
  if (s.roundWind?.value != null) m.roundWind = s.roundWind.value;
  if (s.seatWind?.value != null) m.seatWind = s.seatWind.value;
  // 莊家：以看到的莊家標記為準；用門風推的只在從沒看過標記時才用（這個網站的門風不一定跟著莊家轉）
  const d = s.dealer;
  if (d?.value && (d.score >= 0.8 || !m.dealer?.sure)) m.dealer = { ...d.value, sure: d.score >= 0.8 };

  s.melds?.forEach((r, seat) => { if (r?.value) seeMelds(m, seat, r.value.map((g) => g.tiles)); });
  if (s.hand?.value) seeHand(m, s);
  return events;
}

/** 讀到某家的副露 @param {Memory} m @param {number} seat @param {string[][]} groups */
export function seeMelds(m, seat, groups) {
  if (seat === 0) { m.own.read = groups; return; }
  m.melds[seat] = stick(m.melds[seat], groups, m.meldsOnce[seat]);
  m.meldsOnce[seat] = groups;
}

/** 手牌張數對不對（不含摸牌：16、13、10…）、有沒有認不出的 @param {string[]|null|undefined} tiles */
export const wholeHand = (tiles) => tiles != null && tiles.length > 0 && (16 - tiles.length) % 3 === 0 && !tiles.includes('?');

/**
 * 手牌：輪到自己時記下「手牌＋摸牌」，摸牌消失後看剩下的是少了哪一張，就知道真的打了哪張。
 * 等別人時手牌會變暗、容易認錯，所以對不上時要連續兩次一樣才採用；報聽後手牌固定，不看。
 * @param {Memory} m @param {TableState} s
 */
function seeHand(m, s) {
  const hand = s.hand?.value ?? null, drawn = s.drawn?.value ?? null, prompt = s.prompt?.value;
  if (m.ready || prompt === 'claim') return;
  if (drawn) {
    m.waiting = null;
    // 看到摸牌但讀不全：記得的手牌從這時起就過期了，等看到打完的樣子再說
    if (!hand || !wholeHand(hand) || drawn === '?') { m.turn ??= { tiles: [], drawn }; return; }
    m.turn = { tiles: hand, drawn };
    if (!m.claim && !m.pending) inferClaim(m, [...hand, drawn]);
    return;
  }
  if (prompt === 'turn' || drawn == null || !hand || !wholeHand(hand)) return;
  if (m.turn) {
    const all = sorted([...m.turn.tiles, m.turn.drawn]), gone = missingOne(all, hand);
    if (gone) { settle(m, hand); return; }
  }
  // 沒有吃碰過、也沒輪到自己，手牌不會變少：只讀到右邊一截
  if (m.tiles && !m.asked && !m.turn && !m.claim && hand.length < m.tiles.length) return;
  const same = m.waiting?.join() === hand.join();
  m.waiting = hand;
  if (same && !m.pending) settle(m, hand);
}
/**
 * 不是自己按的吃碰（使用者自己按，或只看不點）：問過要不要吃碰之後，手牌少了兩張，就是吃碰了。
 * @param {Memory} m @param {string[]} now 現在手上的牌（含最右邊那張）
 */
function inferClaim(m, now) {
  const a = m.asked;
  if (!a || now.length !== a.tiles.length - 2) return;
  /** @type {string[]|null} */
  let used = a.tiles;
  for (const t of now) used = used && without(used, t);
  if (!used) return;
  const group = sorted([...used, a.tile]), pong = used.every((t) => t === a.tile), k = group.map((t) => (countsOf([t]) ?? []).indexOf(1));
  if (!pong && !(k[0] < 27 && k[1] === k[0] + 1 && k[2] === k[0] + 2 && Math.floor(k[0] / 9) === Math.floor(k[2] / 9))) return;
  m.claim = { kind: pong ? 'pong' : 'chow', claimed: a.tile, tiles: group, rest: null, at: 0, confirmed: true };
  m.own.known.push(group);
  m.tiles = null;
}
/**
 * 自己頭上的「聽」標記和記得的對一下：
 * 有標記但不知道自己報聽了（使用者自己按、程式中途重開）→ 進入報聽狀態；
 * 看不出聽鈕按成了沒、又一直沒出現標記 → 其實沒報成，取消。
 * @param {Memory} m @param {import('./view.js').View} v @param {number} now @param {number} doubt 等標記最多多久
 * @returns {string|null} 改了什麼
 */
export function syncReady(m, v, now, doubt) {
  if (v.state.screen !== 'table' || m.pending) return null;
  const on = m.badges[0];
  if (m.ready) {
    m.badgeUp = 0;
    if (m.ready.doubt == null) return null;
    if (on) { delete m.ready.doubt; return null; }
    if (now - m.ready.doubt < doubt) return null;
    m.ready = null;
    return '一直沒看到自己的「聽」標記：當作沒有報聽';
  }
  m.badgeUp = on ? m.badgeUp + 1 : 0;
  if (m.badgeUp < 2) return null;
  // 報聽後手牌鎖住：用記得的（看過摸牌、還不知道打了哪張時已經過期，不能用）；不記得就看畫面，一直讀不清楚就不管手牌（只胡、摸什麼打什麼）
  const tiles = wholeHand(m.tiles) && !m.turn ? m.tiles : v.source === 'screen' && wholeHand(v.hand) ? v.hand : null;
  if (!tiles && m.badgeUp < 10) return null;
  m.ready = { tiles: tiles && sorted(tiles), melds: tiles ? (16 - tiles.length) / 3 : v.melds ?? m.own.known.length };
  m.badgeUp = 0;
  return '看到自己頭上的「聽」標記：已經報聽';
}

/** 手牌確定了 @param {Memory} m @param {string[]} tiles */
export function settle(m, tiles) {
  m.tiles = sorted(tiles);
  m.turn = null;
  m.waiting = null;
  m.claim = null;
  m.asked = null;
}

/** after 是不是 before 剛好少一張；是的話回那張 @param {string[]} before @param {string[]} after @returns {string|null} */
export function missingOne(before, after) {
  const a = countsOf(before), b = countsOf(after);
  if (!a || !b || after.length !== before.length - 1) return null;
  const k = a.findIndex((n, i) => n === b[i] + 1);
  const tile = before.find((t) => (countsOf([t]) ?? [])[k] === 1);
  return tile && sorted(without(before, tile) ?? []).join() === sorted(after).join() ? tile : null;
}

/** 手上某張的張數 @param {string[]|null|undefined} tiles @param {string} tile */
export const countIn = (tiles, tile) => (tiles ?? []).filter((t) => t === tile).length;
/** 手上有沒有三張一樣的 @param {string[]} tiles */
export const hasTriplet = (tiles) => tiles.some((t) => countIn(tiles, t) >= 3);

// @ts-check
/**
 * 跨截圖的記憶。轉接層只回報「這一張截圖看到什麼」，沿用上次、連續兩次才算、副露只增不減都在這裡。
 * 自己的手牌、副露、聽牌手只有在畫面確認動作成功後才改（confirm.js）。
 */
import { waitingKinds } from '../core/analysis.js';
import { LABELS } from '../core/tiles.js';
import { stick, stickOwn } from './policies/g09-melds-twice.js';
import { isReady } from './policies/g07-ready-confirmed.js';
import { isNewHand, wallGrew } from './policies/g08-new-hand.js';
import { alike, countsOf, litButton, plain, sorted, SURE, without } from './table-state.js';

/** @typedef {import('./table-state.js').TableState} TableState */
/** @typedef {import('./table-state.js').Meld} Meld */
/** @typedef {import('./table-state.js').Intent} Intent */
/** @typedef {{tiles:string[]|null, melds:number, doubt?:number}} ReadyState  tiles：聽牌手（不知道是 null）；doubt：看到聽鈕按下去了、還沒看到「聽」標記，從什麼時候開始等 */
/** @typedef {{tiles:string[]|null, melds:number, at:number}} Doubt  看不出聽鈕按成了沒：牌是 at 打出去的，看到「聽」標記才算報聽；在那之前只胡、摸什麼打什麼（G7） */
/** @typedef {{kind:'chow'|'pong', claimed:string, tiles:string[], rest:string[]|null, at:number, confirmed:boolean}} Claim  剛吃碰、還沒打牌；rest：扣掉用掉的兩張剩下的手牌 */
/** @typedef {{rows:string, down:boolean, turns:number, blank:number, seenTop:boolean, seenBottom:boolean}} Scroll  上次捲之前看到哪幾列、往哪捲；turns 換過幾次方向、blank 連續幾次捲之前之後都沒有打得起的列、seenTop、seenBottom 捲到過最上面、最下面 */
/** @typedef {{intent:Intent, step:'ready'|'choice'|'main', tries:number, at:number, since:number, before:{hand:string[], drawn:string, wall:number|null, own:number, thrown?:number}, seen:number, key:string, shot?:string, asks?:string[], pressed?:boolean|'maybe', gone?:boolean, auto?:boolean}} Pending  按了、還沒確認：since 第一次按、at 最近一次按、key 按的時候問的是什麼、shot 畫面長怎樣、asks 亮著哪些鈕、pressed 聽鈕按成了沒、gone 詢問消失過、auto 等結果時被切成代打過、before.thrown 按的時候自己打過幾張 */
/** @typedef {{hand:number, stakes:import('./table-state.js').Stakes|null, ready:boolean|null, tenpai:boolean|null, paid:boolean}} Ended  打完的一局：第幾局、底台、有沒有報聽、有沒有聽過牌（不知道是 null）、輸贏記過了沒 */
/** @typedef {{t:string, at:number, hand:number, [key:string]:any}} Event */

/**
 * @typedef {Object} Memory
 * @property {number} size                       手牌滿的時候幾張（不含摸牌）：哪一種麻將決定的
 * @property {number} hand                       第幾局（從啟動開始數）
 * @property {string[]|null} tiles               打完牌後手上剩的（不含摸牌）
 * @property {string[]|null} seen17              上一次輪到自己時看清楚的 17 張（牌是亮的）：等別人時的手牌一定是這裡面少一張
 * @property {{tiles:string[], drawn:string}|null} turn  輪到自己時看到的手牌與摸牌，等畫面確認打了哪張
 * @property {{read:string[][], known:string[][]}} own  自己的副露：讀到的、確認過自己吃碰槓的
 * @property {string[][][]} melds                別家副露（1～3；0 不用，自己的在 own）
 * @property {string[][][]} meldsOnce            上一次讀到的（連續兩次一樣才算）
 * @property {string[][]} rivers
 * @property {string[]} thrown                   自己打過的牌，依順序（含後來被拿走的）：自己的牌河有幾格一直被蓋住，用這個補
 * @property {string[][]} flowers
 * @property {number[]} fewer                    每家的花上一次讀到幾張
 * @property {boolean[]} badges                  誰報聽了
 * @property {Claim|null} claim
 * @property {ReadyState|null} ready  報聽之後：聽牌手與當時的副露組數
 * @property {Pending|null} pending
 * @property {number|null} wall
 * @property {number} wallUp                     剩餘張數連續幾次比原本多（換局的證據）
 * @property {number} wallDrop                   連續幾次一下子少很多（多半是讀錯，連續兩次才信）
 * @property {Doubt|null} doubt                  可能已經報聽
 * @property {number|null} wallOld               換局時看不到剩餘張數（結算面板還蓋著）：上一局最後剩幾張，看到變多再清一次
 * @property {boolean} wallSame                  最近一次讀剩餘張數：讀得到、而且沒變多（還是同一局）
 * @property {number} badgeUp                    自己頭上有「聽」標記、但還不知道自己報聽了，連續幾次
 * @property {number|null} roundWind
 * @property {number|null} seatWind
 * @property {{seat:number, streak:number|null, sure:boolean}|null} dealer
 * @property {import('./table-state.js').Stakes|null} stakes
 * @property {number|null} coins
 * @property {number|null} coinsOnce
 * @property {number|null} purse                     最近一次在任何畫面讀到的寄幣（結算頁比牌桌先更新）：只給「低於下限就停」用
 * @property {number|null} purseOnce
 * @property {boolean} away                          離開過牌桌：寄幣再變不一定是輸贏
 * @property {Ended|null} last                       上一局。換局、離開牌桌比寄幣先看到（實戰差 4～17 秒）：清掉記憶之前先存起來，寄幣變了再記
 * @property {boolean} tenpai                        這一局聽過牌（之後拆掉也算）
 * @property {boolean} paid                          這一局的輸贏記過了
 * @property {number|null} calmAt                    在牌桌上，寄幣從什麼時候開始沒變
 * @property {boolean} heard                         這一輪已經按過「聽」（看不出有沒有按下的排法，再按一次會取消）
 * @property {number|null} winAt                      最近一次按胡
 * @property {Record<string, number>} waits    在等什麼、從什麼時候開始等（等別人時清掉）
 * @property {Scroll|null} scroll               選桌清單捲到哪了（離開選桌頁清掉）
 * @property {import('./table-state.js').Stakes|null} lowest  只打最小的桌：整份清單看過之後，確定最小的是哪一桌（換局也留著）
 * @property {boolean} listTop                   選桌頁是自己從大廳按進來的：清單停在最上面
 * @property {number|null} closedAt                   最近一次關掉牌桌上的提示面板
 * @property {{tile:string|null, tiles:string[]}|null} asked  最近一次問要不要吃碰的那張（看不出來是 null），與當時的手牌
 * @property {number} fulls                      連續幾次讀到完整的手牌、卻記得自己有副露（不可能，是換局了）
 * @property {number} ownAt                      自己的副露最近一次變多的時間
 * @property {string[]|null} waiting             等別人時上一次讀到的手牌（連續兩次一樣才採用）
 * @property {number} waitingAt                  從什麼時候開始都讀成這樣
 */

/** @param {number} [size] 手牌滿的時候幾張 @returns {Memory} */
export function createMemory(size = 16) {
  return {
    size, hand: 1, tiles: null, seen17: null, turn: null, own: { read: [], known: [] }, melds: [[], [], [], []], meldsOnce: [[], [], [], []],
    rivers: [[], [], [], []], thrown: [], flowers: [[], [], [], []], fewer: [-1, -1, -1, -1], badges: [false, false, false, false], claim: null, ready: null, doubt: null, pending: null,
    wall: null, wallUp: 0, wallDrop: 0, wallSame: false, wallOld: null, badgeUp: 0, roundWind: null, seatWind: null, dealer: null, stakes: null, coins: null, coinsOnce: null, purse: null, purseOnce: null, away: false, heard: false,
    last: null, tenpai: false, paid: false, calmAt: null, winAt: null, closedAt: null, scroll: null, listTop: false, lowest: null, waits: {}, asked: null, fulls: 0, ownAt: -Infinity, waiting: null, waitingAt: 0,
  };
}

/** 這一局記過牌了 @param {Memory} m */
export const touched = (m) => m.tiles != null || m.turn != null || m.ready != null || m.doubt != null || m.claim != null || m.own.known.length > 0 || m.rivers.some((r) => r.length > 0);
/** 真的在打這一局：不是剛換局、還看得到上一局的牌河 @param {Memory} m */
const played = (m) => m.wallOld == null && touched(m);
/** 這一局聽過牌沒有；最後的手牌不確定就不能說沒聽過 @param {Memory} m */
const hadTenpai = (m) => (!played(m) ? null : m.tenpai || (m.ready && m.ready.doubt == null) ? true : !m.ready && wholeHand(m.tiles) && !m.turn && !m.claim && !m.doubt && !m.badges[0] ? false : null);
/** 這一局現在的情況；沒看過牌、可能按了聽還沒確定：不知道有沒有報聽 @param {Memory} m @returns {Ended} */
const present = (m) => ({ hand: m.hand, stakes: m.stakes, ready: !played(m) ? null : m.ready ? true : m.doubt || m.badges[0] ? null : false, tenpai: hadTenpai(m), paid: m.paid });

/** 最後實際打過的那一局，單桌結算時不用先開新局 @param {Memory} m */
export const lastPlayed = (m) => played(m) ? present(m) : m.last;

/** 剛打完的那一局：流局沒有 handEnd，只有這裡看得到 @param {Memory} m */
const ended = (m) => m.last && { hand: m.last.hand, ready: m.last.ready, tenpai: m.last.tenpai };

/** 換局：這一局的都清掉（輸贏還沒記的先存起來）；底台、寄幣、圈風、莊家沿用到讀到新的 @param {Memory} m */
export function newHand(m) {
  const { hand, roundWind, seatWind, dealer, stakes, coins, coinsOnce, purse, purseOnce, away, lowest } = m, last = lastPlayed(m);
  Object.assign(m, createMemory(m.size), { hand: hand + 1, roundWind, seatWind, dealer: dealer && { ...dealer, streak: null }, stakes, coins, coinsOnce, purse, purseOnce, away, lowest, last });
}

/** 新的一局開始這麼久、寄幣都沒變：上一局沒有輸贏（流局），之後再變就是這一局的 */
const CALM = 20000;
/** 自己多了一組副露之後，手牌最多多久會收掉 */
const SETTLED = 3000;
/** 離開牌桌了：寄幣不會再因為這一局變 */
const LEFT = new Set(['matchEnd', 'lobby', 'pick']);

/**
 * 寄幣變了：記一筆輸贏。上一局還沒記就是上一局的，不然是這一局的；同一局不記兩次。
 * @param {Memory} m @param {number} coins @param {TableState['screen']} screen @param {(t:string, rest:object) => void} log
 */
function payOff(m, coins, screen, log) {
  const from = m.coins, table = screen === 'table', known = m.last && !m.last.paid ? m.last : !m.paid && played(m) && !(table && m.away) ? present(m) : null;
  // 牌桌外看到的變化不知道是哪一局的（領了獎勵、儲值）：回到牌桌再說
  if (!known && !table) return;
  m.coins = coins;
  // 結算頁上看到變多，就是最後一局贏的
  const winner = from != null && coins > from && (screen === 'matchEnd' || !m.away) ? 0 : null;
  if (table) { m.away = false; m.calmAt = null; }
  if (from == null) return;
  // 從啟動到現在還沒看過牌：有一局打完了，不知道別的
  const end = known ?? (m.last || played(m) ? null : present(m));
  if (!end) { log('coins', { coins: [from, coins] }); return; }
  log('handEnd', { hand: end.hand, coins: [from, coins], stakes: end.stakes && [end.stakes.base, end.stakes.perTai], ready: end.ready, tenpai: end.tenpai, winner, dealtIn: null });
  if (end === m.last) end.paid = true; else if (known) m.paid = true;
}

/**
 * 看一張截圖：只更新這次有讀到的。
 * @param {Memory} m @param {TableState} s @param {number} now @returns {Event[]} @param {number} [most] 一局最多能摸幾張（規則包給）
 */
export function observe(m, s, now, most = Infinity) {
  /** @type {Event[]} */
  const events = [];
  const log = (/** @type {string} */ t, /** @type {object} */ rest) => events.push({ t, at: now, hand: m.hand, ...rest });
  if (s.stakes?.value) m.stakes = s.stakes.value;
  const coins = s.coins?.value;
  if (coins != null) { if (coins === m.purseOnce) m.purse = coins; m.purseOnce = coins; }
  if (LEFT.has(s.screen)) {
    // 結算頁、大廳的寄幣比牌桌先更新：最後一局現在就記，不等下一桌（可能沒有下一桌）
    if (m.coins != null && m.purse != null && m.purse !== m.coins) payOff(m, m.purse, s.screen, log);
    m.away = true;
    m.calmAt = null;
  }
  if (s.screen !== 'table') return events;

  // 寄幣：連續兩次讀到同一個新數字才算，避免轉場時讀錯
  if (coins != null && coins === m.coinsOnce) {
    if (coins !== m.coins) payOff(m, coins, 'table', log);
    m.calmAt ??= now;
    if (now - m.calmAt >= CALM) { m.away = false; if (m.last) m.last.paid = true; }
  }
  if (coins != null) m.coinsOnce = coins;

  const total = (/** @type {string[][]} */ rs) => rs.reduce((n, r) => n + r.length, 0);
  const rivers = s.rivers?.length === 4 && s.rivers.every((r) => r?.value) ? s.rivers.map((r) => /** @type {string[]} */ (r?.value)) : null;
  const wall = s.wall?.value ?? null;
  // 同一張截圖會分兩次讀（後來補讀的沒有剩餘張數）：沿用剛才的判斷
  const last = m.wall ?? m.wallOld;
  if (s.wall !== undefined) m.wallSame = wall != null && last != null && wall <= last;
  if (wall != null) {
    m.wallUp = wallGrew({ wall, last, discards: total(m.rivers), most }) ? m.wallUp + 1 : 0;
    m.wallDrop = m.wall != null && wall < m.wall - 8 ? m.wallDrop + 1 : 0;
  }
  if (isNewHand({ wallUp: m.wallUp, before: total(m.rivers), now: rivers ? total(rivers) : null, sameHand: m.wallSame })) {
    // 剛才換局時結算面板還蓋著，清掉後又看到上一局的牌河、「聽」標記：看到剩餘張數變多再清一次，還是同一次換局
    const again = m.wallOld != null;
    newHand(m);
    if (again) m.hand--; else log('newHand', { wall, last: ended(m) });
    m.wall = wall;
    m.wallOld = wall == null ? last : null;
  } else if (wall != null && m.wallUp === 0 && m.wallDrop !== 1) { m.wall = wall; m.wallOld = null; }

  // 牌河只會變長：動作列、放大圈會蓋住，某家變短就沿用上次的
  // 被放大圈蓋住、認不出的格子用之前看到的補
  s.rivers?.forEach((r, i) => { const old = m.rivers[i]; if (r?.value && r.value.length >= old.length) m.rivers[i] = r.value.map((t, k) => (t === '?' ? old[k] ?? '?' : plain(t))); });
  // 花也只會變多：變少多半是被蓋住，連續兩次都比較少才信（之前多認了一張）
  s.flowers?.forEach((f, i) => { if (!f?.value) return; const n = f.value.length; if (n >= m.flowers[i].length || m.fewer[i] === n) m.flowers[i] = f.value; m.fewer[i] = n; });
  s.ready?.forEach((r, i) => { if (r.value != null) m.badges[i] = r.value; });
  if (s.roundWind?.value != null) m.roundWind = s.roundWind.value;
  if (s.seatWind?.value != null) m.seatWind = s.seatWind.value;
  // 莊家：以看到的莊家標記為準；用門風推的只在從沒看過標記時才用（這個網站的門風不一定跟著莊家轉）
  const d = s.dealer;
  // 同一家、這次看不清楚連幾：留著記得的
  if (d?.value && (d.score >= 0.8 || !m.dealer?.sure)) m.dealer = { ...d.value, streak: d.value.streak ?? (d.value.seat === m.dealer?.seat ? m.dealer.streak : null), sure: d.score >= 0.8 };

  s.melds?.forEach((r, seat) => { if (r?.value) seeMelds(m, seat, r.value.map((g) => g.tiles.map(plain)), now); });
  // 手上是完整的 16 張、卻記得自己有副露：剩餘張數讀不到、沒看出換局。剛多一組副露時，手牌可能晚一點才收掉
  const full = s.hand?.value;
  if (full) m.fulls = full.length === m.size && wholeHand(full) && m.own.read.length && !m.ready && !m.pending ? m.fulls + 1 : 0;
  if (m.fulls >= 2 && now - m.ownAt >= SETTLED) {
    newHand(m);
    log('newHand', { wall, last: ended(m) });
    m.wall = wall;
  }
  if (full) seeHand(m, s, now);
  return events;
}

/** 讀到某家的副露 @param {Memory} m @param {number} seat @param {string[][]} groups @param {number} now */
export function seeMelds(m, seat, groups, now) {
  if (seat === 0) {
    const had = m.own.read.length;
    m.own.read = stickOwn(m.own.read, groups, m.meldsOnce[0], m.pending?.intent);
    if (m.own.read.length > had) m.ownAt = now;
    // 可能已經報聽，自己卻多了一組吃碰（使用者自己按的）：報聽後不能吃碰，所以沒有報聽
    if (m.doubt && m.own.read.slice(m.doubt.melds).some((g) => g.length === 3)) m.doubt = null;
  } else m.melds[seat] = stick(m.melds[seat], groups, m.meldsOnce[seat]);
  m.meldsOnce[seat] = groups;
}

/** 等別人時手牌一直讀成跟記得的不一樣：這麼久才相信是之前記錯了 */
const STEADY = 1500;

/** 手牌張數對不對（不含摸牌：16、13、10…）、有沒有認不出的 @param {string[]|null|undefined} tiles */
export const wholeHand = (tiles) => tiles != null && tiles.length > 0 && (16 - tiles.length) % 3 === 0 && !tiles.includes('?');

/**
 * 手牌：輪到自己時記下「手牌＋摸牌」，摸牌消失後看剩下的是少了哪一張，就知道真的打了哪張。
 * 等別人時手牌會變暗、容易認錯，所以對不上時要連續兩次一樣才採用；報聽後手牌固定，不看。
 * @param {Memory} m @param {TableState} s @param {number} now
 */
function seeHand(m, s, now) {
  const read = s.hand?.value ?? null, drawn = s.drawn?.value ?? null, prompt = s.prompt?.value;
  // 可能已經報聽（牌會變暗）：讀到的比那時少，是只讀到右邊一截；自己的副露也多了才是真的少了
  const cut = m.doubt?.tiles && read && read.length < m.doubt.tiles.length && m.own.read.length <= m.doubt.melds, hand = cut ? null : read;
  if (prompt === 'claim') m.waiting = null;
  if (m.ready || prompt === 'claim') return;
  if (drawn) {
    m.waiting = null;
    // 看到摸牌但讀不全：記得的手牌從這時起就過期了，等看到打完的樣子再說
    if (!hand || !wholeHand(hand) || drawn === '?') { m.turn ??= { tiles: [], drawn }; return; }
    if (!m.claim && !m.pending && (inferKong(m, hand, drawn) || inferClaim(m, [...hand, drawn], now))) { m.turn = { tiles: hand, drawn }; return; }
    // 同一輪又讀了一次、張數變少：是牌變暗只讀到右邊一截，不是真的變少
    if (!m.claim && m.turn?.drawn === drawn && hand.length < m.turn.tiles.length) return;
    m.turn = { tiles: hand, drawn };
    return;
  }
  if (prompt === 'turn' || drawn == null || !hand || !wholeHand(hand)) return;
  if (m.turn) {
    const all = sorted([...m.turn.tiles, m.turn.drawn]), gone = missingOne(all, hand);
    if (gone) { m.thrown.push(gone); settle(m, hand, all); return; }
  }
  // 打掉一張之後，張數跟輪到自己時的手牌（不含摸牌）一樣：不一樣就是只讀到一截
  if (m.turn?.tiles.length && hand.length !== m.turn.tiles.length) return;
  // 沒有吃碰過、也沒輪到自己，手牌不會變少：只讀到右邊一截
  if (m.tiles && !m.asked && !m.turn && !m.claim && hand.length < m.tiles.length) return;
  const same = m.waiting?.join() === hand.join();
  if (!same) m.waitingAt = now;
  m.waiting = hand;
  // 記得完整的手牌、之後沒輪到自己也沒吃碰：手牌不會變。讀到別的，多半是按鈕列剛跳出來、牌正在變暗抬高時認錯
  const known = !m.turn && !m.claim && wholeHand(m.tiles) && m.tiles?.length === hand.length && m.tiles.join() !== sorted(hand).join();
  // 同一張牌在同一種光線下每次都會認錯成同一張，看再久也不算證據：讀到的牌要都在自己回合看清楚的那幾張裡
  const seen17 = m.tiles && m.seen17?.length === hand.length + 1 ? m.seen17 : null;
  if (known && seen17 && !gone(seen17, hand)) return;
  if (same && !m.pending && now - m.waitingAt >= (known ? STEADY : 0)) settle(m, hand, seen17);
}
/** 從 before 拿掉 after 的每一張，剩下的；after 有 before 沒有的牌回 null @param {string[]} before @param {string[]} after @returns {string[]|null} */
const gone = (before, after) => after.reduce((/** @type {string[]|null} */ rest, t) => rest && without(rest, t), before);
/** 幾張都一樣 @param {string[]|null} ts @param {number} n */
const allSame = (ts, n) => ts?.length === n && ts.every((t) => alike(t, ts[0]));

/**
 * 不是自己按的槓（使用者自己按），或按了之後畫面被彈窗蓋住、沒看到結果：手牌剛好少了三張或四張一樣的，就是槓了。
 * 不記的話，舊的 16 張會一直蓋掉畫面讀到的 13 張，整局打錯牌。
 * @param {Memory} m @param {string[]} hand 讀得完整的手牌（不含補進來的那張） @param {string} drawn 最右邊那張：還是同一種，就是碰完剩下的第三張，不是槓 @returns {boolean}
 */
function inferKong(m, hand, drawn) {
  const own = m.turn?.tiles.length ? [...m.turn.tiles, m.turn.drawn] : null, base = own ?? m.tiles ?? m.asked?.tiles;
  if (!base) return false;
  // 自己的回合暗槓：手牌加摸牌少四張；別人打的明槓：打完牌後的手牌少三張
  const n = own ? 4 : 3;
  if (hand.length !== base.length - n) return false;
  const used = gone(base, hand);
  if (!allSame(used, n)) return false;
  const tile = plain(/** @type {string[]} */ (used)[0]);
  if (alike(tile, drawn)) return false;
  m.own.known.push(own ? [tile, 'back', 'back', 'back'] : [tile, tile, tile, tile]);
  m.tiles = m.asked = m.doubt = null;
  return true;
}

/**
 * 不是自己按的吃碰（使用者自己按，或只看不點）：問過要不要吃碰之後，手牌少了兩張，就是吃碰了。
 * @param {Memory} m @param {string[]} now 現在手上的牌（含最右邊那張） @param {number} at @returns {boolean}
 */
function inferClaim(m, now, at) {
  const a = m.asked;
  if (!a || now.length !== a.tiles.length - 2) return false;
  const used = gone(a.tiles, now);
  if (!used) return false;
  // 當時看不出問的是哪張：少了一對就是碰；少了兩張不同的是吃，不知道吃哪張，至少別再用舊的手牌
  if (a.tile == null && !allSame(used, 2)) { m.tiles = null; return false; }
  const tile = a.tile ?? used[0], group = sorted([...used, tile]), pong = used.every((t) => alike(t, tile)), k = group.map((t) => (countsOf([t]) ?? []).indexOf(1));
  if (!pong && !(k[0] < 27 && k[1] === k[0] + 1 && k[2] === k[0] + 2 && Math.floor(k[0] / 9) === Math.floor(k[2] / 9))) return false;
  m.claim = { kind: pong ? 'pong' : 'chow', claimed: tile, tiles: group, rest: sorted(now), at, confirmed: true };
  m.own.known.push(group.map(plain));
  m.tiles = m.doubt = null;
  return true;
}

/**
 * 報聽後槓了、當時看不到結果：自己的副露看到槓出來那組（連續兩次），聽牌手才照著改。
 * @param {Memory} m @returns {boolean} 改了沒
 */
function lateKong(m) {
  const { ready } = m, hand = ready?.tiles;
  if (!hand) return false;
  for (const g of m.own.read) {
    const tile = g.find((t) => t !== 'back');
    if (g.length !== 4 || !tile || !g.every((t) => t === tile || t === 'back') || countIn(hand, tile) !== 3) continue;
    m.ready = { ...ready, tiles: hand.filter((t) => !alike(t, tile)), melds: ready.melds + 1 };
    m.own.known.push([...g]);
    return true;
  }
  return false;
}

/**
 * 自己頭上的「聽」標記和記得的對一下：
 * 有標記但不知道自己報聽了（使用者自己按、程式中途重開）→ 進入報聽狀態；
 * 看不出聽鈕按成了沒 → 看到標記才進入報聽；一直沒出現、或聽鈕又亮了，就是沒報成。
 * @param {Memory} m @param {import('./view.js').View} v @param {number} now @param {number} doubt 等標記最多多久
 * @returns {string|null} 改了什麼
 */
export function syncReady(m, v, now, doubt) {
  if (v.state.screen !== 'table' || m.pending) return null;
  const on = m.badges[0];
  if (m.ready) {
    m.badgeUp = 0;
    if (lateKong(m)) return '看到自己槓出來的那組：剛才其實槓成了';
    if (m.ready.doubt == null) return null;
    if (on) { delete m.ready.doubt; return null; }
    if (now - m.ready.doubt < doubt) return null;
    m.ready = null;
    return '一直沒看到自己的「聽」標記：當作沒有報聽';
  }
  if (m.doubt) {
    const { tiles, melds, at } = m.doubt, b = litButton(v.state, 'ready', SURE), again = v.prompt === 'turn' && b != null && b.pressed !== true;
    if (!isReady({ badge: on }) && !again && now - at < doubt) return null;
    m.doubt = null;
    if (!on) return again ? '聽鈕又亮了：上次沒有報成' : '一直沒看到自己的「聽」標記：當作沒有報聽';
    m.ready = { tiles, melds };
    return '看到自己頭上的「聽」標記：已經報聽';
  }
  // 只算這張畫面真的看到的：被動作列蓋住看不到時，記得的還是上一張的，不能算又看到一次
  const own = v.state.ready?.[0];
  if (!own || own.value != null) m.badgeUp = on ? m.badgeUp + 1 : 0;
  if (m.badgeUp < 2) return null;
  // 報聽後手牌鎖住：用記得的（看過摸牌、還不知道打了哪張時已經過期，不能用）；不記得就看畫面，一直讀不清楚就不管手牌（只胡、摸什麼打什麼）
  // 畫面剛好少讀 3、6、9 張也像完整的：張數要跟自己副露的組數對得上，或是跟輪到自己前、輪到自己時都一樣
  // 副露只讀到一次也拿來對：張數和組數是分開讀的，兩個對得上就夠了
  const fits = (/** @type {string[]} */ t) => (m.size - t.length) / 3 === Math.max(m.own.known.length, m.own.read.length, m.meldsOnce[0].length) || (t.length === m.turn?.tiles.length && t.length === m.tiles?.length);
  const tiles = m.tiles && wholeHand(m.tiles) && !m.turn && fits(m.tiles) ? m.tiles : v.source === 'screen' && v.hand && wholeHand(v.hand) && fits(v.hand) ? v.hand : null;
  if (!tiles && m.badgeUp < 10) return null;
  m.ready = { tiles: tiles && sorted(tiles), melds: tiles ? (m.size - tiles.length) / 3 : v.melds ?? m.own.known.length };
  m.badgeUp = 0;
  return '看到自己頭上的「聽」標記：已經報聽';
}

/**
 * 這一局第一次聽牌：回要記的內容，之後不再記。看的是打完牌之後確定的手牌；報聽了、但不知道手牌，聽什麼就是 null。
 * @param {Memory} m @param {(counts:number[], need:number, used:number[]) => number[]} [waitsOf] 聽哪些牌（規則包給） @returns {{waits:string[]|null, ready:boolean, melds:number, wall:number|null}|null}
 */
export function newTenpai(m, waitsOf = waitingKinds) {
  if (m.tenpai || m.wallOld != null) return null;
  const sure = m.ready != null && m.ready.doubt == null, tiles = m.ready ? m.ready.tiles : m.tiles, counts = tiles && wholeHand(tiles) ? countsOf(tiles) : null;
  /** @type {string[]} */
  let waits = [];
  if (tiles && counts) {
    // 手上和副露已經用掉四張的，不可能再來。暗槓只看得到一張，也是四張
    const used = [...counts], groups = m.own.known.length > m.own.read.length ? m.own.known : m.own.read;
    for (const g of groups) for (const t of g.includes('back') ? new Array(4).fill(g.find((x) => x !== 'back')) : g) { const k = LABELS.indexOf(t); if (k >= 0 && k < 34) used[k]++; }
    waits = waitsOf(counts, (tiles.length - 1) / 3, used).map((k) => LABELS[k]);
  }
  if (!waits.length && !sure) return null;
  m.tenpai = true;
  return { waits: waits.length ? waits : null, ready: sure, melds: m.ready?.melds ?? (m.size - (tiles?.length ?? m.size)) / 3, wall: m.wall };
}

/** 手牌確定了 @param {Memory} m @param {string[]} tiles @param {string[]|null} [seen17] 打牌前看清楚的 17 張（不知道就不給） */
export function settle(m, tiles, seen17 = null) {
  m.tiles = sorted(tiles);
  m.seen17 = seen17;
  m.turn = null;
  m.waiting = null;
  m.claim = null;
  m.asked = null;
  m.heard = false;
}

/** after 是不是 before 剛好少一張；是的話回那張 @param {string[]} before @param {string[]} after @returns {string|null} */
export function missingOne(before, after) {
  const a = countsOf(before), b = countsOf(after);
  if (!a || !b || after.length !== before.length - 1) return null;
  return gone(before, after)?.[0] ?? null;
}

/** 手上某張的張數 @param {string[]|null|undefined} tiles @param {string} tile */
export const countIn = (tiles, tile) => (tiles ?? []).filter((t) => alike(t, tile)).length;
/** 手上有沒有三張一樣的 @param {string[]} tiles */
export const hasTriplet = (tiles) => tiles.some((t) => countIn(tiles, t) >= 3);

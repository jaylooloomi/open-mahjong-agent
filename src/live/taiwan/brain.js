// @ts-check
/** 把記憶與這張畫面交給電腦打法（不看牌模式），回傳它想做什麼。不碰座標，也不做保護（保護在 policies/）。 */
import { BOT_STYLES } from '../../ai/taiwan/bots.js';
import { Advisor } from '../../assist/taiwan/advisor.js';
import { claimRequest } from '../../assist/taiwan/legal.js';
import { EMPTY } from '../../assist/recognize.js';
import { DEFAULT_RULES } from '../../core/taiwan/rules.js';
import { LABELS, TILE_COUNT, kindOf } from '../../core/tiles.js';
import { dealerFromSeatWind, kindOfLabel, litButton, sorted, SURE } from '../table-state.js';

/** @typedef {import('../view.js').View} View */
/** @typedef {import('../memory.js').Memory} Memory */
/** @typedef {import('../table-state.js').Intent} Intent */
/** @typedef {import('../../assist/recognize.js').ScreenState} ScreenState */

const WINDS = '東南西北';
/** 一局最多能摸幾張（發給四家、留牌之後剩的），摸一張打一張：剩餘張數加上牌河只會越來越少。多留 4 張給被吃碰走、還沒更新的牌河 */
export const mostDraws = TILE_COUNT - 4 * 16 - DEFAULT_RULES.reserveTiles + 4;
/** 還沒讀到剩餘張數時先當這麼多 */
const WALL = 50;
/** 上家打出的牌要多像才直接採用；不夠像就要跟亮起來的手牌對得上 */
const POP_SURE = 0.93;

/** 花：看不清是哪張的，換成跟那家門風無關、也沒出現過的一張（張數算得到，又不會多算門風花的台） @param {string[][]} flowers @param {number} dealer */
export function neutralFlowers(flowers, dealer) {
  const used = new Set(flowers.flat().filter((x) => x !== '?')), all = LABELS.slice(34);
  return flowers.map((fs, seat) => {
    const wind = (seat - dealer + 4) % 4, own = new Set([all[wind], all[wind + 4]]);
    return fs.flatMap((x) => {
      if (x !== '?') return [x];
      const sub = all.find((f) => !own.has(f) && !used.has(f));
      if (!sub) return [];
      used.add(sub);
      return [sub];
    });
  });
}

/** 四家都讀到了就用這張畫面的，不然用記得的 @template T @param {({value:T|null}|undefined)[]|undefined} now @param {T[]} old @returns {T[]} */
const allOr = (now, old) => (now?.length === 4 && now.every((x) => x?.value != null) ? now.map((x) => /** @type {T} */ (/** @type {any} */ (x).value)) : old);

/**
 * 這張畫面的副露與牌河；被吃碰的大字、放大圈、按鈕蓋住的看起來就像沒有，不能照單全收。
 * 副露只增不減：變少就用記得的。牌河最多少掉剛被拿走的那一張：少得更多就用記得的（最後一張不一定還在，算被蓋住）。
 * 中間被鬧鐘蓋住的格子也補記得的。
 * riverSeen：記得的整排，被蓋住的格子是什麼牌從這裡查。最後一張真的在被蓋住的範圍裡才給（可能已經被拿走，由電腦自己判斷）；整排讀不到時不能說它還在。
 * @param {View} view @param {Memory} memory @returns {{melds:string[][][], rivers:string[][], riverCut:number[], riverSeen:string[][]}}
 */
function onScreen({ state, own }, memory) {
  const melds = allOr(state.melds, []).map((gs, i) => { const old = i ? memory.melds[i] : own; return gs.length < old.length ? old : gs.map((g) => g.tiles); });
  const riverCut = [0, 1, 2, 3].map((i) => state.riverCut?.[i] ?? 0), riverSeen = [...memory.rivers];
  const rivers = allOr(state.rivers, memory.rivers).map((r, i) => {
    const old = memory.rivers[i];
    if (r.length + riverCut[i] < old.length) riverSeen[i] = old.slice(0, -1);
    if (r.length >= old.length - 1) return r.map((t, k) => (t === '?' ? old[k] ?? '?' : t));
    riverCut[i] = Math.max(1, riverCut[i]);
    return old.slice(0, -1);
  });
  return { melds, rivers, riverCut, riverSeen };
}

/** 一格一格依序對到打過的牌裡最早的那張（看不到的格子就是下一張）；對不起來回 null @param {string[]} row @param {string[]} all @returns {number[]|null} */
function align(row, all) {
  let k = -1;
  /** @type {number[]} */
  const out = [];
  for (const t of row) {
    k = t === '?' ? k + 1 : all.indexOf(t, k + 1);
    if (k < 0 || k >= all.length) return null;
    out.push(k);
  }
  return out;
}

/**
 * 自己的牌河：看不到的格子（有的網站鬧鐘固定蓋住第 9、10 格）用自己打過的補。中間有牌被拿走時，從前面、從後面對到同一張才補。
 * 別家副露裡有的那種可能就是自己打的被拿走：先佔一格 '?'。不說的話晚一點才補回來，會被當成別人報聽之後才打、沒被胡的安全牌。
 * @param {string[]} river @param {Memory} memory @param {number} cut 最後面還有幾格被蓋住：打了、還沒讀到的接在後面；看得清楚卻沒有的，是被拿走了
 * @param {string[][]} own 自己的副露：加槓的那張離開手上，看起來也像打出去；四張都在自己的槓裡，牌河就不會有
 */
function ownRiver(river, { thrown: all, melds }, cut, own) {
  const thrown = all.filter((t) => !own.some((g) => g.length === 4 && g.includes(t))), from = align(river, thrown);
  if (!from) return river;
  const last = thrown.length - 1, back = align([...river].reverse(), [...thrown].reverse())?.reverse().map((k) => last - k);
  const taken = new Set(melds.slice(1).flat(2)), rest = thrown.slice((from.at(-1) ?? -1) + 1), sure = rest.filter((t) => !taken.has(t));
  // 蓋住的格子放得下全部：可能都還在。放不下，就是有幾張被拿走了
  const tail = rest.length <= cut ? rest.map((t) => (taken.has(t) ? '?' : t)) : sure.length <= cut ? sure : [];
  while (tail.at(-1) === '?') tail.pop();
  return [...river.map((t, i) => (t === '?' && back?.[i] === from[i] && !taken.has(thrown[from[i]]) ? thrown[from[i]] : t)), ...tail];
}

/**
 * 換成電腦打法用的格式。
 * @param {View} view @param {Memory} memory
 * @param {{buttons?: boolean, raw?: boolean}} [o] buttons：輪到自己時才把亮著的鈕告訴它；raw：牌河、副露用這張畫面讀到的（被吃碰走的牌會從牌河消失，電腦要看得到才知道是誰拿走的；記憶裡的牌河只增不減）
 * @returns {ScreenState}
 */
export function toScreen(view, memory, { buttons = false, raw = false } = {}) {
  const dealer = memory.dealer?.seat ?? dealerFromSeatWind(memory.seatWind), pop = view.state.lastDiscard?.value;
  /** @type {Record<string, string>} */
  const marks = { counter: String(memory.wall ?? WALL) };
  if (memory.stakes) { marks['rules.base'] = String(memory.stakes.base); marks['rules.perTai'] = String(memory.stakes.perTai); }
  if (memory.roundWind != null) marks['round.wind'] = WINDS[memory.roundWind];
  if (memory.seatWind != null) marks['seat.wind'] = WINDS[memory.seatWind];
  if (dealer != null) {
    marks[`dealer${dealer}`] = '莊';
    const streak = memory.dealer?.streak;
    if (streak != null) marks[`streak${dealer}`] = streak > 0 ? String(streak) : EMPTY;
  }
  // 自己的標記要看到兩次才算：只認到一次可能是認錯，電腦會以為從此不能換牌
  memory.badges.forEach((on, seat) => { if (on && (seat !== 0 || memory.ready || memory.badgeUp >= 2)) marks[`badge${seat}`] = '聽'; });
  const table = raw ? onScreen(view, memory) : { melds: [view.own, ...memory.melds.slice(1)], rivers: [...memory.rivers] };
  // 牌河只增不減的那份：這次沒讀到的，打過的都接上去
  table.rivers[0] = ownRiver(table.rivers[0], memory, raw ? 0 : view.state.rivers?.[0]?.value ? view.state.riverCut?.[0] ?? 0 : Infinity, table.melds[0]);
  if (buttons) for (const [action, label] of /** @type {const} */ ([['ready', '聽'], ['kong', '槓'], ['win', '胡']])) if (litButton(view.state, action, SURE)) marks[`btn.${action}`] = label;
  return /** @type {ScreenState} */ (/** @type {unknown} */ ({
    hand: view.hand ?? [], drawn: view.drawn || null,
    ...table,
    // 花台看的是門風，不是誰做莊
    flowers: neutralFlowers(memory.flowers, dealerFromSeatWind(memory.seatWind) ?? dealer ?? 0),
    pop: pop && pop.floating && (raw || pop.seat !== 0) && pop.tile !== '?' ? { position: pop.seat, label: pop.tile } : null,
    minScore: 1, marks,
  }));
}

/**
 * 別人打出來的是哪張：亮著的手牌推得出來就用推的，推不出來才看放大圈。
 * @param {View} view @returns {{tile:string, from:number}|null} from：能吃就一定是上家
 */
export function claimedTile(view) {
  const { state } = view, hand = view.hand ?? [], lights = (state.litTiles?.value ?? []).slice(-16).slice(16 - hand.length), lit = hand.filter((_, i) => lights[i]);
  const shown = state.lastDiscard?.value || null, score = state.lastDiscard?.score ?? 0;
  if (litButton(state, 'chow', SURE)) {
    // 亮的兩張相連 a,a+1 → a-1 或 a+2；差一格 a,a+2 → a+1
    const kinds = [...new Set(lit.map(kindOfLabel))].filter((k) => k >= 0 && k < 27);
    /** @type {Set<number>} */
    const cand = new Set();
    for (const a of kinds) for (const b of kinds) {
      if (Math.floor(a / 9) !== Math.floor(b / 9)) continue;
      if (b - a === 1) { if (a % 9 >= 1) cand.add(a - 1); if (b % 9 <= 7) cand.add(b + 1); }
      if (b - a === 2) cand.add(a + 1);
    }
    const tile = shown && shown.seat === 3 && shown.tile !== '?' ? shown.tile : null, fits = tile != null && cand.has(kindOfLabel(tile));
    if (tile && ((score > POP_SURE && !cand.size) || fits)) return { tile, from: 3 };
    if (cand.size === 1) return { tile: LABELS[[...cand][0]], from: 3 };
    // 放大圈跟亮著的牌對不上：不能用
    if (cand.size && !litButton(state, 'pong', SURE)) return null;
  }
  if (litButton(state, 'pong', SURE)) {
    const pairs = [...new Set(lit)].filter((t) => t !== '?' && lit.filter((x) => x === t).length >= 2);
    if (pairs.length === 1) return { tile: pairs[0], from: litButton(state, 'chow', SURE) ? 3 : 1 };
  }
  // 亮牌看不出來：放大圈還在就用它
  return shown && shown.floating && shown.seat !== 0 && shown.tile !== '?' ? { tile: shown.tile, from: shown.seat } : null;
}

/** 輪到自己時能做的 */
const MINE = new Set(['discard', 'concealedKong', 'addedKong', 'tsumo']);

/** 這張畫面看得到整張牌桌（四家牌河、副露都讀到了） @param {View['state']} s */
const wholeTable = (s) => [s.rivers, s.melds].every((xs) => xs?.length === 4 && [0, 1, 2, 3].every((i) => xs[i]?.value != null));

/**
 * @param {{style?: string, rules?: import('../../core/taiwan/rules.js').Rules, watch?: boolean, readyMin?: number, foldDraws?: number}} [o] rules：網站的規則，決定哪些動作合法（沒寫就是預設值）。watch：每張截圖都會用 see()、watch() 告訴它整張牌桌。readyMin：聽的牌（看不到的）剩這麼多張以上才報聽；不到就先不報，手牌不鎖，之後還能換成聽更多張。
 *   foldDraws：自己還能摸的張數（剩餘 ÷ 4）× 此值 < 還差幾張才聽牌，就不吃碰槓、只打最安全的牌；0 是不管。都沒寫就照電腦打法
 */
export function createBrain({ style = 'standard', rules = DEFAULT_RULES, watch = false, readyMin, foldDraws } = {}) {
  const over = { ...(readyMin == null ? {} : { readyLive: readyMin }), ...(foldDraws == null ? {} : { foldDraws }) };
  const advisor = new Advisor(/** @type {any} */ (null), { style: Object.keys(over).length ? { ...BOT_STYLES[style], ...over } : style, rules }), { tracker } = advisor;

  /** 告訴過它的那次吃碰 @type {typeof tracker.myClaim} */
  let told = null;
  /** 把剛吃碰的告訴它（吃碰後不能打同一張）；打過牌了就收回：自己的牌河常常看不到變長，它自己不一定知道 @param {Memory} memory */
  const tellClaim = (memory) => {
    const c = memory.claim;
    if (c) tracker.myClaim = told = { kind: c.kind, claimed: kindOfLabel(c.claimed), base: Math.min(...c.tiles.map(kindOfLabel)) };
    // 只收回自己說過的那次：之後又吃碰、記憶沒看出來時，它自己看到的才是對的
    else if (told && tracker.myClaim === told) tracker.myClaim = null;
    if (!c) told = null;
  };

  return {
    advisor,

    /** 每張截圖都看一下放大圈：吃碰常在畫面還沒停下來就發生 @param {View['state']} state */
    see(state) {
      const pop = state.lastDiscard?.value;
      if (pop && pop.floating) tracker.seePop(/** @type {any} */ ({ pop: { position: pop.seat, label: pop.tile } }));
    },
    /** 畫面停下來了：記下整張牌桌 @param {View} view @param {Memory} memory */
    watch(view, memory) { if (wholeTable(view.state)) tracker.update(toScreen(view, memory, { raw: true })); },

    /** 輪到自己（含吃碰後）：打哪張、要不要報聽或槓 @param {View} view @param {Memory} memory @param {ReadonlySet<string>} banned 這次不能做的動作 @returns {Intent|null} */
    turn(view, memory, banned) {
      const s = toScreen(view, memory, { buttons: !memory.claim || !rules.forbidKongAfterClaim, raw: watch && wholeTable(view.state) });
      // 吃碰後沒有摸牌：最右邊那張也是原本的手牌（兩張一樣好時，打法會先打剛摸的）
      if (memory.claim && view.drawn && view.drawn !== '?') { s.hand = sorted([...s.hand, view.drawn]); s.drawn = null; }
      if (banned.has('win')) delete s.marks['btn.win'];
      if (banned.has('concealedKong') || banned.has('addedKong')) delete s.marks['btn.kong'];
      tracker.update(s);
      tellClaim(memory);
      // 上一家打的牌還在放大圈裡、槓鈕又亮著時，會被當成別人出牌（答案是碰、不要）：拿掉放大圈再問一次
      const first = advisor.decide(s, { loose: true })?.action, a = first && MINE.has(first.type) ? first : advisor.decide({ ...s, pop: null }, { loose: true })?.action;
      if (!a) return null;
      if (a.type === 'discard') { const tile = LABELS[kindOf(a.tile)]; return { type: 'discard', tile, ready: a.ready === true, fromDrawn: tile === view.drawn }; }
      if (a.type === 'concealedKong' || a.type === 'addedKong') return { type: a.type, tile: LABELS[a.kind] };
      return a.type === 'tsumo' ? { type: 'win' } : null;
    },

    /** 別人打出一張，要不要吃碰槓 @param {View} view @param {Memory} memory @returns {Intent} */
    claim(view, memory) {
      const got = view.whole ? claimedTile(view) : null;
      if (!got) return { type: 'pass', reason: '看不出是哪張' };
      const { tile, from } = got;
      tracker.update(toScreen(view, memory, { raw: watch && wholeTable(view.state) }));
      const obs = tracker.observation(), k = kindOfLabel(tile), held = new Set(obs.seats[0].hand);
      const id = [0, 1, 2, 3].map((i) => k * 4 + i).find((x) => !held.has(x));
      const all = id == null ? null : claimRequest(obs, from, id, { rules });
      if (!all) return { type: 'pass', reason: `${tile} 不合規則` };
      // 畫面上沒亮的鈕不能按
      const on = (/** @type {string} */ t) => t === 'pass' || (t !== 'ron' && litButton(view.state, /** @type {'pong'} */ (t), SURE) != null);
      const req = { ...all, options: all.options.filter((o) => on(o.type)) };
      const act = advisor.bot.decide(tracker.observation({ request: req }), req);
      if (act.type === 'pong' || act.type === 'kong') return { type: act.type, tile };
      if (act.type === 'chow') {
        const bases = [...new Set(req.options.flatMap((o) => (o.type === 'chow' ? [o.base] : [])))].sort((a, b) => a - b);
        return { type: 'chow', tiles: [0, 1, 2].map((d) => LABELS[act.base + d]), claimed: tile, choice: { index: bases.indexOf(act.base), of: bases.length } };
      }
      return { type: 'pass', reason: tile };
    },
  };
}
/** @typedef {ReturnType<typeof createBrain>} Brain */

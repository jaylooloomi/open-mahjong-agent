// @ts-check
/** 決定要做什麼：依現在的情況提出一個動作，再讓保護規則逐條檢查；被擋下的動作換下一個。只輸出意圖，不碰座標。 */
import { isComplete } from '../core/analysis.js';
import { countIn } from './memory.js';
import { UNSURE } from './policies/g01-self-draw.js';
import { INTENT_POLICIES } from './policies/index.js';
import { stakesText } from './policies/g11-stakes.js';
import { countsOf, isHeld, litButton, sameStakes, SURE, tableFor, tablesOf } from './table-state.js';

/** @typedef {import('./table-state.js').Intent} Intent */
/** @typedef {import('./table-state.js').Field} Field */
/** @typedef {import('./view.js').View} View */
/** @typedef {import('./memory.js').Memory} Memory */
/** @typedef {import('./phase.js').Phase} Phase */
/** @typedef {Pick<import('./taiwan/brain.js').Brain, 'turn'|'claim'> & Partial<Pick<import('./taiwan/brain.js').Brain, 'see'|'watch'>>} Brain */
/** @typedef {{id:string, from:Intent, to:Intent|null}} Changed 哪條保護規則改掉了什麼 */

/** 決定前還要讀哪些欄位（每張截圖一定會讀的不算）。報聽之後只看按鈕與摸牌 @type {Partial<Record<Phase, readonly Field[]>>} */
export const DETAILS = {
  claim: ['litTiles', 'lastDiscard', 'rivers', 'flowers', 'roundWind', 'seatWind', 'dealer', 'stakes'],
  myTurn: ['lastDiscard', 'rivers', 'flowers', 'roundWind', 'seatWind', 'dealer', 'stakes'],
  afterClaim: ['lastDiscard', 'rivers', 'flowers', 'roundWind', 'seatWind', 'dealer', 'stakes'],
};

/** @param {string} reason @param {string} [key] 從什麼時候開始等（記在 memory.waits） @returns {Intent} */
const wait = (reason, key) => ({ type: 'wait', reason, ...(key ? { key } : {}) });
/** 報聽後摸牌的動畫會蓋住手牌約 3 秒，蓋住的可能就是要胡的那張：等這麼久還看不到才打 */
const COVERED = 6000;
/** 摸到的牌湊成胡了、胡鈕卻還沒亮：等這麼久還是沒有，就是摸牌認錯了，照常打 */
const WIN_SOON = 3000;
/** 報聽後網站會自己打掉摸到的：等這麼久還沒打才自己點 */
const AUTO = 4000;
/** 在問要不要、卻沒有一個鈕亮著：鈕剛出現或剛被按下去，等這麼久才當成不能做 */
const UNLIT = 1500;
/** 選桌頁上沒有要的那一桌：畫面停著這麼久才捲（剛打開時還在載入） */
const SCROLL_AFTER = 1500;
/** 牌桌上的提示面板最多多久關一次 */
const CLOSE_EVERY = 10000;

/** 打摸到的那張；看不出是哪張是 '?' @param {string} tile @returns {Intent} */
const dropDrawn = (tile) => ({ type: 'discard', tile, ready: false, fromDrawn: true });
/** 問要不要時，有沒有哪個鈕亮著 @param {View['state']} state */
const anyLit = (state) => /** @type {const} */ (['chow', 'pong', 'kong', 'ready', 'win']).some((a) => litButton(state, a));
/** 這件事等了多久 @param {Memory} memory @param {string} key @param {number} now */
const waited = (memory, key, now) => now - (memory.waits[key] ?? now);

/** 手牌加摸牌湊成胡了 @param {View} view @param {import('./policies/index.js').Settings['isWin']} [isWin] */
const complete = ({ hand, drawn, melds, whole }, isWin = isComplete) => {
  const counts = whole && hand && drawn && drawn !== '?' ? countsOf([...hand, drawn]) : null;
  return counts != null && isWin(counts, (/** @type {string[]} */ (hand).length - 1) / 3);
};

/** 報聽之後：胡 → 槓 → 不要 → 摸什麼打什麼 @param {View} view @param {Memory} memory @param {ReadonlySet<string>} banned @param {import('./policies/index.js').Settings} settings @returns {Intent} */
function afterReady(view, memory, banned, { now, pace = 1, isWin, autoDrop }) {
  const { state, drawn, prompt } = view;
  if (!banned.has('win') && litButton(state, 'win')) return { type: 'win' };
  // 槓鈕不在固定位置、或版面被認成等別人出牌時，也要算（分數低的在這裡才用）
  if (litButton(state, 'kong')) {
    if (drawn && countIn(memory.ready?.tiles, drawn) === 3) { if (!banned.has('concealedKong')) return { type: 'concealedKong', tile: drawn }; } else if (!banned.has('addedKong')) return { type: 'addedKong', tile: drawn && drawn !== '?' ? drawn : null };
  }
  if (prompt === 'claim' && isHeld(state) && !anyLit(state)) return wait('已經按了，等別家決定');
  if (prompt === 'claim' && !banned.has('pass')) return anyLit(state) || waited(memory, 'unlit', now) >= UNLIT ? { type: 'pass', reason: '聽牌中' } : wait('按鈕還沒看清楚', 'unlit');
  if (drawn === '?' && waited(memory, 'covered', now) < COVERED * pace) return wait('摸到的牌還看不清楚', 'covered');
  if (prompt !== 'claim' && complete(view, isWin) && !banned.has('win') && waited(memory, 'winSoon', now) < WIN_SOON * pace) return wait('摸到能胡的牌，等胡鈕亮', 'winSoon');
  // 網站會自己打掉：不搶著點，等太久才自己來
  if (autoDrop && !anyLit(state) && waited(memory, 'autoDrop', now) < AUTO) return wait('等網站自己打掉', 'autoDrop');
  if (drawn) return dropDrawn(drawn);
  // 輪到自己卻一直看不到摸到的牌：打最右邊那格。不是輪到自己就一直等
  return prompt !== 'turn' ? wait('等摸牌') : waited(memory, 'covered', now) < COVERED * pace ? wait('等摸牌', 'covered') : dropDrawn('?');
}

/** 這麼多次捲之前、捲之後都看不到打得起的列（整頁都是暗的）：才當成捲到底了 */
const BLANK = 8, BLANK_FAST = 5;
/** 捲不動了：捲之後看到的跟捲之前一樣 @param {import('./memory.js').Scroll|null} last @param {string} rows @param {number} [blank] */
const ended = (last, rows, blank = BLANK) => last != null && last.rows === rows && (rows !== '' || last.blank >= blank);
/** 記下這次捲動 @param {import('./memory.js').Scroll|null} last @param {string} rows 捲之前看到哪幾列 @param {boolean} down @returns {import('./memory.js').Scroll} */
export const scrolled = (last, rows, down) => ({
  rows, down,
  turns: (last?.turns ?? 0) + (last && last.down !== down ? 1 : 0),
  blank: rows === '' && last?.rows === '' && last.down === down ? last.blank + 1 : 0,
  seenTop: last != null && (last.seenTop || (!last.down && down)),
  seenBottom: last != null && (last.seenBottom || (last.down && !down)),
});

/** 選桌頁：有要的那一桌就進，沒有就捲動清單找，捲不動了就換方向，兩頭都找過就停。要最大的桌時從最上面看起（重開程式時清單可能停在中間）；要最小的桌時第一次先捲到最下面看完整份（打得起的可能在最上面、也可能在最下面），之後記得是哪一桌就直接進 @param {View} view @param {Memory} memory @param {import('./policies/index.js').Settings} settings @returns {Intent} */
function pick({ state }, memory, { stakes, scroll, now }) {
  const table = tableFor(tablesOf(state), stakes), last = memory.scroll, min = stakes === 'min', end = ended(last, rowsKey(state), min ? BLANK_FAST : BLANK);
  const sure = typeof stakes !== 'string' || !scroll || (min ? (table && sameStakes(table.stakes, memory.lowest)) || last?.seenBottom || (end && last?.down) : memory.listTop || last?.seenTop || (end && !last?.down));
  if (table && sure) return { type: 'pickTable', stakes: table.stakes };
  if (!scroll || waited(memory, 'rows', now) < SCROLL_AFTER) return wait(table ? (min ? '先看清單最下面有沒有更小的桌' : '先看清單最上面有沒有更大的桌') : `找不到 ${stakesText(stakes)} 那一列，不點`, 'rows');
  if (end && last && last.turns > 0) return { type: 'wait', reason: `清單從頭到尾都沒有 ${stakesText(stakes)}（可能打不起；不到一圈的桌不打）：請看一下遊戲視窗`, key: 'rows', broke: true };
  return { type: 'scroll', down: last == null ? min || !table : end ? !last.down : last.down, ...(min ? { fast: true } : {}) };
}
/** 選桌清單現在看得到哪幾列、在哪裡 @param {View['state']} state */
export const rowsKey = (state) => tablesOf(state).map((t) => `${t.stakes.base}/${t.stakes.perTai}@${t.y}`).join(' ');

/** @param {View} view @param {Memory} memory @param {Phase} phase @param {Brain} brain @param {ReadonlySet<string>} banned @param {import('./policies/index.js').Settings} settings @returns {Intent} */
function propose(view, memory, phase, brain, banned, settings) {
  const { now, pace = 1 } = settings, { state } = view, has = (/** @type {import('./table-state.js').ButtonAction} */ a) => litButton(state, a) != null;
  switch (phase) {
    // 能不能再玩一局、要不要回去換桌由 G11 決定
    case 'matchEnd':
      if (settings.once) return has('back') ? { type: 'back' } : wait('只打一桌，等結算寄幣');
      return has('again') ? { type: 'again' } : has('back') ? { type: 'back' } : wait('找不到「再玩一局」');
    case 'result': case 'popup': return has('close') ? { type: 'close' } : wait('找不到關閉鈕');
    case 'lobby': return has('pickTable') ? { type: 'pickTable' } : wait('找不到選桌的鈕');
    case 'pick': return pick(view, memory, settings);
    case 'unknown': return wait('認不得這個畫面，不點');
    case 'waiting': case 'handEnd': return has('close') && !banned.has('close') ? { type: 'close' } : wait('等別人');
    case 'ready': return afterReady(view, memory, banned, settings);
  }
  if (phase !== 'claim' && has('close') && !banned.has('close')) return { type: 'close' };
  // 胡：能胡一定胡（真的能胡由 G1、G2 確認）；靠字形認出來的門檻低一點
  const done = phase === 'myTurn' && !banned.has('win') && complete(view, settings.isWin);
  if (!banned.has('win') && (litButton(state, 'win', SURE) || litButton(state, 'win')?.byText || (done && has('win')))) return { type: 'win' };
  // 別的鈕已經亮了就不用等：能胡的話胡鈕會一起亮
  if (done && !anyLit(state) && waited(memory, 'winSoon', now) < (settings.winSoon ?? WIN_SOON) * pace) return wait('摸到能胡的牌，等胡鈕亮', 'winSoon');
  if (phase === 'claim') {
    // 別人打的能槓就一定也能碰：只有槓亮著，是自己摸到第四張、摸牌還沒看清楚。這時當成別人打的，會把暗槓按成「不要」
    if (litButton(state, 'kong', SURE) && !has('pong') && !view.drawn && waited(memory, 'kongOnly', now) < UNLIT) return wait('只有槓亮著，等看清楚摸到什麼', 'kongOnly');
    const any = /** @type {const} */ (['chow', 'pong', 'kong']).some((a) => litButton(state, a, SURE));
    if (any) return brain.claim(view, memory);
    if (isHeld(state) && !anyLit(state)) return wait('已經按了，等別家決定');
    return anyLit(state) || waited(memory, 'unlit', now) >= UNLIT ? { type: 'pass', reason: '不能胡' } : wait('按鈕還沒看清楚', 'unlit');
  }
  // 摸到的牌看不到、手牌讀不全：等太久就打最右邊那格（吃碰後沒有摸牌，那格不一定有牌，再等）
  const late = waited(memory, 'unsure', now) >= UNSURE * pace;
  if (!view.drawn && phase === 'myTurn') return late ? dropDrawn('?') : wait('等摸牌出現', 'unsure');
  if (!view.whole || view.drawn === '?') return view.drawn && late ? dropDrawn(view.drawn) : wait('手牌還沒讀清楚', 'unsure');
  return brain.turn(view, memory, banned) ?? wait('算不出能做什麼');
}

/**
 * @param {{view:View, memory:Memory, phase:Phase, brain:Brain, settings:import('./policies/index.js').Settings}} o
 * @returns {{intent:Intent, changed:Changed[]}}
 */
export function decide({ view, memory, phase, brain, settings }) {
  /** @type {Changed[]} */
  const changed = [];
  /** @type {Set<string>} */
  // 只顯示建議時不提「關掉提示面板」：關不掉，還會擋住真正要給的建議
  const banned = new Set(settings.live === false || (memory.closedAt != null && settings.now - memory.closedAt < CLOSE_EVERY) ? ['close'] : []);
  for (let round = 0; round < 6; round++) {
    const first = propose(view, memory, phase, brain, banned, settings);
    /** @type {Intent|null} */
    let intent = first;
    for (const p of INTENT_POLICIES) {
      const next = p.apply(intent, view, memory, settings);
      if (next !== intent) changed.push({ id: p.id, from: intent, to: next });
      intent = next;
      if (!intent) break;
    }
    if (intent) return { intent, changed };
    banned.add(first.type);
  }
  return { intent: wait('每個動作都被保護規則擋下'), changed };
}

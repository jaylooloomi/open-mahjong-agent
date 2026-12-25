// @ts-check
/**
 * 從畫面還原的牌局算出你現在能做的動作（同 src/core/taiwan/engine.js 的 computeTurnOptions／computeClaimOptions，
 * 只用你看得到的資訊）。畫面上動作鈕亮哪幾顆，用來確認現在是不是在等你決定。
 */
import { isComplete, waitingKinds } from '../../core/analysis.js';
import { DEFAULT_RULES } from '../../core/taiwan/rules.js';
import { countsOfIds, kindOf, rankOf } from '../../core/tiles.js';
import { EMPTY } from '../recognize.js';

/** @typedef {import('../../core/contracts.js').Observation} Observation */
/** @typedef {import('../../core/contracts.js').DecisionRequest} DecisionRequest */
/** @typedef {import('../../core/contracts.js').Action} Action */
/** @typedef {import('../../core/taiwan/rules.js').Rules} Rules */
/** @typedef {import('../recognize.js').ScreenState} ScreenState */

/**
 * 畫面上亮著（能按）的動作鈕。
 * @param {ScreenState} s
 * @returns {Set<string>} chow／pong／kong／ready／win／cancel
 */
export function litButtons(s) {
  /** @type {Set<string>} */
  const out = new Set();
  const names = { 吃: 'chow', 碰: 'pong', 槓: 'kong', 聽: 'ready', 胡: 'win', 自摸: 'win', 補聽: 'ready', 補槓: 'kong' };
  for (const [key, label] of Object.entries(s.marks)) {
    if (!/^(btn|hint|late)\./.test(key) || label === EMPTY || label.endsWith('-')) continue;
    const name = names[/** @type {keyof typeof names} */ (label)];
    if (name) out.add(name);
  }
  if (s.marks.cancel && s.marks.cancel !== EMPTY) out.add('cancel');
  return out;
}

/**
 * 輪到你打牌時的合法動作。
 * @param {Observation} obs
 * @param {{kind:'chow'|'pong', claimed:number, base:number}|null} myClaim 你剛吃碰（還沒打牌）
 * @param {{loose?: boolean, rules?: Rules}} [o]
 * @returns {DecisionRequest|null}
 */
export function turnRequest(obs, myClaim, { loose = false, rules = DEFAULT_RULES } = {}) {
  const me = obs.seats[0];
  const hand = /** @type {number[]} */ (me.hand);
  const all = me.drawn != null ? [...hand, me.drawn] : [...hand];
  // loose：張數對不上也照認到的手牌給選項（看畫面等太久時的重新判斷；只會有打牌選項多或少）
  if (all.length !== 17 - 3 * me.melds.length && !(loose && all.length > 0 && all.length % 3 === 2)) return null;
  const counts = countsOfIds(all);
  const need = 5 - me.melds.length;
  /** @type {Action[]} */
  const options = [];
  if (!myClaim && isComplete(counts, need)) options.push({ type: 'tsumo' });
  // 聽牌後也能槓，只要槓完聽的牌不變（同 engine 的 kongKeepsWaits）
  const own = countsOfIds([...all, ...me.melds.flatMap((m) => m.tiles).filter((id) => id != null)]);
  const keepsWaits = (/** @type {number} */ k, /** @type {'concealed'|'added'} */ type) => {
    if (!me.ready.declared) return true;
    const before = waitingKinds(countsOfIds(hand), need, own);
    const after = countsOfIds(all);
    after[k] -= type === 'concealed' ? 4 : 1;
    const waits = waitingKinds(after, type === 'concealed' ? need - 1 : need, own);
    return waits.length > 0 && waits.length === before.length && waits.every((x, i) => x === before[i]);
  };
  if (!(myClaim && rules.forbidKongAfterClaim) && obs.wall.drawable >= 2) {
    for (let k = 0; k < 34; k++) if (counts[k] === 4 && keepsWaits(k, 'concealed')) options.push({ type: 'concealedKong', kind: k });
    for (const m of me.melds) {
      const k = kindOf(m.tiles[0]);
      if (m.type === 'pong' && counts[k] >= 1 && keepsWaits(k, 'added')) options.push({ type: 'addedKong', kind: k });
    }
  }
  /** @type {Set<number>} */
  const forbidden = new Set();
  if (myClaim && rules.forbidSwapCalling) {
    forbidden.add(myClaim.claimed);
    if (myClaim.kind === 'chow') {
      const k = myClaim.claimed;
      if (k === myClaim.base && rankOf(k) + 3 <= 9) forbidden.add(k + 3);
      if (k === myClaim.base + 2 && rankOf(k) - 3 >= 1) forbidden.add(k - 3);
    }
  }
  const candidates = me.ready.declared && me.drawn != null ? [me.drawn] : all;
  let legal = candidates.filter((id) => !forbidden.has(kindOf(id)));
  if (!legal.length) legal = candidates;
  for (const id of legal) options.push({ type: 'discard', tile: id });
  if (rules.allowReady && !me.ready.declared) {
    const meldIds = me.melds.flatMap((m) => m.tiles).filter((x) => x != null);
    /** @type {Map<number, boolean>} */
    const byKind = new Map();
    for (const id of legal) {
      const k = kindOf(id);
      if (!byKind.has(k)) {
        counts[k]--;
        const visible = countsOfIds(/** @type {number[]} */ (meldIds));
        for (let i = 0; i < 34; i++) visible[i] += counts[i];
        byKind.set(k, waitingKinds(counts, need, visible).length > 0);
        counts[k]++;
      }
      if (byKind.get(k)) options.push({ type: 'discard', tile: id, ready: true });
    }
  }
  return { kind: 'turn', seat: 0, options, tile: null, fromSeat: null, forbiddenDiscards: candidates.filter((id) => !legal.includes(id)) };
}

/**
 * 別家打出一張、你可以吃碰槓胡時的合法動作。
 * @param {Observation} obs @param {number} from 打出的人 @param {number} tile 那張牌的 id @param {{rules?: Rules}} [o]
 * @returns {DecisionRequest|null}
 */
export function claimRequest(obs, from, tile, { rules = DEFAULT_RULES } = {}) {
  const me = obs.seats[0];
  const counts = countsOfIds(/** @type {number[]} */ (me.hand));
  const need = 5 - me.melds.length;
  const k = kindOf(tile);
  /** @type {Action[]} */
  const options = [];
  counts[k]++;
  if (isComplete(counts, need)) options.push({ type: 'ron' });
  counts[k]--;
  if (!me.ready.declared && obs.wall.drawable > rules.endgameClaimLimit) {
    if (counts[k] >= 2) options.push({ type: 'pong' });
    if (counts[k] >= 3 && obs.wall.drawable >= 2 && !(rules.forbidKongFromUpper && from === 3)) options.push({ type: 'kong' });
    if (from === 3 && k < 27) {
      const r = k % 9;
      for (const base of [k - 2, k - 1, k]) {
        const baseRank = r - (k - base);
        if (baseRank < 0 || baseRank > 6) continue;
        const others = [base, base + 1, base + 2].filter((x) => x !== k);
        if (others.every((x) => counts[x] >= 1)) options.push({ type: 'chow', base });
      }
    }
  }
  if (!options.length) return null;
  options.push({ type: 'pass' });
  return { kind: 'claim', seat: 0, options, tile, fromSeat: from, forbiddenDiscards: [] };
}

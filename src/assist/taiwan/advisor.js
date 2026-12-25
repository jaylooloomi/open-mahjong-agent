// @ts-check
/**
 * 看畫面給建議：辨識 → 連續兩張一樣才算穩定 → 串成牌局 → 輪到你時問電腦打法（不看牌模式）該怎麼做。
 * 只依賴像素；跟畫面怎麼來的（瀏覽器畫布、螢幕截圖）無關。
 */
import { createBot } from '../../ai/taiwan/bots.js';
import { DEFAULT_RULES } from '../../core/taiwan/rules.js';
import { NAMES, kindOf } from '../../core/tiles.js';
import { claimRequest, litButtons, turnRequest } from './legal.js';
import { HIDDEN, recognize } from '../recognize.js';
import { Tracker } from './tracker.js';

/** @typedef {import('../recognize.js').ScreenState} ScreenState */
/** @typedef {import('../recognize.js').Templates} Templates */
/** @typedef {import('../image.js').Image} Image */
/** @typedef {import('../../core/contracts.js').Action} Action */
/** @typedef {import('../../core/contracts.js').DecisionRequest} DecisionRequest */

/**
 * @typedef {Object} Advice
 * @property {'turn'|'claim'} kind
 * @property {Action} action
 * @property {string} text                     給人看的建議，例如「打 五萬」「碰」「不要」
 * @property {DecisionRequest} request         從畫面推出的合法動作
 * @property {ScreenState} state               給這個建議時的畫面
 */

/** 兩張辨識結果是不是一樣（只比會影響判斷的部分） @param {ScreenState} a @param {ScreenState} b */
export function sameState(a, b) {
  // 連莊字、圈風字不比：沒有莊家的角落，連莊字會在「1」與空白之間跳，畫面就永遠不穩定
  const marks = (/** @type {ScreenState} */ s) => Object.entries(s.marks).filter(([k]) => !k.startsWith('streak') && !k.startsWith('round.'));
  // 牌河只比張數：牌河某一格被動畫壓到時，認到的牌會在兩三種之間跳，畫面就一直不穩定、遲遲不點（牌的內容 Tracker 會照畫面修正）
  const key = (/** @type {ScreenState} */ s) => JSON.stringify([s.hand, s.drawn, s.melds, s.rivers.map((r) => r.length), s.pop, s.flowers.map((f) => f.length), marks(s)]);
  return key(a) === key(b);
}

export class Advisor {
  /**
   * @param {Templates} templates
   * @param {{style?: string|object, rules?: import('../../core/taiwan/rules.js').Rules}} [o]  style：電腦打法（BOT_STYLES 的名稱，或要覆寫的參數）；rules：牌局規則，決定哪些動作合法
   */
  constructor(templates, { style = 'standard', rules = DEFAULT_RULES } = {}) {
    this.templates = templates;
    this.style = style;
    this.rules = rules;
    this.tracker = new Tracker({ rules });
    this.bot = createBot('standard', { style });
    /** @type {ScreenState|null} */
    this.prev = null;
    /** @type {Advice|null} */
    this.advice = null;
    this.handNumber = this.tracker.handNumber;
  }

  /**
   * 看一張畫面。
   * @param {Image} img @param {{sx:number, sy:number, ox?:number, oy?:number}} map
   * @returns {{state: ScreenState, stable: boolean, advice: Advice|null}}
   */
  look(img, map) {
    const state = recognize(img, map, this.templates);
    this.tracker.seePop(state);
    const stable = this.prev != null && sameState(this.prev, state);
    this.prev = state;
    if (stable) {
      this.tracker.update(state);
      if (this.tracker.handNumber !== this.handNumber) {
        this.handNumber = this.tracker.handNumber;
        this.bot = createBot('standard', { style: this.style });
      }
      this.advice = this.decide(state);
    }
    return { state, stable, advice: this.advice };
  }

  /**
   * @param {ScreenState} s
   * @param {{loose?: boolean}} [o]  loose：張數對不上也照認到的手牌判斷
   * @returns {Advice|null}
   */
  decide(s, { loose = false } = {}) {
    const lit = litButtons(s);
    const obs0 = this.tracker.observation();
    /** @type {DecisionRequest|null} */
    let req = null;
    /** @type {any} 推回剛摸那張後的 Observation */
    let obsGuess = null;
    const othersTile = s.pop && s.pop.position !== 0 && s.pop.label !== HIDDEN;
    // 搶槓的「胡」是發光的粉紅鈕，認成暗的；別家的牌亮著大圖、只剩「取消」亮著時，能做的只有胡
    const robKong = othersTile && lit.size === 1 && lit.has('cancel');
    if (othersTile && (robKong || lit.has('chow') || lit.has('pong') || lit.has('kong') || lit.has('win'))) {
      const last = obs0.lastDiscard;
      if (last && !robKong) req = claimRequest(obs0, last.seat, last.tile, { rules: this.rules });
      // 胡鈕亮著，但手牌、副露沒認準而算不出能胡：照畫面直接建議胡（同自摸）
      if ((lit.has('win') || robKong) && !req?.options.some((o) => o.type === 'ron')) {
        const ron = /** @type {Action} */ ({ type: 'ron' });
        req = /** @type {DecisionRequest} */ ({ kind: robKong ? 'robKong' : 'claim', seat: 0, options: [ron, { type: 'pass' }], tile: last?.tile ?? null, fromSeat: last?.seat ?? null, forbiddenDiscards: [] });
        return { kind: 'claim', action: ron, text: describe(ron, req), request: req, state: s };
      }
    } else {
      req = turnRequest(obs0, this.tracker.myClaim, { loose, rules: this.rules });
      // 槓鈕亮著、剛摸的那張停在歪斜的摸牌動畫認不到（手牌少一張）：從能槓的牌推回摸到哪張
      if (!req && lit.has('kong') && obs0.seats[0].drawn == null) {
        const me = obs0.seats[0];
        const hand = /** @type {number[]} */ (me.hand);
        const used = new Set([...hand, ...me.melds.flatMap((m) => m.tiles)]);
        const kinds = new Set(me.melds.filter((m) => m.type === 'pong').map((m) => kindOf(/** @type {number} */ (m.tiles[0]))));
        for (let k = 0; k < 34; k++) if (hand.filter((id) => kindOf(id) === k).length === 3) kinds.add(k);
        // 第四張已經在牌河或別家副露看得到的，就不可能是剛摸的
        const seen = new Array(34).fill(0);
        for (const p of obs0.seats) {
          for (const d of p.discards) if (!d.claimed) seen[kindOf(d.tile)]++;
          if (p.seat !== 0) for (const m of p.melds) for (const id of m.tiles) if (id != null) seen[kindOf(id)]++;
        }
        for (const k of [...kinds].filter((x) => seen[x] === 0)) {
          const id = [0, 1, 2, 3].map((i) => k * 4 + i).find((x) => !used.has(x));
          if (id == null) continue;
          const guess = { ...obs0, seats: obs0.seats.map((p, i) => (i === 0 ? { ...p, drawn: id, hasDrawnTile: true } : p)) };
          const r = turnRequest(guess, this.tracker.myClaim, { loose, rules: this.rules });
          if (r && r.options.some((o) => (o.type === 'concealedKong' || o.type === 'addedKong') && o.kind === k)) {
            req = r;
            obsGuess = guess;
            break;
          }
        }
      }
      // 自摸時剛摸的那張有特效（歪一邊、不在固定位置），常認不出來、張數對不上：自摸鈕亮著就直接建議自摸
      if (!req && Object.values(s.marks).includes('自摸')) {
        const tsumo = /** @type {Action} */ ({ type: 'tsumo' });
        req = /** @type {DecisionRequest} */ ({ kind: 'turn', seat: 0, options: [tsumo], tile: null, fromSeat: null, forbiddenDiscards: [] });
        return { kind: 'turn', action: tsumo, text: describe(tsumo, req), request: req, state: s };
      }
    }
    if (!req) return null;
    // 輪到你時，畫面上沒亮的鈕（槓、自摸）不能按：不列進選項，免得建議了點不到
    if (req.kind === 'turn') {
      const options = req.options.filter((o) => !((o.type === 'concealedKong' || o.type === 'addedKong') && !lit.has('kong')) && !(o.type === 'tsumo' && !lit.has('win')));
      if (options.some((o) => o.type === 'discard')) req = { ...req, options };
    }
    const obs = obsGuess ? { ...obsGuess, request: req } : this.tracker.observation({ request: req });
    const action = this.bot.decide(obs, req);
    return { kind: req.kind === 'claim' ? 'claim' : 'turn', action, text: describe(action, req), request: req, state: s };
  }
}

/**
 * @param {Action} a @param {DecisionRequest} req
 */
export function describe(a, req) {
  switch (a.type) {
    case 'discard': return `打 ${NAMES[kindOf(a.tile)]}${a.ready ? '，宣告聽牌' : ''}`;
    case 'tsumo': return '自摸';
    case 'ron': return '胡';
    case 'pong': return '碰';
    case 'kong': return '槓';
    case 'chow': return `吃（${NAMES[a.base]}${NAMES[a.base + 1]}${NAMES[a.base + 2]}）`;
    case 'concealedKong': return `暗槓 ${NAMES[a.kind]}`;
    case 'addedKong': return `加槓 ${NAMES[a.kind]}`;
    case 'pass': return req.kind === 'claim' ? '不要（按取消）' : '過';
    default: return a.type;
  }
}

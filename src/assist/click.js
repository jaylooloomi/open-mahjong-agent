// @ts-check
/**
 * 自動點擊（第二版）：把電腦的決定換成「依序要點哪裡」（1150×720 邏輯座標）。
 * 只看畫面辨識結果（亮著哪顆鈕、手牌在哪格）與建議；沙盒的點法：
 * - 打牌：點那張牌（預設點一下就打；設定成兩下時，第一下只會選起，assist.js 看畫面沒變會再點一次）
 * - 打牌並宣告聽牌：先按「聽」（或「補聽」），再點那張牌
 * - 碰、胡、自摸：按那顆鈕
 * - 吃、槓：按鈕；有好幾種吃法（槓法）時會跳出選項框，再點第幾個（順序同引擎：吃依最小那張由小到大）
 * - 不要：按「取消」
 */
import { kindOf, LABELS } from '../core/tiles.js';
import { ACTION_BAR } from '../view/layout.js';
import * as G from './geometry.js';
import { EMPTY, MARKS } from './recognize.js';

/** @typedef {import('./recognize.js').ScreenState} ScreenState */
/** @typedef {import('../core/contracts.js').Action} Action */
/** @typedef {import('../core/contracts.js').DecisionRequest} DecisionRequest */
/** @typedef {{x:number, y:number, what:string}} ClickStep  邏輯座標的點 */

const BUTTON_NAMES = { 吃: 'chow', 碰: 'pong', 槓: 'kong', 聽: 'ready', 胡: 'win', 自摸: 'win', 補聽: 'ready', 補槓: 'kong' };

/**
 * 畫面上亮著的那顆鈕的中心（三種排法都看）。
 * @param {ScreenState} s @param {'chow'|'pong'|'kong'|'ready'|'win'|'cancel'} name
 * @returns {{x:number, y:number}|null}
 */
export function buttonCenter(s, name) {
  /** @param {{x:number, y:number, w:number, h:number}} r */
  const center = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  if (name === 'cancel') return s.marks.cancel && s.marks.cancel !== EMPTY ? center(MARKS.cancel.rect) : null;
  for (const [key, label] of Object.entries(s.marks)) {
    if (!/^(btn|hint|late)\./.test(key) || label === EMPTY || label.endsWith('-')) continue;
    if (BUTTON_NAMES[/** @type {keyof typeof BUTTON_NAMES} */ (label)] === name) return center(MARKS[key].rect);
  }
  // 搶槓的「胡」是發光的粉紅鈕，會認成暗的「胡-」：要胡時照樣點它
  if (name === 'win' && s.marks['btn.win'] === '胡-') return center(MARKS['btn.win'].rect);
  return null;
}

/**
 * 選項框（吃法、槓法）第 index 個的中心：同 scene.js 的 variants() 排法。
 * @param {number[]} sizes 每個選項幾張牌（吃 3、槓 4） @param {number} index
 */
export function variantCenter(sizes, index) {
  const V = ACTION_BAR.variants;
  const widths = sizes.map((n) => V.pad * 2 + V.tileW + (n - 1) * V.step);
  const total = widths.reduce((a, b) => a + b, 0) + V.gap * (widths.length - 1);
  let x = Math.min(V.cx - total / 2, V.right - total);
  for (let i = 0; i < index; i++) x += widths[i] + V.gap;
  return { x: x + widths[index] / 2, y: V.top + V.h / 2 };
}

/**
 * 手牌裡那張牌的中心（同種牌取最右邊那張；剛摸的那張優先）。
 * @param {ScreenState} s @param {number} kind
 */
export function tileCenter(s, kind) {
  const label = LABELS[kind];
  if (s.drawn === label) {
    const d = G.drawnSlot();
    return { x: d.x + d.w / 2, y: d.y + d.h / 2 };
  }
  const i = s.hand.lastIndexOf(label);
  if (i < 0) return null;
  const r = G.handSlots(s.melds[0].length, s.hand.length)[i];
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/**
 * 依序要點的地方。做不到（畫面上找不到那顆鈕或那張牌）時回傳 null。
 * @param {Action} action @param {DecisionRequest} req @param {ScreenState} s
 * @returns {ClickStep[]|null}
 */
export function clickPlan(action, req, s) {
  /** @type {ClickStep[]} */
  const steps = [];
  /** @param {'chow'|'pong'|'kong'|'ready'|'win'|'cancel'} name */
  const button = (name) => {
    const c = buttonCenter(s, name);
    if (!c) return false;
    steps.push({ ...c, what: name });
    return true;
  };
  switch (action.type) {
    case 'discard': {
      if (action.ready && !button('ready')) return null;
      const c = tileCenter(s, kindOf(action.tile));
      if (!c) return null;
      steps.push({ ...c, what: `tile ${LABELS[kindOf(action.tile)]}` });
      return steps;
    }
    case 'pong':
      return button('pong') ? steps : null;
    case 'ron':
    case 'tsumo':
      return button('win') ? steps : null;
    case 'pass':
      return req.kind === 'claim' && button('cancel') ? steps : null;
    case 'chow': {
      if (!button('chow')) return null;
      const chows = req.options.filter((o) => o.type === 'chow');
      if (chows.length > 1) {
        const i = chows.findIndex((o) => /** @type {{base:number}} */ (o).base === action.base);
        steps.push({ ...variantCenter(chows.map(() => 3), Math.max(0, i)), what: `variant ${i}` });
      }
      return steps;
    }
    case 'kong':
    case 'concealedKong':
    case 'addedKong': {
      if (!button('kong')) return null;
      const kongs = req.options.filter((o) => o.type === 'kong' || o.type === 'concealedKong' || o.type === 'addedKong');
      if (kongs.length > 1) {
        const same = (/** @type {Action} */ o) => o.type === action.type && (o.type === 'kong' || /** @type {{kind:number}} */ (o).kind === /** @type {{kind:number}} */ (action).kind);
        const i = kongs.findIndex(same);
        steps.push({ ...variantCenter(kongs.map(() => 4), Math.max(0, i)), what: `variant ${i}` });
      }
      return steps;
    }
    default:
      return null;
  }
}

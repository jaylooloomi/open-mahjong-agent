// @ts-check
/**
 * 看畫面打牌：每一種麻將一筆。主控只照這個介面用，不知道是哪一種；網站在轉接層寫 game（不寫就是台灣麻將）。
 * 加一種麻將：寫好 src/live/<包>/、src/assist/<包>/，在這裡登記。
 */
import { createRules } from '../core/taiwan/rules.js';
import { createRules as createRiichiRules } from '../core/riichi/rules.js';
import { isComplete, waits } from '../core/riichi/shape.js';
import * as riichi from './riichi/brain.js';
import { RIICHI_FIELDS } from './table-state.js';
import { claimedTile, createBrain, mostDraws } from './taiwan/brain.js';

/** 手牌湊成了、胡鈕卻沒亮：多半是沒有役，等這麼久就照常打 */
const NO_YAKU = 800;

/**
 * @typedef {Object} LiveGame
 * @property {number} hand  手牌滿的時候幾張（不含摸牌）
 * @property {boolean} [stakes]  桌子有沒有分底台；false 是沒有
 * @property {readonly import('./table-state.js').Field[]} [reads]  每張截圖還要多讀哪些
 * @property {(counts:number[], need:number) => boolean} [isWin]  湊成胡了沒（沒寫就是幾組加一對）
 * @property {(counts:number[], need:number, used:number[]) => number[]} [waits]  聽哪些牌（沒寫就是幾組加一對）
 * @property {number} [winSoon]  湊成了、胡鈕卻沒亮，最多等多久（毫秒）：沒有役就不會亮的玩法不用等那麼久
 * @property {(overrides?: any) => any} createRules
 * @property {(options?: any) => import('./decide.js').Brain} createBrain
 * @property {(view: import('./view.js').View) => {tile:string, from:number}|null} claimedTile  別人打的是哪一張
 * @property {number} mostDraws  剩餘張數加上牌河最多會是幾張（超過就是換局了）
 */

/** @type {Readonly<Record<string, Readonly<LiveGame>>>} */
export const LIVE_GAMES = Object.freeze({
  taiwan: Object.freeze({ hand: 16, createRules, createBrain, claimedTile, mostDraws }),
  riichi: Object.freeze({
    hand: 13, stakes: false, reads: RIICHI_FIELDS, createRules: createRiichiRules, createBrain: riichi.createBrain, claimedTile: riichi.claimedTile, mostDraws: riichi.mostDraws, winSoon: NO_YAKU,
    isWin: (/** @type {number[]} */ counts, /** @type {number} */ need) => isComplete(Uint8Array.from(counts), need),
    // 手上和副露已經用掉四張的，不可能再來
    waits: (/** @type {number[]} */ counts, /** @type {number} */ need, /** @type {number[]} */ used) => waits(Uint8Array.from(counts), need).filter((k) => used[k] < 4),
  }),
});

/** @param {string} [id] */
export function liveGame(id = 'taiwan') {
  if (!Object.hasOwn(LIVE_GAMES, id)) throw new RangeError(`還不會看畫面打這種麻將：${id}`);
  return LIVE_GAMES[id];
}

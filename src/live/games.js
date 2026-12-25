// @ts-check
/**
 * 看畫面打牌：每一種麻將一筆。主控只照這個介面用，不知道是哪一種；網站在轉接層寫 game（不寫就是台灣麻將）。
 * 加一種麻將：寫好 src/live/<包>/、src/assist/<包>/，在這裡登記。
 */
import { createRules } from '../core/taiwan/rules.js';
import { claimedTile, createBrain, mostDraws } from './taiwan/brain.js';

/**
 * @typedef {Object} LiveGame
 * @property {(overrides?: any) => any} createRules
 * @property {(options?: any) => import('./decide.js').Brain} createBrain
 * @property {(view: import('./view.js').View) => {tile:string, from:number}|null} claimedTile  別人打的是哪一張
 * @property {number} mostDraws  剩餘張數加上牌河最多會是幾張（超過就是換局了）
 */

/** @type {Readonly<Record<string, Readonly<LiveGame>>>} */
export const LIVE_GAMES = Object.freeze({ taiwan: Object.freeze({ createRules, createBrain, claimedTile, mostDraws }) });

/** @param {string} [id] */
export function liveGame(id = 'taiwan') {
  if (!Object.hasOwn(LIVE_GAMES, id)) throw new RangeError(`還不會看畫面打這種麻將：${id}`);
  return LIVE_GAMES[id];
}

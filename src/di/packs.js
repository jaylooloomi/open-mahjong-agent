// @ts-check
/**
 * 規則包：每一種麻將一包，各自有規則、牌局、電腦打法。
 *
 *   src/core/、src/ai/ 直接放的檔案    每一種麻將都能用（牌、亂數、向聽、介面）
 *   src/core/<包>/、src/ai/<包>/       只屬於那一種麻將
 *
 * 包跟包之間不互相引用（test/architecture.test.js 會檢查），所以改日本麻將不會動到台灣麻將。
 * 加一種麻將：寫好那兩個資料夾，在這裡登記一筆；其餘程式只照介面用，不必知道是哪一種。
 */
import { BOT_STYLES, createBot } from '../ai/taiwan/bots.js';
import { Match } from '../core/taiwan/match.js';
import { createRules } from '../core/taiwan/rules.js';

/**
 * @typedef {Object} GamePack
 * @property {string} id
 * @property {string} name
 * @property {(overrides?: any) => any} createRules       合併並檢查規則
 * @property {(options: any) => any} createMatch          一將（一場）；介面見 core/taiwan/match.js 的 Match
 * @property {(kind: string, options: any) => any} createBot
 * @property {readonly string[]} botKinds                 有哪幾種電腦打法
 */

/** @type {Readonly<Record<string, Readonly<GamePack>>>} */
export const PACKS = Object.freeze({
  taiwan: Object.freeze({
    id: 'taiwan', name: '台灣麻將', createRules, createMatch: (/** @type {any} */ options) => new Match(options),
    createBot, botKinds: Object.freeze(['standard', 'basic', 'random', ...Object.keys(BOT_STYLES)]),
  }),
});

export const DEFAULT_GAME = 'taiwan';

/** @param {string} id */
export function packOf(id) {
  if (!Object.hasOwn(PACKS, id)) throw new RangeError(`沒有這種麻將：${id}（有 ${Object.keys(PACKS).join('、')}）`);
  return PACKS[id];
}

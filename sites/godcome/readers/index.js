// @ts-check
/**
 * 全部讀取器。大多直接呼叫就好；要跟牌面樣板比的比較慢（SLOW），可以丟到背景執行緒（worker.js）。
 * 每個讀取器都是「一張截圖 → 讀到什麼」，不記得上一張。
 */
import { loadTiles } from '../templates.js';
import { layout } from '../layout.js';
import { readHand } from './hand.js';
import { readOwnMelds } from './own-melds.js';
import { readPop, readPopSpot } from './pop.js';
import { makeRiverReader } from './rivers.js';
import { readSideMelds } from './side-melds.js';
import { readTopMelds } from './top-melds.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {{tiles: import('../../../src/vision/tiles.js').TileTemplates, rivers: ReturnType<typeof makeRiverReader>}} Context  牌面樣板（用到才載入） */

/** @param {string|null} [cacheDir] 樣板快取放哪（沒給就每次重學，要好幾秒） @returns {Context} */
export function makeContext(cacheDir = null) {
  /** @type {Context['tiles']|null} */
  let tiles = null;
  /** @type {Context['rivers']|null} */
  let rivers = null;
  return {
    get tiles() { return (tiles ??= loadTiles(cacheDir)); },
    get rivers() { return (rivers ??= makeRiverReader(layout.rivers.faces.map(({ from, h }) => loadTiles(cacheDir, { from, h })))); },
  };
}

/** 要比牌面樣板的讀取器。副露依座位：0 自己、1 下家（右）、2 對家（上）、3 上家（左） */
export const SLOW = {
  hand: (/** @type {Context} */ c, /** @type {Image} */ im) => readHand(c.tiles, im),
  melds0: (/** @type {Context} */ c, /** @type {Image} */ im) => readOwnMelds(c.tiles, im),
  melds1: (/** @type {Context} */ c, /** @type {Image} */ im) => readSideMelds(c.tiles, im, 'right'),
  melds2: (/** @type {Context} */ c, /** @type {Image} */ im) => readTopMelds(c.tiles, im),
  melds3: (/** @type {Context} */ c, /** @type {Image} */ im) => readSideMelds(c.tiles, im, 'left'),
  rivers: (/** @type {Context} */ c, /** @type {Image} */ im) => c.rivers(im),
  pop: (/** @type {Context} */ c, /** @type {Image} */ im) => readPop(c.tiles, im),
  popSpot: (/** @type {Context} */ c, /** @type {Image} */ im) => readPopSpot(c.tiles, im),
};
/** @typedef {keyof typeof SLOW} SlowField */

export { edgeLights, readHandWith, stripKey } from './hand.js';
export { badgeScores, readyFrom } from './badges.js';
export { choiceBoxes, findLitBlob, findTsumo, hasBar, hasCancelAuto, hasHint, isReadyPressed, isWinColor, litAt, readBar, readyPressedScore } from './buttons.js';
export { readCoinsAway } from './coins-away.js';
export { findDealer, readDealer } from './dealer.js';
export { countOppFlowers, readOwnFlowers } from './flowers.js';
export { findAgain, findBack, findBigger, findClose, findPickCard, findPopup, lobbyScore, pickScore, stakesRows } from './lobby.js';
export { dealerFromSeatWind, readCoins, readRoundWind, readSeatWind, readStakes } from './status.js';
export { handRowTiles, hasDrawn, hasRedButtons, titleScore } from './table.js';
export { readWall } from './wall.js';

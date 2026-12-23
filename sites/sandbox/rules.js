// @ts-check
/** 沙盒：規則跟規則引擎的預設值一樣（底台、抽成可以在沙盒裡改，畫面上看不到，用預設值算）。沒有不確定的項目。 */
export const rules = Object.freeze({});

/** 畫面怎麼反應：毫秒 */
export const timing = Object.freeze({
  /** 每隔多久截一次圖 */
  poll: 120,
  /** 點擊偶爾會被吃掉：至少隔這麼久才再點一次 */
  retry: 700,
  /** 等「聽」鈕出現最多多久 */
  readyWait: 1000,
  /** 選吃法的框最多等多久 */
  choiceWait: 1500,
  /** 沙盒沒有大廳，用不到 */
  lobby: 3000,
});

/** 動畫中途的畫面會認錯：都要連續兩張一樣才動作。辨識本來就一次認完整張牌桌，所以每張都看（watch） */
export const defaults = Object.freeze({ autoClick: true, timing, stableFrames: Object.freeze({ claim: 2, turn: 2 }), minCoins: 0, watch: true });

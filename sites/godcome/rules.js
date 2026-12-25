// @ts-check
/**
 * 神來也：這個網站的規則與預設值。不確定的項目寫 null 並列在這裡；還有 null 時不得打開自動點擊。
 * 目前沒有不確定的項目。
 */

/** 交給 createRules()：只選 100 底 50 台的桌，贏家抽 15% */
export const rules = Object.freeze({ base: 100, perTai: 50, feePercent: 15 });

/** 畫面怎麼反應：毫秒 */
export const timing = Object.freeze({
  /** 每隔多久截一次圖 */
  poll: 150,
  /** 按鈕剛出現時還在動畫，按了可能沒反應：至少隔這麼久才再按一次 */
  retry: 700,
  /** 打牌從點下去到摸牌從畫面上消失要 1.1～1.8 秒（64 次：一半 1373、九成 1813）：太早再點一次是多點的 */
  discard: 1800,
  /** 等「聽」鈕出現最多多久 */
  readyWait: 1500,
  /** 多種吃法的選擇框最多等多久 */
  choiceWait: 2000,
  /** 同一個大廳、廣告、結算動作最少隔多久 */
  lobby: 3000,
  /** 選桌頁寫的：300 底以上的桌每手 3 秒，100、120 底是 6 秒 */
  fast: Object.freeze({ base: 300, pace: 0.6 }),
});

/** 出現吃碰選單時只要看到一張就動作（要搶時間）；其他狀況要連續兩張截圖一樣 */
export const stableFrames = Object.freeze({ claim: 1, turn: 2 });

/**
 * readyMin：聽的牌剩 5 張以上才按聽（使用者決定：4 張以下先不按，才有機會轉成聽更多張）。
 * foldDraws：剩餘張數 ÷ 4 < 還差幾張才聽牌，就不吃碰、只打安全牌（使用者決定：摸不到了就專心不放槍）。
 * low：寄幣比這個少、又一直進不了桌，就當作沒錢（實測 208 沒有打得起的桌）
 */
export const defaults = Object.freeze({ autoClick: true, timing, stableFrames, minCoins: 0, readyMin: 5, foldDraws: 1, low: 500 });

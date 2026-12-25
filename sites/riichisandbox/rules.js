// @ts-check
/** 日麻沙盒：規則就是引擎的預設值（雀魂段位場）。沒有不確定的項目。 */
export const rules = Object.freeze({});

/** 四家點數加上場上的立直棒一共多少、一根立直棒多少 */
export const ALL_POINTS = 100000, STICK_POINTS = 1000;

/** 畫面怎麼反應：毫秒 */
export const timing = Object.freeze({
  /** 每隔多久截一次圖 */
  poll: 120,
  /** 至少隔這麼久才再點一次 */
  retry: 900,
  /** 等「立直」鈕出現最多多久 */
  readyWait: 600,
  /** 選吃法的框最多等多久 */
  choiceWait: 1500,
  /** 結算面板的確認、再來一場：隔多久按一次 */
  lobby: 1000,
});

/** 每張截圖都認整張牌桌（watch）；立直後沙盒會自己摸切（autoDrop） */
export const defaults = Object.freeze({ autoClick: true, timing, stableFrames: Object.freeze({ claim: 2, turn: 2 }), minCoins: 0, watch: true, autoDrop: true });

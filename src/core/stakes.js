// @ts-check
/**
 * 大廳可以選的底台（底／每台）：由大到小，一將都是 1 圈。數字照影片的大廳（874.6 秒看得到前四列），之後幾列自己補。
 * 幣至少要底的 4 倍才玩得起（同一將結束時「金額不足」的門檻）。
 */
export const STAKES = Object.freeze([[50000, 20000], [30000, 10000], [12000, 4000], [5000, 2000], [2000, 500], [500, 200], [100, 20]]
  .map(([base, perTai]) => Object.freeze({ base, perTai })));

/** 大廳一次看得到幾列 */
export const STAKE_ROWS_VISIBLE = 4;

/** 選好底台之後淡成配桌的秒數（影片第 52306–52321 格） */
export const LOBBY_FADE_SECONDS = 0.25;

/** @param {{base:number}} stake @param {number} coins */
export const stakeAffordable = (stake, coins) => coins >= stake.base * 4;

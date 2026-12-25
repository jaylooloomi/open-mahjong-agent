// @ts-check
/** 回大廳選底台：哪一種麻將都一樣的部分；有哪些底台由規則包給 */

/** 大廳一次看得到幾列 */
export const STAKE_ROWS_VISIBLE = 4;

/** 選好底台之後淡成配桌的秒數（影片第 52306–52321 格） */
export const LOBBY_FADE_SECONDS = 0.25;

/** 幣至少要底的 4 倍才玩得起（同一將結束時「金額不足」的門檻） @param {{base:number}} stake @param {number} coins */
export const stakeAffordable = (stake, coins) => coins >= stake.base * 4;

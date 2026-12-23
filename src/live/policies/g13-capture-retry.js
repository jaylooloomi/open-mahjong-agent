// @ts-check
/** G13：截圖失敗（視窗被縮小）不結束程式：等 2 秒再試，第一次失敗與恢復各記一筆。 */
export const id = 'G13', title = '截圖失敗就等 2 秒再試', stage = 'capture';
const WAIT = 2000;

/** @template T @param {() => Promise<T>} capture @param {{sleep:(ms:number) => Promise<void>, log:(text:string) => void}} io @returns {Promise<T>} */
export async function withRetry(capture, { sleep, log }) {
  for (let fails = 0; ; fails++) {
    try {
      const got = await capture();
      if (fails) log('視窗恢復，繼續打');
      return got;
    } catch (e) {
      if (!fails) log(`截圖失敗（${/** @type {Error} */ (e).message}），每 2 秒再試；請不要把遊戲視窗縮小`);
      await sleep(WAIT);
    }
  }
}

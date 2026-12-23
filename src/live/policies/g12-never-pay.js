// @ts-check
/** G12：付費、儲值、升級 VIP 的按鈕一律不按：要點的地方落在付費鈕的範圍裡就不點。不知道付費鈕多大時，這個畫面什麼都不點。 */
export const id = 'G12', title = '付費鈕一律不按', stage = 'click';

/** @param {import('../table-state.js').Click[]|null} clicks @param {import('../table-state.js').TableState} state */
export function apply(clicks, state) {
  const pay = (state.buttons ?? []).filter((b) => b.action === 'buy');
  return clicks?.some((c) => pay.some((b) => !b.size || (Math.abs(c.x - b.x) <= b.size.w / 2 && Math.abs(c.y - b.y) <= b.size.h / 2))) ? null : clicks;
}

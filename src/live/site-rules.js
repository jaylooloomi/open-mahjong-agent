// @ts-check
/** 網站的規則（sites/<網站>/rules.js）換成牌局規則。還不確定的項目寫 null：先用預設值給建議，但不准自動點擊。 */
import { liveGame } from './games.js';

/** @typedef {import('./table-state.js').SiteAdapter} SiteAdapter */

/** 還不確定的項目，每一層都看（台數在 tai 裡），例如 ['base', 'tai.eightFlowers'] @param {object} rules @param {string} [at] @returns {string[]} */
export const unsureRules = (rules, at = '') => Object.entries(rules).flatMap(([k, v]) => (v == null ? [at + k] : typeof v === 'object' ? unsureRules(v, `${at}${k}.`) : []));

/** @param {object} rules @returns {any} */
const known = (rules) => Object.fromEntries(Object.entries(rules).filter(([, v]) => v != null).map(([k, v]) => [k, typeof v === 'object' ? known(v) : v]));
/** 補上預設值；名稱打錯、數值超出範圍會丟錯 @param {SiteAdapter['rules']} rules @param {string} [game] 哪一種麻將 */
export const rulesOf = (rules, game) => liveGame(game).createRules(known(rules));

/** 不准自動點擊的原因；可以點回 null @param {Pick<SiteAdapter, 'rules'|'defaults'>} adapter */
export function clickBan({ rules, defaults }) {
  const unsure = unsureRules(rules);
  if (unsure.length) return `還有不確定的規則：${unsure.join('、')}`;
  return defaults.autoClick ? null : '這個網站設定成不自動點擊';
}

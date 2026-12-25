// @ts-check
import { kindOf } from './tiles.js';

/** @typedef {import('./contracts.js').Observation} Observation */

/** 依 Observation 算出每種牌還看不到幾張 @param {Observation} obs @param {number} seat */
export function unseenCounts(obs, seat) {
  const seen = new Uint8Array(34);
  const mark = (/** @type {number|null} */ id) => {
    if (id === null) return;
    const k = kindOf(id);
    if (k < 34) seen[k]++;
  };
  // 自己的暗手，以及看得到的別家暗手（看四家手牌時）
  for (const s of obs.seats) {
    for (const id of s.hand ?? []) mark(id);
    mark(s.drawn);
  }
  for (const s of obs.seats) {
    for (const m of s.melds) for (const id of m.tiles) if (id !== null) mark(id);
    for (const d of s.discards) if (!d.claimed) mark(d.tile);
  }
  const unseen = new Uint8Array(34);
  for (let k = 0; k < 34; k++) unseen[k] = Math.max(0, 4 - seen[k]);
  return unseen;
}

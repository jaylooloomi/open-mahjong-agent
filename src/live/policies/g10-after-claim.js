// @ts-check
/** G10：吃碰後牌還在移動、手牌讀不全，用吃碰前的手牌扣掉用掉的兩張（只讀到 6 條、紅中就卡住，紅中被系統代打）。 */
import { sorted, takeOne, without } from '../table-state.js';

export const id = 'G10', title = '吃碰後手牌讀不全，用吃碰前的推算', stage = 'view';
/** 過了這麼久就不再推算 */
const LIMIT = 15000;

/** 吃碰之後手上剩的牌 @param {string[]} hand @param {string[]} tiles 那組副露 @param {string} claimed 拿別人的那張 @returns {string[]|null} */
export function restAfterClaim(hand, tiles, claimed) {
  /** @type {string[]|null} */
  let rest = [...hand];
  for (const t of without(tiles, claimed) ?? []) rest = rest && takeOne(rest, t);
  return rest && sorted(rest);
}

/**
 * @param {string[]|null} hand 這張截圖讀到的手牌 @param {string} drawn @param {import('../memory.js').Claim|null} claim @param {number} now
 * @returns {{hand:string[], drawn:string}|null} 最右邊那張在摸牌的位置；不用推算回 null
 */
export function afterClaimHand(hand, drawn, claim, now) {
  if (!claim?.rest || now - claim.at >= LIMIT) return null;
  const n = hand?.length ?? 0, whole = hand && !hand.includes('?') && drawn !== '?';
  // 該有幾張是確定的：不能只看張數像不像，剛好少讀三張也會像
  if (whole && (n + (drawn ? 1 : 0) === claim.rest.length || (!drawn && n === claim.rest.length - 1))) return null;
  return { hand: claim.rest.slice(0, -1), drawn: claim.rest[claim.rest.length - 1] };
}

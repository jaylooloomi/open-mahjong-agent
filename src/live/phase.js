// @ts-check
/** 現在是什麼情況。只有這裡判斷「是不是輪到我」，別的地方不得自己猜。 */

/** @typedef {'lobby'|'pick'|'matchEnd'|'popup'|'unknown'|'waiting'|'claim'|'myTurn'|'afterClaim'|'ready'|'handEnd'} Phase */


/** @param {import('./view.js').View} view @param {import('./memory.js').Memory} memory @returns {Phase} */
export function phaseOf(view, memory) {
  const { state, prompt, drawn, hand } = view;
  if (state.screen !== 'table') return state.screen;
  const loose = (state.buttons ?? []).some((b) => b.action === 'kong' && b.lit);
  // 報聽之後只剩胡、暗槓、加槓、摸什麼打什麼
  if (memory.ready) return prompt !== 'none' || drawn || loose ? 'ready' : 'waiting';
  if (prompt === 'claim') return 'claim';
  if (drawn) return memory.claim ? 'afterClaim' : 'myTurn';
  // 吃碰後要打一張，但最右邊那張不在摸牌的位置（還在動）
  if (memory.claim && hand && (17 - hand.length) % 3 === 0) return 'afterClaim';
  if (prompt === 'turn') return 'myTurn';
  // 在牌桌上卻一張手牌都看不到：這局結束的畫面
  if (!hand) return 'handEnd';
  return 'waiting';
}

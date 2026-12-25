// @ts-check
/** 現在是什麼情況。只有這裡判斷「是不是輪到我」，別的地方不得自己猜。 */
import { asksOf } from './confirm.js';

/** @typedef {'lobby'|'pick'|'result'|'matchEnd'|'popup'|'unknown'|'waiting'|'claim'|'myTurn'|'afterClaim'|'ready'|'handEnd'} Phase */

/** 在問什麼。自己摸到第四張時，按鈕會用等吃碰的排法：有摸牌、又只有槓亮著，是輪到自己（別人打的能槓就一定也能碰） @param {import('./table-state.js').TableState} state @returns {'claim'|'turn'|'none'} */
export function promptOf(state) {
  const prompt = state.prompt?.value ?? 'none';
  return prompt === 'claim' && state.drawn?.value && asksOf(state).join() === 'kong' ? 'turn' : prompt;
}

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

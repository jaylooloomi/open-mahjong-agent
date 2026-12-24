// @ts-check
/**
 * G7：報聽狀態只有在聽鈕真的按成後才成立（沒按成卻以為報聽了：誤打 3 筒、誤碰 3 條）。聽鈕還沒亮就等一下，等不到就不報聽、照打。
 * 看不出按成了沒（memory.doubt）：在看到「聽」標記之前，不算報聽，也不做會把聽牌拆掉的事。
 */
import { litButton, SURE } from '../table-state.js';

export const id = 'G7', title = '聽鈕真的按成才算報聽', stage = 'intent';

/** 可能已經報聽：不吃碰槓，只打摸到的那張；胡照按 @type {(intent:import('../table-state.js').Intent, drawn:string) => import('../table-state.js').Intent|null} */
function careful(intent, drawn) {
  switch (intent.type) {
    case 'chow': case 'pong': case 'kong': return { type: 'pass', reason: '可能已經報聽' };
    case 'concealedKong': case 'addedKong': return null;
    case 'discard': return !drawn || intent.tile === drawn ? intent : { type: 'discard', tile: drawn, ready: false, fromDrawn: true };
    default: return intent;
  }
}

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { now, readyWait }) {
  const lit = litButton(view.state, 'ready', SURE), want = intent.type === 'discard' && intent.ready && !lit;
  // 可能已經報成了，聽鈕本來就不會再亮
  if (want && !memory.doubt && now - (memory.waits.G7 ?? now) < readyWait) return { type: 'wait', reason: '等聽鈕亮起', key: 'G7' };
  const next = want ? { ...intent, ready: false } : intent;
  return memory.doubt ? careful(next, view.drawn) : next;
}

/** 報聽成立了沒：看到聽鈕變成按下的樣子，或自己頭上出現「聽」標記。看不出按下（pressed 是 undefined）的網站只認標記 @param {{pressed?:boolean, badge:boolean}} o */
export const isReady = ({ pressed, badge }) => pressed === true || badge;

// @ts-check
/** G7：報聽狀態只有在聽鈕真的按成後才成立（沒按成卻以為報聽了：誤打 3 筒、誤碰 3 條）。聽鈕還沒亮就等一下，等不到就不報聽、照打。 */
import { litButton, SURE } from '../table-state.js';

export const id = 'G7', title = '聽鈕真的按成才算報聽', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { now, readyWait }) {
  if (intent.type !== 'discard' || !intent.ready || litButton(view.state, 'ready', SURE)) return intent;
  return now - (memory.waits.G7 ?? now) < readyWait ? { type: 'wait', reason: '等聽鈕亮起', key: 'G7' } : { ...intent, ready: false };
}

/** 報聽成立了沒：看到聽鈕變成按下的樣子，或自己頭上出現「聽」標記。看不出按下（pressed 是 undefined）的網站只認標記 @param {{pressed?:boolean, badge:boolean}} o */
export const isReady = ({ pressed, badge }) => pressed === true || badge;

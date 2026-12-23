// @ts-check
/** G3：按胡之後按鈕列還會留一下，3 秒內不按「不要」（會把胡取消掉）。 */
export const id = 'G3', title = '按胡後 3 秒內不按「不要」', stage = 'intent';
const HOLD = 3000;

/** @type {import('./index.js').IntentPolicy} */
export const apply = (intent, view, memory, { now }) => (intent.type === 'pass' && memory.winAt != null && now - memory.winAt < HOLD ? { type: 'wait', reason: '剛按過胡' } : intent);

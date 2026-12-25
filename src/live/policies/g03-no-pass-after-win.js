// @ts-check
/** G3：按胡之後按鈕列還會留一下，3 秒內不按「不要」（會把胡取消掉），也不打牌、不吃碰槓：鈕暗掉、牌還沒攤開時，會以為又輪到自己。 */
export const id = 'G3', title = '按胡後 3 秒內不做別的動作', stage = 'intent';
const HOLD = 3000, OTHER = new Set(['pass', 'discard', 'chow', 'pong', 'kong', 'concealedKong', 'addedKong', 'abort']);

/** @type {import('./index.js').IntentPolicy} */
export const apply = (intent, view, memory, { now }) => (OTHER.has(intent.type) && memory.winAt != null && now - memory.winAt < HOLD ? { type: 'wait', reason: '剛按過胡' } : intent);

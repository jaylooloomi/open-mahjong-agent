// @ts-check
/**
 * fight5566jay/MeowCaTS_1.0：中性資料 → 一行數字（C++ 端不用解析 JSON）。
 * 它的 AI 只看「自己的牌、還沒出現的牌、還能摸幾張」，看不到誰聽牌、誰打了什麼，所以只送這些。
 *
 *   輪到誰 可摸張數 被問的牌(-1) ; 手牌 34 個張數 ; 還沒看到的 34 個張數 ; 副露(型 牌)… ; 合法選項(型 牌 可宣告)…
 *   副露型：0 吃右 1 吃中 2 吃左 3 碰 4 明槓／加槓 5 暗槓
 *   選項型：0 打牌 1 胡 2 自己回合的槓 3 碰 4 明槓 5 吃左 6 吃中 7 吃右 8 過
 */
const EAT = [2, 1, 0]; // 被吃的牌在順子最左、中間、最右

/** @param {any} p */
export function translate(p) {
  const mine = p.players[p.viewer];
  const unseen = new Array(34).fill(4);
  mine.hand.forEach((/** @type {number} */ n, /** @type {number} */ k) => { unseen[k] -= n; });
  for (const s of p.players) {
    for (const k of s.river) unseen[k]--;
    for (const m of s.melds) for (const k of m.tiles ?? []) unseen[k]--;
  }
  const melds = mine.melds.flatMap((/** @type {any} */ m) => (m.type === 'chow' ? [EAT[m.called - m.tiles[0]], m.called] : [m.type === 'pong' ? 3 : m.kong === 'concealed' ? 5 : 4, m.tiles[0]]));
  /** @type {Map<string, number[]>} */
  const options = new Map();
  for (const o of p.options) {
    const row = o.t === 'discard' ? [0, o.k, o.ready ? 1 : 0] : o.t === 'win' ? [1, -1, 0] : o.t === 'selfkong' ? [2, o.k, 0]
      : o.t === 'pung' ? [3, p.lastDiscard, 0] : o.t === 'kong' ? [4, p.lastDiscard, 0] : o.t === 'chow' ? [5 + p.lastDiscard - o.base, p.lastDiscard, 0] : [8, -1, 0];
    const key = `${row[0]}/${row[1]}`;
    const old = options.get(key);
    if (old) old[2] = Math.max(old[2], row[2]); else options.set(key, row);
  }
  return [[p.kind === 'turn' ? 0 : 1, p.drawable, p.lastDiscard ?? -1], mine.hand, unseen, melds, [...options.values()].flat()].map((x) => x.join(' ')).join(';');
}

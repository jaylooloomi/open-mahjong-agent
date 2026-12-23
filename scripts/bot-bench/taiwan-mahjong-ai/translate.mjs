// @ts-check
/**
 * TedChu021333/taiwan-mahjong-ai：中性資料 → 它的編號與名稱（server.py 照這份建 GameState）。
 * 一般牌編號相同；風牌是 27–30；花牌順序是春夏秋冬梅蘭竹菊（我們是梅蘭菊竹），所以 40、41 對調。
 */
const FLOWER_MAP = [34, 35, 36, 37, 38, 39, 41, 40];

/** @param {ReturnType<typeof import('../payload.mjs').buildPayload>} p */
export function translate(p) {
  const response = p.kind !== 'turn';
  return {
    viewer: p.viewer,
    phase: response ? 'response' : 'discard',
    currentPlayer: response ? p.turnSeat : p.viewer,
    dealer: p.dealer,
    dealerStreak: p.dealerStreak,
    roundWind: 27 + p.roundWind,
    seatWinds: p.players.map((/** @type {any} */ s) => 27 + s.wind),
    wallCount: p.remaining,
    reserve: p.reserve,
    lastDrawn: p.lastDrawn,
    claimed: p.claimed,
    forbidden: p.forbidden,
    lastDiscard: p.lastDiscard,
    discardPlayer: p.discardPlayer,
    robbingKong: p.kind === 'robKong',
    options: p.options,
    players: p.players.map((/** @type {any} */ s) => ({
      hand: s.hand,
      flowers: s.flowers.map((/** @type {number} */ k) => FLOWER_MAP[k - 34]),
      // 別家的暗槓看不到牌：保留槓的存在，tiles 為空；from 為 null 在它那邊就是暗槓
      melds: s.melds.map((/** @type {any} */ m) => ({ kind: m.type === 'pong' ? 'pung' : m.type, tiles: m.tiles ?? [], from: m.from })),
      discards: s.river,
      declared: s.declared,
      early: s.earth,
      safe: s.safe,
    })),
  };
}

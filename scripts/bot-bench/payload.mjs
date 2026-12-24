// @ts-check
/**
 * 外部機器人共用的中性資料：把「觀看座位看得到的 Observation ＋ DecisionRequest」整理成 JSON，
 * 各專案的 server.py 再翻成自己的格式；回來的動作對回我們的合法選項。
 *
 * 公平性：只讀觀看座位本來就看得到的欄位。對手的暗手與摸到的牌一律送 null、暗槓的牌送 null，
 * 牌牆只送張數。編號用我們的 kind（0..33 一般牌、34..41 花牌）與 wind（0..3）。
 */
import { kindOf } from '../../src/core/tiles.js';

/** @typedef {{seat:number, kind:number, ready:boolean, fromDrawn:boolean, claimed:boolean}} PublicDiscard */

/**
 * 由公開資訊還原全桌打牌的先後順序：莊家先打；沒被吃碰就輪到下一家，被吃碰槓就輪到拿走那張牌的人。
 * 實體牌 id 唯一，副露的 claimedTile 可以指出是誰拿走的。
 * @param {any} obs @returns {PublicDiscard[]}
 */
export function discardOrder(obs) {
  /** @type {Map<number, number>} */
  const taker = new Map();
  for (const s of obs.seats) for (const m of s.melds) if (m.claimedTile !== null && m.claimedTile !== undefined) taker.set(m.claimedTile, s.seat);
  const next = [0, 0, 0, 0];
  const total = obs.seats.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + s.discards.length, 0);
  const out = [];
  let seat = obs.match.dealer;
  while (out.length < total) {
    const d = obs.seats[seat].discards[next[seat]++];
    if (!d) throw new Error('牌河與輪次對不起來');
    out.push({ seat, kind: kindOf(d.tile), ready: !!d.readyDeclared, fromDrawn: !!d.fromDrawn, claimed: !!d.claimed });
    const by = d.claimed ? taker.get(d.tile) : undefined;
    seat = by ?? (seat + 1) % 4;
  }
  return out;
}

/** 宣告聽牌之後，別人打出而他沒胡的牌種（一定不是他聽的牌） @param {PublicDiscard[]} order @returns {number[][]} */
export function safeAfterReady(order) {
  return [0, 1, 2, 3].map((seat) => {
    const at = order.findIndex((d) => d.seat === seat && d.ready);
    return at < 0 ? [] : [...new Set(order.slice(at + 1).filter((d) => d.seat !== seat).map((d) => d.kind))].sort((a, b) => a - b);
  });
}

/** 我們的合法選項 → 以牌種表示（同牌種的實體牌合併） @param {any} req */
export function neutralOptions(req) {
  /** @type {any[]} */
  const out = [];
  const seen = new Set();
  for (const o of req.options) {
    const n = o.type === 'discard' ? { t: 'discard', k: kindOf(o.tile), ready: !!o.ready }
      : o.type === 'tsumo' || o.type === 'ron' ? { t: 'win' }
        : o.type === 'concealedKong' || o.type === 'addedKong' ? { t: 'selfkong', k: o.kind }
          : o.type === 'pong' ? { t: 'pung' }
            : o.type === 'chow' ? { t: 'chow', base: o.base }
              : { t: o.type };
    const key = JSON.stringify(n);
    if (!seen.has(key)) { seen.add(key); out.push(n); }
  }
  return out;
}

/** @param {any} obs @param {any} req */
export function buildPayload(obs, req) {
  const viewer = req.seat;
  const mine = obs.seats[viewer];
  if (!Array.isArray(mine.hand)) throw new Error('自己的手牌不可見');
  const drawn = mine.drawn ?? null;
  const isResponse = req.kind === 'claim' || req.kind === 'robKong';
  const order = discardOrder(obs);
  const safe = safeAfterReady(order);
  return {
    viewer,
    kind: req.kind,
    turnSeat: obs.turnSeat,
    dealer: obs.match.dealer,
    dealerStreak: obs.match.dealerStreak,
    roundWind: obs.match.roundWind,
    remaining: obs.wall.remaining,
    reserve: obs.wall.reserve,
    drawable: obs.wall.drawable,
    lastDrawn: drawn === null ? null : kindOf(drawn),
    // 輪到自己卻沒有摸到的牌：剛吃碰完
    claimed: req.kind === 'turn' && drawn === null,
    forbidden: [...new Set((req.forbiddenDiscards ?? []).map(kindOf))],
    lastDiscard: isResponse && req.tile !== null ? kindOf(req.tile) : null,
    discardPlayer: isResponse ? req.fromSeat : null,
    options: neutralOptions(req),
    order,
    players: obs.seats.map((/** @type {any} */ s) => {
      let hand = null;
      if (s.seat === viewer) {
        hand = new Array(34).fill(0);
        for (const id of drawn === null ? s.hand : [...s.hand, drawn]) hand[kindOf(id)]++;
      }
      return {
        wind: s.wind,
        hand,
        melds: s.melds.map((/** @type {any} */ m) => ({
          type: m.type,
          kong: m.kong,
          // 只有自己的暗槓看得到牌
          tiles: m.kong === 'concealed' && s.seat !== viewer ? null : m.tiles.map(kindOf).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b),
          called: m.claimedTile === null || m.claimedTile === undefined ? null : kindOf(m.claimedTile),
          from: m.fromSeat ?? null,
        })),
        // 被吃碰走的牌算在副露裡，不重複算在牌河
        river: s.discards.filter((/** @type {any} */ d) => !d.claimed).map((/** @type {any} */ d) => kindOf(d.tile)),
        discardCount: s.discards.length,
        flowers: s.flowers.map(kindOf),
        declared: !!s.ready.declared,
        earth: !!s.ready.earth,
        safe: safe[s.seat],
      };
    }),
  };
}

/** 外部程式回的動作 → 我們的合法選項；對不上就回 null（計入不合法） @param {any} res @param {any} req */
export function toOurAction(res, req) {
  const find = (/** @type {(o: any) => boolean} */ f) => req.options.find(f) ?? null;
  switch (res?.t) {
    case 'discard': return find((o) => o.type === 'discard' && kindOf(o.tile) === res.k && !!o.ready === !!res.ready);
    case 'win': return find((o) => o.type === 'tsumo' || o.type === 'ron');
    case 'selfkong': return find((o) => (o.type === 'concealedKong' || o.type === 'addedKong') && o.kind === res.k);
    case 'pung': return find((o) => o.type === 'pong');
    case 'kong': return find((o) => o.type === 'kong');
    case 'chow': return find((o) => o.type === 'chow' && o.base === res.base);
    case 'pass': return find((o) => o.type === 'pass');
    default: return null;
  }
}

/** 不合法或出錯時的固定退路：能胡就胡；輪到自己就打剛摸的牌；吃碰就過 @param {any} req @param {any} obs */
export function fallbackAction(req, obs) {
  const pick = (/** @type {(o: any) => boolean} */ f) => req.options.find(f);
  const drawn = obs.seats[req.seat].drawn;
  return pick((o) => o.type === 'tsumo' || o.type === 'ron')
    ?? pick((o) => o.type === 'pass')
    ?? pick((o) => o.type === 'discard' && !o.ready && o.tile === drawn)
    ?? pick((o) => o.type === 'discard' && !o.ready)
    ?? req.options[0];
}

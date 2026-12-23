// @ts-check
/**
 * 外部機器人共用的「中性視角」：把 Observation ＋ DecisionRequest 翻成純牌種的 JSON，
 * 各專案的 Python／C++ 轉接再從這份資料建出自己的局面；回來的動作翻回我們的合法選項。
 *
 * 公平性：只抄座位看得到的欄位，一欄一欄明列，不整包轉送。
 *   - 別家暗手 hand、剛摸的牌 drawn、暗槓的牌種：引擎給 null，這裡再擋一次（就算有值也不送）。
 *   - 牌牆只送張數，不送順序、種子、局號、骰子。
 * test/bot-bench/view.test.js 把看不到的牌全部換掉，證明送出去的內容一個位元組都沒變。
 *
 * 牌種 kind 用我們的編號：0–8 萬、9–17 筒、18–26 條、27–33 東南西北中發白、34–41 春夏秋冬梅蘭菊竹。
 */
import { kindOf } from '../../src/core/tiles.js';

/** @typedef {import('../../src/core/contracts.js').DecisionRequest} DecisionRequest */
/** @typedef {import('../../src/core/contracts.js').Action} Action */

const isTile = (/** @type {any} */ t) => t !== null && t !== undefined;

/**
 * 從四家牌河與副露還原「全桌打牌的先後順序」（全是桌上看得到的資訊）：
 * 莊家先打，之後輪下家；被吃碰槓走的，換拿走那張牌的人打。
 * @param {any} obs
 * @returns {Array<{seat:number, k:number, by:number|null, ready:boolean, drawn:boolean}>} by：被誰拿走
 */
export function discardOrder(obs) {
  /** @type {Map<number, number>} */
  const taker = new Map();
  for (const s of obs.seats) for (const m of s.melds) if (isTile(m.claimedTile)) taker.set(m.claimedTile, s.seat);
  const next = [0, 0, 0, 0];
  const out = [];
  let seat = obs.match.dealer;
  for (;;) {
    const d = obs.seats[seat].discards[next[seat]];
    if (!d) break;
    next[seat]++;
    const by = d.claimed ? taker.get(d.tile) ?? null : null;
    out.push({ seat, k: kindOf(d.tile), by, ready: !!d.readyDeclared, drawn: !!d.fromDrawn });
    seat = by ?? (seat + 1) % 4;
  }
  const total = obs.seats.reduce((/** @type {number} */ n, /** @type {any} */ s) => n + s.discards.length, 0);
  if (out.length !== total) throw new Error(`牌河順序對不起來（${out.length}／${total}）`);
  return out;
}

/**
 * @param {any} obs
 * @param {DecisionRequest} req
 */
export function buildView(obs, req) {
  const seat = req.seat;
  const me = obs.seats[seat];
  if (!Array.isArray(me.hand)) throw new Error('自己的手牌不可見');
  const drawn = isTile(me.drawn) ? kindOf(me.drawn) : null;
  const hand = me.hand.map(kindOf);
  if (drawn !== null) hand.push(drawn);
  hand.sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
  const isTurn = req.kind === 'turn';
  return {
    seat,
    kind: req.kind,
    dealer: obs.match.dealer,
    streak: obs.match.dealerStreak,
    roundWind: obs.match.roundWind,
    wall: { remaining: obs.wall.remaining, drawable: obs.wall.drawable, reserve: obs.wall.reserve },
    hand,
    drawn,
    /** 吃碰後的這一巡（沒有摸牌）是哪一種 */
    afterClaim: isTurn && drawn === null ? me.melds[me.melds.length - 1]?.type ?? null : null,
    players: obs.seats.map((/** @type {any} */ s) => ({
      wind: s.wind,
      concealed: s.concealedCount,
      declared: s.ready.declared,
      earth: s.ready.earth,
      flowers: s.flowers.map(kindOf),
      melds: s.melds.map((/** @type {any} */ m) => ({
        type: m.type,
        kong: m.kong,
        // 別家的暗槓蓋著：不送牌種
        tiles: m.kong === 'concealed' && s.seat !== seat ? null : m.tiles.map(kindOf).sort((/** @type {number} */ a, /** @type {number} */ b) => a - b),
        claimed: isTile(m.claimedTile) ? kindOf(m.claimedTile) : null,
        from: m.fromSeat ?? null,
      })),
      discards: s.discards.map((/** @type {any} */ d) => ({ k: kindOf(d.tile), claimed: !!d.claimed, ready: !!d.readyDeclared, drawn: !!d.fromDrawn })),
    })),
    order: discardOrder(obs),
    tile: isTile(req.tile) ? kindOf(/** @type {number} */ (req.tile)) : null,
    from: req.fromSeat ?? null,
    forbidden: [...new Set((req.forbiddenDiscards ?? []).map(kindOf))].sort((a, b) => a - b),
    options: optionList(req),
  };
}

/** 合法動作（牌種版，去掉重複） @param {DecisionRequest} req */
function optionList(req) {
  /** @type {Map<string, any>} */
  const out = new Map();
  for (const o of /** @type {any[]} */ (req.options)) {
    /** @type {any} */
    const e = { t: o.type };
    if (o.type === 'discard') { e.k = kindOf(o.tile); e.ready = !!o.ready; }
    else if (o.type === 'chow') e.base = o.base;
    else if ('kind' in o) e.k = o.kind;
    out.set(JSON.stringify(e), e);
  }
  return [...out.values()];
}

/**
 * 外部程式回的動作 → 我們的合法選項；對不上回傳 null（計入不合法）。
 * 同一種牌手上有好幾張時，剛摸的那張優先（跟我們的電腦一樣）。
 * @param {any} res  {t, k?, ready?, base?}，t 用我們的動作名稱
 * @param {DecisionRequest} req
 * @param {any} obs
 * @returns {Action|null}
 */
export function toAction(res, req, obs) {
  const opts = /** @type {any[]} */ (req.options);
  if (res?.t === 'discard') {
    const same = opts.filter((o) => o.type === 'discard' && kindOf(o.tile) === res.k && !!o.ready === !!res.ready);
    return same.find((o) => o.tile === obs.seats[req.seat].drawn) ?? same[0] ?? null;
  }
  return opts.find((o) => o.type === res?.t && (o.type !== 'chow' || o.base === res.base) && (!('kind' in o) || o.kind === res.k)) ?? null;
}

/**
 * 出錯或不合法時的固定退路：能胡就胡；自己的回合打剛摸的牌（不能打就打第一張能打的）；其餘就過。
 * @param {DecisionRequest} req
 * @param {any} obs
 * @returns {Action}
 */
export function fallbackAction(req, obs) {
  const opts = /** @type {any[]} */ (req.options);
  const win = opts.find((o) => o.type === 'tsumo' || o.type === 'ron');
  if (win) return win;
  if (req.kind === 'turn') {
    const plain = opts.filter((o) => o.type === 'discard' && !o.ready);
    return plain.find((o) => o.tile === obs.seats[req.seat].drawn) ?? plain[0] ?? opts[0];
  }
  return opts.find((o) => o.type === 'pass') ?? opts[0];
}

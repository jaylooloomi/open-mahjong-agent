// @ts-check
/**
 * 轉接 mahjong-ai（TedChu021333/taiwan-mahjong-ai，commit 見 docs/bot-research.md）：
 * 把「觀看座位看得到的 Observation ＋ DecisionRequest」翻成它的 GameState 需要的資料，
 * 再把它回的動作翻回我們的合法選項。
 *
 * 公平性：只用 obs 裡的欄位。對手的暗手 hand 一律是 null（引擎就是這樣給的），這裡不會讀它；
 * 牌牆順序從來不讀，只用剩餘張數。它的規則式打法只讀對手的牌河、副露與宣告（已讀過
 * agent/rule_agent.py 與 agent/safety.py，見 docs/bot-research.md），所以送給它的對手暗手是 null，
 * 萬一它真的去讀，Python 端會丟錯，計入「錯誤」而不會偷偷用到假資料。
 *
 * 牌種：我們的 kind 0..33 與它的 0..33 相同（萬 筒 條 東南西北 中發白）；花牌順序不同
 * （它：春夏秋冬梅蘭竹菊，我們：春夏秋冬梅蘭菊竹），只在 flowers 翻譯。
 */
import { kindOf } from '../../../src/core/tiles.js';

/** 我們的花牌 kind（34..41）→ 它的花牌 kind */
const FLOWER_MAP = [34, 35, 36, 37, 38, 39, 41, 40];
/** 我們的 wind 0..3（東南西北）→ 它的風牌 kind 27..30 */
const WIND_BASE = 27;

/** @param {number} kind */
const flowerKind = (kind) => FLOWER_MAP[kind - 34];

/**
 * 從 obs 與 req 產生送給 Python 的中性資料（只含座位看得到的資訊）。
 * @param {any} obs
 * @param {any} req
 */
export function buildPayload(obs, req) {
  const viewer = req.seat;
  const me = obs.seats[viewer];
  const meldsOf = (/** @type {any} */ seat) => seat.melds
    .map((/** @type {any} */ m) => ({
      kind: m.type === 'chow' ? 'chow' : m.kong ? 'kong' : 'pung',
      // 暗槓的牌別人看不到（tiles 為 null）：只保留槓的存在，牌種留空
      tiles: m.tiles === null ? [] : m.tiles.filter((/** @type {any} */ t) => t !== null).map((/** @type {number} */ t) => kindOf(t)),
      from: m.fromSeat ?? null,
    }));
  const players = obs.seats.map((/** @type {any} */ seat) => {
    const isMe = seat.seat === viewer;
    let hand = null;
    if (isMe) {
      if (!Array.isArray(seat.hand)) throw new Error('viewer 的手牌不可見');
      hand = new Array(34).fill(0);
      for (const id of seat.hand) hand[kindOf(id)]++;
      if (seat.drawn !== null && seat.drawn !== undefined) hand[kindOf(seat.drawn)]++;
    }
    return {
      hand,
      melds: meldsOf(seat),
      discards: seat.discards.filter((/** @type {any} */ d) => !d.claimed).map((/** @type {any} */ d) => kindOf(d.tile)),
      flowers: seat.flowers.map((/** @type {number} */ id) => flowerKind(kindOf(id))),
      declared: seat.ready.declared,
      early: seat.ready.earth,
    };
  });
  // 吃碰後這一巡：最近一次吃碰的牌是「自己」拿來的，且目前沒有摸到的牌
  const lastMeld = me.melds.length ? me.melds[me.melds.length - 1] : null;
  const claimed = req.kind === 'turn' && (me.drawn === null || me.drawn === undefined) && me.melds.some((/** @type {any} */ m) => m.fromSeat !== null && m.fromSeat !== undefined);
  const isResponse = req.kind === 'claim' || req.kind === 'robKong';
  return {
    viewer,
    phase: isResponse ? 'RESPONSE' : 'DISCARD',
    currentPlayer: isResponse ? obs.turnSeat : viewer,
    dealer: obs.match.dealer,
    dealerStreak: obs.match.dealerStreak,
    roundWind: WIND_BASE + obs.match.roundWind,
    seatWinds: obs.seats.map((/** @type {any} */ s) => WIND_BASE + s.wind),
    reserve: obs.wall.reserve,
    drawable: obs.wall.drawable,
    players,
    lastDrawn: me.drawn === null || me.drawn === undefined ? null : kindOf(me.drawn),
    claimed,
    forbidden: (req.forbiddenDiscards ?? []).map((/** @type {number} */ id) => kindOf(id)),
    lastDiscard: isResponse && req.tile !== null ? kindOf(req.tile) : null,
    discardPlayer: isResponse ? req.fromSeat : null,
    responsePlayers: isResponse ? [viewer] : [],
    robbingKong: req.kind === 'robKong',
    // 沒有吃碰後的上下文時 lastMeld 不用；保留給測試檢查
    _lastMeldType: lastMeld ? lastMeld.type : null,
  };
}

/**
 * 把它回的動作翻成我們的選項；對不上任何合法選項時回傳 null（計入不合法）。
 * @param {any} res  Python 端回的 {t, k?, ready?, tiles?}
 * @param {any} req
 * @returns {any|null}
 */
export function toOurAction(res, req) {
  const opts = req.options;
  const find = (/** @type {(o: any) => boolean} */ f) => opts.find(f) ?? null;
  switch (res?.t) {
    case 'discard':
      return find((o) => o.type === 'discard' && kindOf(o.tile) === res.k && !!o.ready === !!res.ready);
    case 'win':
      return find((o) => o.type === (req.kind === 'turn' ? 'tsumo' : 'ron'));
    case 'selfkong':
      return find((o) => (o.type === 'concealedKong' || o.type === 'addedKong') && o.kind === res.k);
    case 'pung':
      return find((o) => o.type === 'pong');
    case 'kong':
      return find((o) => o.type === 'kong');
    case 'chow': {
      const base = Math.min(...res.tiles);
      return find((o) => o.type === 'chow' && o.base === base);
    }
    case 'pass':
      return find((o) => o.type === 'pass');
    case 'draw':
      return find((o) => o.type === 'draw');
    default:
      return null;
  }
}

/**
 * 不合法或出錯時的固定退路：能胡就胡；摸牌後打剛摸的牌；其餘（吃碰）就過。
 * @param {any} req
 * @param {any} obs
 */
export function fallbackAction(req, obs) {
  const opts = req.options;
  const win = opts.find((/** @type {any} */ o) => o.type === 'tsumo' || o.type === 'ron');
  if (win) return win;
  if (req.kind === 'turn') {
    const drawn = obs.seats[req.seat].drawn;
    const byDrawn = drawn === null || drawn === undefined ? null : opts.find((/** @type {any} */ o) => o.type === 'discard' && o.tile === drawn && !o.ready);
    return byDrawn ?? opts.find((/** @type {any} */ o) => o.type === 'discard' && !o.ready) ?? opts.find((/** @type {any} */ o) => o.type === 'discard') ?? opts[0];
  }
  return opts.find((/** @type {any} */ o) => o.type === 'pass') ?? opts[0];
}

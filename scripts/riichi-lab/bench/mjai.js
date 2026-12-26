// mjai 的牌名與「我們的引擎 → mjai」的轉換。這裡是裁判這一邊：哪些資訊能給策略看，全部由 Feed 決定。
import { kindOf } from '../../../src/core/tiles.js';
import { isRedFive } from '../../../src/core/riichi/tiles.js';

// 我們的字牌順序是東南西北中發白；mjai 是 E S W N P(白) F(發) C(中)
const HONORS = ['E', 'S', 'W', 'N', 'C', 'F', 'P'];

/** 牌種 → mjai 牌名 */
export const paiOfKind = (k, red = false) => (k >= 27 ? HONORS[k - 27] : `${(k % 9) + 1}${'mps'[(k / 9) | 0]}${red ? 'r' : ''}`);
/** 牌 id → mjai 牌名 */
export const paiOf = (id) => paiOfKind(kindOf(id), isRedFive(id));
/** mjai 牌名 → 牌種 */
export function kindOfPai(pai) {
  const honor = HONORS.indexOf(pai);
  if (honor >= 0) return 27 + honor;
  const m = /^([1-9])([mps])(r?)$/.exec(pai);
  if (!m || (m[3] && m[1] !== '5')) throw new RangeError(`不認得的 mjai 牌名：${pai}`);
  return 'mps'.indexOf(m[2]) * 9 + Number(m[1]) - 1;
}
export const isRedPai = (pai) => pai.endsWith('r');

/** 一局開始：只有自己的配牌看得到 */
function startKyoku(hand, seat, order, dora) {
  return {
    type: 'start_kyoku', bakaze: HONORS[hand.roundWind], dora_marker: paiOf(dora), kyoku: hand.dealer + 1, honba: hand.honba, kyotaku: 0, oya: hand.dealer,
    scores: hand.points.slice(), tehais: [0, 1, 2, 3].map((s) => (s === seat ? order[s].map(paiOf) : new Array(13).fill('?'))),
  };
}

/**
 * 某一家看得到的事件，照發生順序轉成 mjai。懶人式：要這家決定時才把新的事件補上。
 * 引擎事件裡看不到的東西（別家摸什麼、別家配牌、別家放過能胡的牌、種子）在這裡擋掉。
 */
export class Feed {
  constructor(seat) { this.seat = seat; this.match = null; this.hand = null; this.at = 0; this.reached = false; }

  /** 上次之後的新事件 @returns {any[]} */
  take(match) {
    const out = [];
    if (match !== this.match) {
      this.match = match; this.hand = null;
      out.push({ type: 'start_game', id: this.seat, names: ['0', '1', '2', '3'] });
    }
    if (match.hand !== this.hand) {
      if (this.hand) this.drain(out);
      this.hand = match.hand; this.at = 0; this.reached = false;
    }
    this.drain(out);
    return out;
  }

  /** 對手已經收過自己的 reach（兩段式立直），之後引擎的立直事件不用再送 */
  markReach() { this.reached = true; }

  drain(out) {
    const { hand } = this, { events } = hand;
    while (this.at < events.length) {
      if (events[this.at].type === 'handStart') {
        const head = events[this.at], deals = events.slice(this.at + 1, this.at + 5), dora = events[this.at + 5];
        if (deals.some((e) => e.type !== 'deal') || dora.type !== 'dora') throw new Error('開局的事件順序不對');
        const order = [];
        for (const e of deals) order[e.seat] = e.data.order;
        out.push({ ...startKyoku(hand, this.seat, order, dora.tile), kyotaku: head.data.deposits, kyoku: this.match.current && hand === this.match.hand ? this.match.current.roundHand + 1 : hand.dealer + 1 });
        this.at += 6;
        continue;
      }
      this.convert(events[this.at++], out);
    }
  }

  convert(e, out) {
    const { hand } = this, actor = e.seat, meldOf = () => hand.players[actor].melds.find((m) => m.claimedTile === e.tile);
    const others = (m, n) => m.tiles.filter((id) => id !== e.tile).slice(0, n).map(paiOf);
    switch (e.type) {
      case 'draw': out.push({ type: 'tsumo', actor, pai: actor === this.seat ? paiOf(e.tile) : '?' }); break;
      case 'ready':
        if (actor === this.seat && this.reached) this.reached = false;
        else out.push({ type: 'reach', actor });
        break;
      case 'discard': out.push({ type: 'dahai', actor, pai: paiOf(e.tile), tsumogiri: e.data.fromDrawn }); break;
      case 'deposit': out.push({ type: 'reach_accepted', actor }); break;
      case 'chow': out.push({ type: 'chi', actor, target: e.data.from, pai: paiOf(e.tile), consumed: others(meldOf(), 2) }); break;
      case 'pong': out.push({ type: 'pon', actor, target: e.data.from, pai: paiOf(e.tile), consumed: others(meldOf(), 2) }); break;
      case 'kong': out.push({ type: 'daiminkan', actor, target: e.data.from, pai: paiOf(e.tile), consumed: others(meldOf(), 3) }); break;
      case 'concealedKong': out.push({ type: 'ankan', actor, consumed: e.data.tiles.map(paiOf) }); break;
      case 'addedKong': {
        const m = hand.players[actor].melds.find((x) => x.type !== 'chow' && kindOf(x.tiles[0]) === e.data.kind);
        out.push({ type: 'kakan', actor, pai: paiOf(e.tile), consumed: m.tiles.filter((id) => id !== e.tile).slice(0, 3).map(paiOf) });
        break;
      }
      case 'dora': out.push({ type: 'dora', dora_marker: paiOf(e.tile) }); break;
      case 'win': {
        const r = hand.result;
        for (const w of r.wins) out.push({ type: 'hora', actor: w.seat, target: r.loser ?? w.seat, pai: paiOf(r.tile), ura_markers: r.ura.map(paiOf), deltas: r.deltas.slice() });
        out.push({ type: 'end_kyoku' });
        break;
      }
      case 'exhaustiveDraw': out.push({ type: 'ryukyoku', reason: e.data.reason, tenpais: e.data.tenpai.slice(), deltas: e.data.deltas.slice() }, { type: 'end_kyoku' }); break;
      case 'robKong': break; // 緊接著就是 hora，不用另外說
      case 'pass': break;    // 誰放過能胡的牌是看不到的資訊
      default: throw new Error(`沒有處理的引擎事件：${e.type}`);
    }
  }
}

/** 引擎給的合法動作 → mjai 的 possible_actions（順序跟引擎一樣） */
export function possibleActions(hand, req) {
  const { seat } = req, p = hand.players[seat], out = [], ready = [];
  const cut = (tile) => ({ pai: paiOf(tile), tsumogiri: tile === p.drawn });
  const pick = (ids, k, n) => ids.filter((id) => kindOf(id) === k).sort((a, b) => a - b).slice(0, n).map(paiOf);
  for (const o of req.options) switch (o.type) {
    case 'tsumo': out.push({ type: 'hora', actor: seat, target: seat, pai: paiOf(p.drawn) }); break;
    case 'ron': out.push({ type: 'hora', actor: seat, target: req.fromSeat, pai: paiOf(req.tile) }); break;
    case 'abort': out.push({ type: 'ryukyoku', actor: seat, reason: 'kyushukyuhai' }); break;
    case 'concealedKong': out.push({ type: 'ankan', actor: seat, consumed: pick([...p.hand, p.drawn], o.kind, 4) }); break;
    case 'addedKong': {
      const m = p.melds.find((x) => x.type === 'pong' && kindOf(x.tiles[0]) === o.kind);
      out.push({ type: 'kakan', actor: seat, pai: pick([...p.hand, p.drawn], o.kind, 1)[0], consumed: m.tiles.map(paiOf) });
      break;
    }
    case 'discard': if (o.ready) ready.push(cut(o.tile)); else out.push({ type: 'dahai', actor: seat, ...cut(o.tile) }); break;
    case 'pong': out.push({ type: 'pon', actor: seat, target: req.fromSeat, pai: paiOf(req.tile), consumed: pick(p.hand, kindOf(req.tile), 2) }); break;
    case 'kong': out.push({ type: 'daiminkan', actor: seat, target: req.fromSeat, pai: paiOf(req.tile), consumed: pick(p.hand, kindOf(req.tile), 3) }); break;
    case 'chow': {
      // 有赤五時，用赤的和不用赤的是兩種吃法；赤的在前
      const [a, b] = [o.base, o.base + 1, o.base + 2].filter((k) => k !== kindOf(req.tile)).map((k) => [...new Set(pick(p.hand, k, 4))]);
      for (const x of a) for (const y of b) out.push({ type: 'chi', actor: seat, target: req.fromSeat, pai: paiOf(req.tile), consumed: [x, y] });
      break;
    }
    case 'pass': out.push({ type: 'none' }); break;
    default: throw new Error(`沒有處理的動作：${o.type}`);
  }
  if (ready.length) out.push({ type: 'reach', actor: seat, candidates: ready });
  return out;
}

const sorted = (list) => (Array.isArray(list) ? list.slice().sort().join() : '');

/**
 * 策略的回答 → 引擎的動作；不合法就回傳 null（由呼叫端計數）。
 * 回答一定要對到 possible_actions 裡的某一個；reach 由呼叫端處理成兩段。
 * @param {boolean} [riichi] 已經喊了立直，這次只能打 candidates 裡的牌
 */
export function toAction(hand, req, reply, riichi = false) {
  if (!reply || typeof reply.type !== 'string') return null;
  const p = hand.players[req.seat], has = (type) => req.options.find((o) => o.type === type) ?? null;
  if (reply.actor !== undefined && reply.actor !== req.seat) return null;
  if (riichi && reply.type !== 'dahai') return null;
  switch (reply.type) {
    case 'none': return has('pass');
    case 'hora': return has('tsumo') ?? has('ron');
    case 'ryukyoku': return has('abort');
    case 'dahai': return req.options.find((o) => o.type === 'discard' && !!o.ready === riichi && paiOf(o.tile) === reply.pai && (o.tile === p.drawn) === !!reply.tsumogiri) ?? null;
    case 'ankan': return req.options.find((o) => o.type === 'concealedKong' && paiOfKind(o.kind) === String(reply.consumed?.[0]).replace('r', '')) ?? null;
    case 'kakan': return req.options.find((o) => o.type === 'addedKong' && paiOfKind(o.kind) === String(reply.pai).replace('r', '')) ?? null;
    case 'pon': { const c = possibleActions(hand, req).find((a) => a.type === 'pon'); return c && c.pai === reply.pai && sorted(c.consumed) === sorted(reply.consumed) ? has('pong') : null; }
    case 'daiminkan': return has('kong') && paiOf(req.tile) === reply.pai ? has('kong') : null;
    case 'chi': {
      const c = possibleActions(hand, req).find((a) => a.type === 'chi' && a.pai === reply.pai && sorted(a.consumed) === sorted(reply.consumed));
      if (!c) return null;
      const base = Math.min(...[c.pai, ...c.consumed].map(kindOfPai));
      return { type: 'chow', base, tiles: c.consumed.map((x) => p.hand.find((id) => paiOf(id) === x)) };
    }
    default: return null;
  }
}

// 給 JS 寫的轉接用：把 mjai 事件還原成場面。只用收到的事件，不碰引擎。
// obs() 的形狀和引擎 observe() 給自己的那一份一樣，所以自己的打法可以直接拿來用。
import { compareTiles, kindOf } from '../../../src/core/tiles.js';
import { isRedPai, kindOfPai, paiOf } from './mjai.js';

const WINDS = ['E', 'S', 'W', 'N'];
const FIVES = [4, 13, 22];

export class TableView {
  constructor() { this.id = 0; this.players = []; }

  /** 牌名 → 這一局還沒用過的牌 id；五的第 0 張固定是赤牌 */
  take(pai) {
    const k = kindOfPai(pai), red = isRedPai(pai);
    if (red) { this.used.add(k * 4); return k * 4; }
    for (let c = FIVES.includes(k) ? 1 : 0; c < 4; c++) if (!this.used.has(k * 4 + c)) { this.used.add(k * 4 + c); return k * 4 + c; }
    throw new Error(`第五張 ${pai}`);
  }
  /** 從自己的手牌拿出這張牌（先拿手上的，再拿剛摸的） */
  pull(p, pai, drawn = false) {
    if (!drawn) { const i = p.hand.findIndex((id) => paiOf(id) === pai); if (i >= 0) return p.hand.splice(i, 1)[0]; }
    if (p.drawn !== null && paiOf(p.drawn) === pai) { const id = p.drawn; p.drawn = null; return id; }
    throw new Error(`手上沒有 ${pai}`);
  }
  settle(p) { if (p.drawn !== null) { p.hand.push(p.drawn); p.drawn = null; } p.hand.sort(compareTiles); }
  touch() { this.untouched = false; for (const p of this.players) p.ready.ippatsu = false; }

  /** @param {any} e */
  on(e) {
    const p = this.players[e.actor], mine = e.actor === this.id;
    switch (e.type) {
      case 'start_game': this.id = e.id; break;
      case 'start_kyoku':
        this.used = new Set(); this.bakaze = WINDS.indexOf(e.bakaze); this.kyoku = e.kyoku - 1; this.honba = e.honba; this.kyotaku = e.kyotaku; this.oya = e.oya;
        this.scores = e.scores.slice(); this.dora = [this.take(e.dora_marker)]; this.drawable = 70; this.untouched = true; this.turnSeat = e.oya;
        this.players = [0, 1, 2, 3].map((s) => ({
          seat: s, wind: (s - e.oya + 4) % 4, hand: s === this.id ? e.tehais[s].map((x) => this.take(x)).sort(compareTiles) : null, count: 13, drawn: null, hasDrawn: false, melds: [], discards: [],
          ready: { declared: false, double: false, ippatsu: false }, reaching: false,
        }));
        break;
      case 'tsumo': this.drawable--; this.turnSeat = e.actor; p.hasDrawn = true; p.count++; if (mine) p.drawn = this.take(e.pai); break;
      case 'reach': p.reaching = true; break;
      case 'dahai': {
        const tile = mine ? this.pull(p, e.pai, e.tsumogiri) : this.take(e.pai), first = this.untouched && !p.discards.length;
        if (mine) this.settle(p);
        p.hasDrawn = false; p.count--; p.ready.ippatsu = false;
        p.discards.push({ tile, claimed: false, readyDeclared: p.reaching, fromDrawn: e.tsumogiri });
        if (p.reaching) { p.ready = { declared: true, double: first, ippatsu: true }; p.reaching = false; }
        this.last = { seat: e.actor, tile };
        break;
      }
      case 'reach_accepted': this.scores[e.actor] -= 1000; this.kyotaku++; break;
      case 'chi': case 'pon': case 'daiminkan': {
        const river = this.players[e.target].discards, d = river[river.length - 1];
        d.claimed = true; this.touch(); this.turnSeat = e.actor;
        const used = e.consumed.map((x) => (mine ? this.pull(p, x) : this.take(x)));
        p.count -= used.length;
        p.melds.push({ type: e.type === 'chi' ? 'chow' : e.type === 'pon' ? 'pong' : 'kong', kong: e.type === 'daiminkan' ? 'exposed' : null, tiles: [...used, d.tile].sort((a, b) => a - b), claimedTile: d.tile, fromSeat: e.target });
        break;
      }
      case 'ankan': {
        const tiles = e.consumed.map((x) => (mine ? this.pull(p, x) : this.take(x)));
        if (mine) this.settle(p);
        p.count -= 4; p.hasDrawn = false; this.touch();
        p.melds.push({ type: 'kong', kong: 'concealed', tiles, claimedTile: null, fromSeat: null });
        break;
      }
      case 'kakan': {
        const tile = mine ? this.pull(p, e.pai) : this.take(e.pai);
        if (mine) this.settle(p);
        p.count--; p.hasDrawn = false; this.touch();
        const m = p.melds.find((x) => x.type === 'pong' && kindOf(x.tiles[0]) === kindOf(tile));
        Object.assign(m, { type: 'kong', kong: 'added', tiles: [...m.tiles, tile] });
        break;
      }
      case 'dora': this.dora.push(this.take(e.dora_marker)); break;
      default: break;
    }
  }

  /** 跟引擎的 observe(自己) 同樣的形狀 */
  obs() {
    return {
      viewer: this.id, turnSeat: this.turnSeat, wall: { drawable: this.drawable }, dora: this.dora.slice(),
      seats: this.players.map((p) => ({
        seat: p.seat, wind: p.wind, isDealer: p.seat === this.oya, concealedCount: p.count, hand: p.hand?.slice() ?? null, drawn: p.drawn, hasDrawnTile: p.hasDrawn,
        melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })), discards: p.discards.map((d) => ({ ...d })), ready: { ...p.ready }, furiten: false,
      })),
      match: { roundWind: this.bakaze, roundHand: this.kyoku, dealer: this.oya, honba: this.honba, deposits: this.kyotaku, points: this.scores.slice(), roundsTotal: 2 },
    };
  }

  /** possible_actions → 引擎的 options（給自己的打法用） */
  options(possible) {
    const me = this.players[this.id], out = [], pick = (a) => (a.tsumogiri ? me.drawn : me.hand.find((id) => paiOf(id) === a.pai));
    for (const a of possible) switch (a.type) {
      case 'hora': out.push({ type: a.target === this.id ? 'tsumo' : 'ron' }); break;
      case 'ryukyoku': out.push({ type: 'abort' }); break;
      case 'ankan': out.push({ type: 'concealedKong', kind: kindOfPai(a.consumed[0]) }); break;
      case 'kakan': out.push({ type: 'addedKong', kind: kindOfPai(a.pai) }); break;
      case 'dahai': out.push({ type: 'discard', tile: pick(a) }); break;
      case 'reach': for (const c of a.candidates) out.push({ type: 'discard', tile: pick(c), ready: true }); break;
      case 'pon': out.push({ type: 'pong' }); break;
      case 'daiminkan': out.push({ type: 'kong' }); break;
      case 'chi': { const base = Math.min(kindOfPai(a.pai), ...a.consumed.map(kindOfPai)); if (!out.some((o) => o.type === 'chow' && o.base === base)) out.push({ type: 'chow', base }); break; }
      case 'none': out.push({ type: 'pass' }); break;
      default: throw new Error(`不認得的動作：${a.type}`);
    }
    return out;
  }
}

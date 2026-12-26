// 我們的打法跟 majiang-ai（MIT）同桌：majiang-core 的 Game 出題給 majiang-ai，我們的引擎出題給我們的打法，兩邊同步前進。
// agents[seat] 是 null 的座位由 majiang-ai 打。
import Majiang from '@kobalab/majiang-core';
import Player from '@kobalab/majiang-ai';
import { Match } from '../../src/core/riichi/match.js';
import { Rng } from '../../src/core/rng.js';
import { kindOf } from '../../src/core/tiles.js';
import { OURS, THEIRS, kindOfPai, makeWall, paiOf, wallOrderOf } from './crosscheck.js';

const digits = (m) => m.match(/\d/g).map((d) => +d || 5), baseOf = (m) => Math.min(...digits(m)) - 1 + 9 * 'mps'.indexOf(m[0]);

class Versus extends Majiang.Game {
  constructor({ agents, seed, startingDealer, onHand, onDecide, onShadow = null, onTheirs = null }) {
    // onShadow：我們的座位也放一個 majiang-ai 旁聽，記下同一個局面它會怎麼做（不影響牌局）
    super(agents.map((a) => (a && !onShadow ? null : new Player())), null, THEIRS);
    Object.assign(this, { agents, seed, startingDealer, onHand, onDecide, onShadow, onTheirs });
  }

  kaiju() { this.match = new Match({ rules: OURS, seed: this.seed, startingDealer: this.startingDealer }); super.kaiju(this.startingDealer); }

  qipai() {
    // 第幾局用哪副牌山是固定的：換座位、換打法都是同一批牌
    const w = makeWall(new Rng(`${this.seed}/wall-${this.match.handNumber + 1}`), null), shan = new Majiang.Shan(THEIRS);
    shan._pai = w.map(paiOf);
    shan._baopai = [shan._pai[4]];
    shan._fubaopai = [shan._pai[9]];
    this.hand = this.match.startHand({ wallOrder: wallOrderOf(w) });
    super.qipai(shan);
  }

  notify_players(type, msg) { for (let l = 0; l < 4; l++) this._players[this._model.player_id[l]]?.action(msg[l]); }

  call_players(type, msg) {
    this._status = type;
    this._reply = [{}, {}, {}, {}];
    const took = [0, 0, 0, 0];
    for (let l = 0; l < 4; l++) { const id = this._model.player_id[l] ?? l; const at = performance.now(); this._players[id]?.action(msg[l], (r) => { this._reply[id] = r ?? {}; }); took[id] = performance.now() - at; }
    if (!['zimo', 'gangzimo', 'fulou', 'dapai', 'gang'].includes(type)) return;
    const asked = this.hand.pending().map((r) => r.seat);
    // 明槓之後要先摸嶺上牌，這時我們的引擎已經摸好了，等對方的 gangzimo 再問
    if (type === 'fulou' && this._gang) return;
    if (['zimo', 'gangzimo', 'fulou'].includes(type) !== (this.hand.phase === 'turn')) { if (type === 'dapai' || type === 'gang') return; throw new Error(`兩邊不同步：${type} / ${this.hand.phase}`); }
    for (const seat of asked) {
      const req = this.hand.requestFor(seat);
      if (!req) continue;
      let action;
      if (this.agents[seat]) {
        const at = performance.now();
        action = this.agents[seat].decide(this.match.observe(seat), req, this.match);
        this.onDecide?.(performance.now() - at, seat);
        this.onShadow?.({ seat, req, obs: this.match.observe(seat), ours: action, theirs: this.toAction(seat, req, this._reply[seat]) });
        this._reply[seat] = this.toReply(seat, action);
      } else { action = this.toAction(seat, req, this._reply[seat]); this.onTheirs?.(took[seat], seat); }
      this.hand.submit(seat, action);
    }
  }

  /** 我們的動作 → 他們的回覆 */
  toReply(seat, a) {
    const p = this.hand.players[seat], l = this._model.player_id.indexOf(seat);
    switch (a.type) {
      case 'tsumo': case 'ron': return { hule: '-' };
      case 'abort': return { daopai: '-' };
      case 'discard': return { dapai: paiOf(a.tile) + (a.tile === p.drawn ? '_' : '') + (a.ready ? '*' : '') };
      case 'concealedKong': case 'addedKong': return { gang: this.get_gang_mianzi().find((g) => kindOfPai(g) === a.kind) };
      case 'kong': return { fulou: this.get_gang_mianzi(l)[0] };
      case 'pong': return { fulou: this.pick(this.get_peng_mianzi(l)) };
      case 'chow': {
        const list = this.get_chi_mianzi(l).filter((m) => baseOf(m) === a.base), zeros = (m) => m.match(/0/g)?.length ?? 0;
        // 指定了用哪兩張時，用不用赤牌要跟我們的引擎一樣
        const want = a.tiles && [...a.tiles, this.hand.window.tile].filter((id) => paiOf(id)[1] === '0').length;
        return { fulou: a.tiles ? list.find((m) => zeros(m) === want) : this.pick(list) };
      }
      default: return {};
    }
  }
  /** 有赤牌的寫法在手上有赤牌時優先，跟我們的引擎一樣先用赤牌 */
  pick(list) { return list.slice().sort((a, b) => (b.match(/0/g)?.length ?? 0) - (a.match(/0/g)?.length ?? 0))[0]; }

  /** 他們的回覆 → 我們的動作 */
  toAction(seat, req, r) {
    const p = this.hand.players[seat], all = [...p.hand, ...(p.drawn === null ? [] : [p.drawn])];
    if (r.hule) return { type: req.kind === 'turn' ? 'tsumo' : 'ron' };
    if (r.daopai) return { type: 'abort' };
    if (r.gang) return { type: /^.\d{4}$/.test(r.gang) ? 'concealedKong' : 'addedKong', kind: kindOfPai(r.gang) };
    if (r.fulou) {
      if (/^.\d{4}/.test(r.fulou.replace(/[+=-]/g, ''))) return { type: 'kong' };
      const list = digits(r.fulou), reds = r.fulou.includes('0');
      if (new Set(list).size > 1) return { type: 'chow', base: baseOf(r.fulou), ...this.chowTiles(p, r.fulou) };
      const have = p.hand.some((id) => paiOf(id)[1] === '0' && kindOf(id) === kindOf(req.tile));
      if (have && !reds) this._reply[seat] = { fulou: this.pick(this.get_peng_mianzi(this._model.player_id.indexOf(seat))) };
      return { type: 'pong' };
    }
    if (r.dapai) { const label = r.dapai.slice(0, 2); return { type: 'discard', tile: r.dapai[2] === '_' ? p.drawn : (p.hand.find((x) => paiOf(x) === label) ?? all.find((x) => paiOf(x) === label)), ready: r.dapai.endsWith('*') }; }
    if (req.kind === 'turn') throw new Error('majiang-ai 沒有回答');
    return { type: 'pass' };
  }
  /** 吃的時候用不用赤牌照他們選的 */
  chowTiles(p, m) {
    const used = [m[0] + m.slice(1).match(/\d(?![+=-])/g).join('')].flatMap((x) => [...x.slice(1)].map((d) => x[0] + d));
    return { tiles: used.map((label) => p.hand.find((id) => paiOf(id) === label)) };
  }

  last() {
    if (!this.hand.result) throw new Error(`對方結束了，我們還沒（${this.hand.phase}）`);
    this.onHand?.(this.hand, this.hand.result, this.match);
    this.match.finishHand();
    if (!this.match.over && this.match.points.join() !== this._model.defen.join()) {
      // 唯一已知的不同：包牌榮和的本場棒由誰付
      if (!this.hand.result.wins.some((w) => w.liable !== null)) throw new Error(`點數不同：${this.match.points} / ${this._model.defen}`);
      this._model.defen = this.match.points.slice();
    }
    super.last();
  }

  delay(callback) { callback(); }
  say() {}
}

export function playVersus(o) {
  const g = new Versus(o);
  g.do_sync();
  if (!g.match.over) throw new Error('兩邊結束的時間不同');
  return g.match;
}

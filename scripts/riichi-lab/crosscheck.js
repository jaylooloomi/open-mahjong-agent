// 逐步對照：同一副牌山、同樣的決定，同時餵給 majiang-core（MIT）與我們的日麻引擎。
// 每一次輪到誰都比合法動作，每一局比點數、寶牌、役，整場比莊家、本場、名次。
//
//   node scripts/riichi-lab/crosscheck.js [場數] [種子] [最多幾秒]
import { pathToFileURL } from 'node:url';
import Majiang from '@kobalab/majiang-core';
import { RiichiAuditor } from '../../src/core/riichi/auditor.js';
import { Match } from '../../src/core/riichi/match.js';
import { createRules } from '../../src/core/riichi/rules.js';
import { Rng } from '../../src/core/rng.js';
import { kindOf } from '../../src/core/tiles.js';

// 兩邊都設成一樣的規則。majiang-core 沒有的先關掉（另外寫測試）：國士搶暗槓、天和挑最高分、延長時一炮多響莊家優先。
export const OURS = createRules({ robConcealedKong: false, heavenlyBest: false, multipleRonKeepsDealer: false, returnPoints: 30000 });
export const THEIRS = Majiang.rule({
  '順位点': ['15.0', '5.0', '-5.0', '-15.0'], '最大同時和了数': 3, 'リーチ後暗槓許可レベル': 2,
});

// 牌的寫法：他們 z5 z6 z7 = 白發中、0 = 赤五；我們 31 32 33 = 中發白、第 0 張 = 赤五
export const kindOfPai = (p) => (p[0] === 'z' ? (+p[1] < 5 ? 26 + +p[1] : 38 - +p[1]) : 'mps'.indexOf(p[0]) * 9 + (+p[1] || 5) - 1);
const isFive = (k) => k < 27 && k % 9 === 4;
/** 我們的牌 id → 他們的寫法 */
export const paiOf = (id) => {
  const k = kindOf(id);
  if (k >= 27) return `z${k < 31 ? k - 26 : 38 - k}`;
  return 'mps'[(k / 9) | 0] + (isFive(k) && id % 4 === 0 ? 0 : (k % 9) + 1);
};

/** 136 張的順序。rich：讓某一家配到很多對子、刻子，提高槓、役滿、包牌的機會 */
export function makeWall(rng, rich) {
  const ids = rng.shuffle(Array.from({ length: 136 }, (_, i) => i));
  if (!rich) return ids;
  const kinds = rng.shuffle(rich === 'honor' ? [27, 28, 29, 30, 31, 32, 33] : rich === 'yao' ? [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33] : Array.from({ length: 34 }, (_, k) => k));
  let want;
  if (rich === 'yao') want = kinds.map((k) => k * 4 + rng.int(4));
  else want = kinds.slice(0, 6).flatMap((k, i) => (i < 4 ? [0, 1, 2] : [0, 1]).map((c) => k * 4 + c)).slice(0, rich === 'honor' ? 12 : 11);
  const seat = rng.int(4), rest = ids.filter((id) => !want.includes(id));
  // 他們發牌是每家連續 13 張，從陣列尾端拿
  const deal = rest.splice(0, 52 - want.length), at = seat * 13;
  deal.splice(at, 0, ...want);
  return [...rest, ...deal.reverse()];
}

/** 他們的牌山 → 我們的牌牆順序 */
export function wallOrderOf(w) {
  const dealt = [0, 1, 2, 3].map((l) => Array.from({ length: 13 }, (_, i) => w[135 - l * 13 - i])), out = [];
  for (let r = 0; r < 4; r++) for (let l = 0; l < 4; l++) out.push(...dealt[l].slice(r * 4, r * 4 + 4));
  for (let i = 83; i >= 14; i--) out.push(w[i]);
  out.length = 136;
  for (let n = 0; n < 5; n++) { out[130 - 2 * n] = w[4 + n]; out[131 - 2 * n] = w[9 + n]; }
  for (let n = 0; n < 4; n++) out[135 - n] = w[n];
  return out;
}

// 已知不同（遇到就停止這一場，另外計數）：包牌的榮和，本場棒雀魂由包牌的人付，majiang-core 由放槍的人付
class KnownDifference extends Error {}

const uniq = (list) => [...new Set(list)].sort();

class Lockstep extends Majiang.Game {
  constructor(seed, stats) {
    super([], null, THEIRS);
    this.rng = new Rng(seed);
    this.stats = stats;
    this.seed = seed;
    this.auditor = new RiichiAuditor();
    /** 一半的場次全用隨機牌山，才會打得完整場；另一半排出特殊配牌 */
    this.rich = this.rng.int(2) === 1;
    this.styles = [0, 1, 2, 3].map(() => ['fast', 'fast', 'caller', 'yao', 'random'][this.rng.int(5)]);
  }

  fail(what, ours, theirs) {
    throw new Error(`${what}\n  種子 ${this.seed}，第 ${this.match.handNumber} 局\n  我們 ${JSON.stringify(ours)}\n  對方 ${JSON.stringify(theirs)}\n  紀錄 ${JSON.stringify(this._paipu.log.at(-1).slice(-8))}\n  手牌 ${this._model.shoupai.map(String).join(' | ')}`);
  }
  same(what, ours, theirs) { if (JSON.stringify(ours) !== JSON.stringify(theirs)) this.fail(what, ours, theirs); }
  chance(p) { return this.rng.next() < p; }
  id(l) { return this._model.player_id[l]; }

  kaiju() {
    super.kaiju(this.rng.int(4));
    this.match = new Match({ rules: OURS, seed: this.seed, startingDealer: this._model.qijia });
  }

  qipai() {
    const rich = this.rich ? [null, 'sets', 'honor', 'yao'][this.rng.int(4)] : null, w = makeWall(this.rng, rich), shan = new Majiang.Shan(THEIRS);
    shan._pai = w.map(paiOf);
    shan._baopai = [shan._pai[4]];
    shan._fubaopai = [shan._pai[9]];
    this.hand = this.match.startHand({ wallOrder: wallOrderOf(w) });
    super.qipai(shan);
    const m = this._model;
    this.same('場況', [this.match.dealer, this.match.roundWind, this.match.roundHand, this.match.honba, this.match.deposits, this.match.points], [this.id(0), m.zhuangfeng, m.jushu, m.changbang, m.lizhibang, m.defen]);
    this.wins = [];
  }

  submit(id, action) { this.hand.submit(id, action); this.auditor.afterStep(this.hand); this.stats.steps++; }

  call_players(type) {
    this._status = type;
    this._reply = [{}, {}, {}, {}];
    if (type === 'zimo' || type === 'gangzimo' || (type === 'fulou' && !this._gang)) this.askTurn(type);
    else if (type === 'dapai' || type === 'gang') this.askOthers(type);
    else if (type === 'hule') this.wins.push(this._paipu.log.at(-1).at(-1).hule);
  }

  askTurn(type) {
    const m = this._model, l = m.lunban, id = this.id(l), shoupai = m.shoupai[l], p = this.hand.players[id];
    this.same('輪到誰', [this.hand.phase, this.hand.turnSeat], ['turn', id]);
    if (type !== 'fulou') this.same('摸到的牌', paiOf(p.drawn), shoupai._zimo);
    this.same('寶牌', this.hand.doraIndicators.map(paiOf), m.shan.baopai);
    const dapai = this.get_dapai(), lizhi = type === 'fulou' ? [] : this.allow_lizhi() || [], gang = type === 'fulou' ? [] : this.get_gang_mianzi() || [];
    const hule = type !== 'fulou' && this.allow_hule(), abort = type === 'zimo' && this.allow_pingju();
    const mine = this.hand.requestFor(id).options, only = (t) => mine.filter((o) => o.type === t);
    const strip = (/** @type {string[]} */ list) => uniq(list.map((x) => x.slice(0, 2)));
    this.same('能打的牌', uniq(only('discard').filter((o) => !o.ready).map((o) => paiOf(o.tile))), strip(dapai));
    this.same('能立直的牌', uniq(only('discard').filter((o) => o.ready).map((o) => paiOf(o.tile))), strip(lizhi));
    this.same('能槓的牌', uniq([...only('concealedKong'), ...only('addedKong')].map((o) => `${o.type} ${o.kind}`)), uniq(gang.map((g) => `${/^.\d{4}$/.test(g) ? 'concealedKong' : 'addedKong'} ${kindOfPai(g)}`)));
    this.same('自摸', only('tsumo').length > 0, hule);
    this.same('九種九牌', only('abort').length > 0, abort);

    const reply = this._reply[id];
    if (hule && this.chance(0.93)) { reply.hule = '-'; return this.submit(id, { type: 'tsumo' }); }
    if (abort && this.chance(0.3)) { reply.daopai = '-'; return this.submit(id, { type: 'abort' }); }
    if (gang.length && this.chance(0.8)) {
      const g = gang[this.rng.int(gang.length)];
      reply.gang = g;
      return this.submit(id, { type: /^.\d{4}$/.test(g) ? 'concealedKong' : 'addedKong', kind: kindOfPai(g) });
    }
    const declare = lizhi.length > 0 && this.chance(0.8), from = declare ? lizhi : dapai, pick = this.pickDiscard(shoupai, from, this.styles[id]);
    reply.dapai = pick + (declare ? '*' : '');
    const label = pick.slice(0, 2), tile = pick[2] === '_' ? p.drawn : [...p.hand, ...(p.drawn === null ? [] : [p.drawn])].find((x) => paiOf(x) === label);
    this.submit(id, { type: 'discard', tile, ready: declare });
  }

  pickDiscard(shoupai, list, style) {
    if (list.length === 1 || style === 'random') return list[this.rng.int(list.length)];
    if (style === 'yao') { const yao = list.filter((p) => /^z|[19]/.test(p)); if (yao.length) return yao[this.rng.int(yao.length)]; }
    let best = 99, out = [];
    for (const p of list) {
      const n = Majiang.Util.xiangting(shoupai.clone().dapai(p));
      if (n < best) { best = n; out = []; }
      if (n === best) out.push(p);
    }
    return out[this.rng.int(out.length)];
  }

  askOthers(type) {
    const m = this._model, plan = [];
    for (let i = 1; i < 4; i++) {
      const l = (m.lunban + i) % 4, id = this.id(l), theirs = [], can = { hule: false, gang: [], peng: [], chi: [] };
      if (type === 'gang' && /^.\d{4}$/.test(this._gang)) can.hule = false;
      else can.hule = this.allow_hule(l);
      if (can.hule) theirs.push('ron');
      if (type === 'dapai') {
        can.gang = this.get_gang_mianzi(l) || []; can.peng = this.get_peng_mianzi(l) || []; can.chi = (i === 1 && this.get_chi_mianzi(l)) || [];
        if (can.gang.length) theirs.push('kong');
        if (can.peng.length) theirs.push('pong');
        for (const c of can.chi) theirs.push(`chow ${Math.min(...c.match(/\d/g).map((d) => +d || 5)) - 1 + 9 * 'mps'.indexOf(c[0])}`);
      }
      const ask = this.hand.phase === 'claim' || this.hand.phase === 'robKong' ? this.hand.requestFor(id) : null;
      const mine = (ask?.options ?? []).filter((o) => o.type !== 'pass').map((o) => (o.type === 'chow' ? `chow ${o.base}` : o.type));
      this.same(`座位 ${id} 對別人的牌能做什麼`, uniq(mine), uniq(theirs));
      if (theirs.length) plan.push({ id, can });
    }
    for (const { id, can } of plan) {
      const reply = this._reply[id], caller = this.styles[id] === 'caller' ? 0.8 : 0.15;
      // 他們同一組會列出用不用赤五兩種；我們固定先用赤五
      const red = (list) => list.slice().sort((a, b) => (b.match(/0/g)?.length ?? 0) - (a.match(/0/g)?.length ?? 0))[0];
      let action = { type: 'pass' };
      if (can.hule && this.chance(0.9)) { reply.hule = '-'; action = { type: 'ron' }; } else if (can.gang.length && this.chance(0.7)) { reply.fulou = red(can.gang); action = { type: 'kong' }; } else if (can.peng.length && this.chance(caller + 0.2)) { reply.fulou = red(can.peng); action = { type: 'pong' }; } else if (can.chi.length && this.chance(caller)) {
        const baseOf = (c) => Math.min(...c.match(/\d/g).map((d) => +d || 5)) - 1 + 9 * 'mps'.indexOf(c[0]), base = baseOf(can.chi[this.rng.int(can.chi.length)]);
        reply.fulou = red(can.chi.filter((c) => baseOf(c) === base));
        action = { type: 'chow', base };
      }
      this.submit(id, action);
    }
  }

  last() {
    const r = this.hand.result, s = this.stats, draw = this._paipu.log.at(-1).at(-1).pingju;
    if (!r) this.fail('對方結束了，我們還沒', this.hand.phase, this._paipu.log.at(-1).at(-1));
    this.same('有沒有人胡', r.wins.map((w) => w.seat), this.wins.map((w) => this.id(w.l)));
    for (const [i, w] of this.wins.entries()) {
      const { score } = r.wins[i], names = score.items.map((x) => x.name);
      if (w.damanguan) this.same('役滿倍數', score.yakuman, w.damanguan); else this.same('翻符', [score.han, score.fu], [w.fanshu, w.fu]);
      for (const n of names) s.yaku[n] = (s.yaku[n] ?? 0) + 1;
      if (r.wins[i].liable !== null) s.yaku['（包牌）'] = (s.yaku['（包牌）'] ?? 0) + 1;
    }
    if (r.loser !== null && r.honba > 0 && r.wins.some((w) => w.liable !== null)) throw new KnownDifference('包牌榮和的本場棒');
    const reason = r.reason ?? r.winType + (r.wins.length > 1 ? ` ×${r.wins.length}` : '');
    s.ends[reason] = (s.ends[reason] ?? 0) + 1;
    s.hands++;
    this.same('寶牌', this.hand.doraIndicators.map(paiOf), this._model.shan.baopai);
    if (draw && r.reason === '荒牌流局') {
      for (let l = 0; l < 4; l++) {
        this.same('有沒有聽牌', r.tenpai[this.id(l)], draw.shoupai[l] !== '');
      }
    }
    this.match.finishHand();
    this.auditor.afterHand(this.match, r);
    if (!this.match.over) this.same(`點數（${reason}）`, this.match.points, this._model.defen);
    super.last();
  }

  jieju() {
    super.jieju();
    this.same('有沒有結束', this.match.over, true);
    this.same('最後點數', this.match.points, this._paipu.defen);
    const rank = [0, 0, 0, 0], total = [0, 0, 0, 0];
    for (const p of this.match.placement) { rank[p.seat] = p.rank; total[p.seat] = p.total.toFixed(1); }
    this.same('名次', rank, this._paipu.rank);
    this.same('總分', total, this._paipu.point);
    this.stats.matches++;
  }

  // 不等待、不顯示
  delay(callback) { callback(); }
  say() {}
  notify_players() {}
}

export function crosscheck({ matches = 10, seed = 'crosscheck', onError = null, seconds = Infinity } = {}) {
  const end = Date.now() + seconds * 1000;
  const stats = { matches: 0, hands: 0, steps: 0, errors: 0, known: 0, ends: {}, yaku: {} };
  for (let i = 0; i < matches && Date.now() < end; i++) {
    try { new Lockstep(`${seed}/${i}`, stats).do_sync(); } catch (e) { if (e instanceof KnownDifference) { stats.known++; continue; } if (!onError) throw e; stats.errors++; onError(e); }
  }
  return stats;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const seen = new Map();
  const stats = crosscheck({ matches: Number(process.argv[2] ?? 100), seed: process.argv[3] ?? 'crosscheck', seconds: Number(process.argv[4] ?? Infinity), onError: (e) => { const key = e.message.split('\n')[0]; if (!seen.has(key)) console.error(e.stack.split('\n').slice(0, 9).join('\n')); seen.set(key, (seen.get(key) ?? 0) + 1); } });
  console.log(JSON.stringify({ ...stats, kinds: Object.fromEntries(seen) }));
}

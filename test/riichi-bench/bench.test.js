// @ts-nocheck
/** 比較外部策略用的 mjai 介面：和直接呼叫一樣、不外洩看不到的牌、出錯會計數 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBot } from '../../src/ai/riichi/bots.js';
import { HandEngine } from '../../src/core/riichi/engine.js';
import { buildWall } from '../../src/core/riichi/wall.js';
import { OURS } from '../../scripts/riichi-lab/crosscheck.js';
import { ExternalBot } from '../../scripts/riichi-lab/bench/external.js';
import { Feed, kindOfPai, paiOf, paiOfKind, possibleActions, toAction } from '../../scripts/riichi-lab/bench/mjai.js';
import { playMatch } from '../../scripts/riichi-lab/bench/play.js';
import { compare, measure } from '../../scripts/riichi-lab/bench/stats.js';
import { TableView } from '../../scripts/riichi-lab/bench/table-view.js';
import { verify } from '../../scripts/riichi-lab/bench/verify.js';

const BAD = fileURLToPath(new URL('./bad-bot.js', import.meta.url));
const matchOf = (hand) => ({ hand, current: { roundHand: 0 } });
const handOf = (script) => new HandEngine({ rules: OURS, dealer: 0, wallOrder: buildWall(script), dice: [1, 1] }).start();
const cut = (hand, label, ready = false) => { const seat = hand.turn.seat; hand.submit(seat, hand.turnOptions.find((o) => o.type === 'discard' && paiOf(o.tile) === label && !!o.ready === ready)); };

test('牌名：赤五、白發中', () => {
  assert.deepEqual([27, 28, 29, 30, 31, 32, 33].map((k) => paiOfKind(k)), ['E', 'S', 'W', 'N', 'C', 'F', 'P']);
  assert.deepEqual([paiOf(16), paiOf(17), paiOf(52), paiOf(88)], ['5mr', '5m', '5pr', '5sr']);
  for (let id = 0; id < 136; id++) assert.equal(kindOfPai(paiOf(id)), id >> 2);
  assert.throws(() => kindOfPai('6mr'), RangeError);
});

test('走介面的 basic、standard 和直接呼叫完全相同', async () => {
  for (const kind of ['basic', 'standard']) {
    const r = verify(kind, 1, `介面-${kind}`);
    await r.close();
    assert.ok(r.steps > 200);
    for (const f of r.faults) assert.deepEqual(f, { illegal: 0, timeout: 0, crash: 0, error: 0, fill: {} });
  }
});

test('只給看得到的：把別家手牌、牌山、裏寶牌全部換掉，送給策略的每一行都不變', () => {
  const feeds = [0, 1, 2, 3].map((s) => new Feed(s)), logs = [[], [], [], []], bots = [0, 1, 2, 3].map(() => createBot('standard'));
  let checked = 0;
  const agents = [0, 1, 2, 3].map((seat) => ({
    decide(obs, req, match) {
      const { hand } = match, fresh = hand !== feeds[seat].hand;
      if (fresh) logs[seat] = [];
      logs[seat].push(...feeds[seat].take(match).filter((e) => e.type !== 'start_game'));
      const at = logs[seat].findIndex((e) => e.type === 'start_kyoku'), sent = JSON.stringify(logs[seat].slice(at)), can = JSON.stringify(possibleActions(hand, req));
      // 看不到的牌：互相對調
      const shown = new Set(hand.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards.map((d) => d.tile), ...(p.seat === seat ? [...p.hand, p.drawn] : [])]).concat(hand.doraIndicators));
      const hidden = Array.from({ length: 136 }, (_, i) => i).filter((id) => !shown.has(id)), swap = new Map(hidden.map((id, i) => [id, hidden[(i + 7) % hidden.length]])), to = (id) => swap.get(id) ?? id;
      const fake = Object.assign(Object.create(Object.getPrototypeOf(hand)), hand, {
        seed: '別的種子', wall: { ...hand.wall, tiles: hand.wall.tiles.map(to) },
        players: hand.players.map((p) => (p.seat === seat ? p : { ...p, hand: p.hand.map(to), drawn: p.drawn === null ? null : to(p.drawn) })),
        events: hand.events.map((e) => (e.type === 'handStart' ? { ...e, data: { ...e.data, seed: 'x' } } : e.seat === seat ? e : e.type === 'deal' ? { ...e, data: { tiles: e.data.tiles.map(to), order: e.data.order.map(to) } } : e.type === 'draw' ? { ...e, tile: to(e.tile) } : e)).filter((e) => e.type !== 'pass'),
      });
      const again = new Feed(seat).take({ ...match, hand: fake, current: match.current }).filter((e) => e.type !== 'start_game');
      assert.equal(JSON.stringify(again), sent);
      assert.equal(JSON.stringify(possibleActions(fake, req)), can);
      assert.ok(!/ura|seed|couldWin/.test(sent));
      checked++;
      return bots[seat].decide(obs, req);
    },
  }));
  playMatch({ agents, seed: '看不到' });
  assert.ok(checked > 300);
});

test('TableView 還原的場面和引擎給自己看的一致', () => {
  const feeds = [0, 1, 2, 3].map((s) => new Feed(s)), views = [0, 1, 2, 3].map(() => new TableView()), names = (l) => l.map(paiOf);
  const kinds = new Set();
  // 亂打的會一直吃碰槓、立直，各種事件都走得到
  const agents = [0, 1, 2, 3].map((seat) => { const bot = createBot(seat ? 'random' : 'simple', { seed: `還原${seat}` }); return { decide(obs, req, match) {
    for (const e of feeds[seat].take(match)) { views[seat].on(e); kinds.add(e.type); }
    const mine = views[seat].obs();
    const brief = (o) => ({ d: o.wall.drawable, dora: names(o.dora), points: o.match.points, sticks: o.match.deposits, wind: [o.match.roundWind, o.match.roundHand, o.match.honba], hand: names(o.seats[seat].hand), drawn: o.seats[seat].drawn === null ? null : paiOf(o.seats[seat].drawn),
      seats: o.seats.map((s) => [s.wind, s.isDealer, s.concealedCount, s.ready.declared, s.ready.double, s.ready.ippatsu, s.melds.map((m) => [m.type, m.kong, names(m.tiles).sort().join(), m.fromSeat]), s.discards.map((d) => [paiOf(d.tile), d.claimed, d.fromDrawn, d.readyDeclared])]) });
    assert.deepEqual(brief(mine), brief(obs));
    return bot.decide(obs, req);
  } }; });
  for (let i = 0; i < 40; i++) { for (let s = 0; s < 4; s++) feeds[s] = new Feed(s); playMatch({ agents, seed: `還原${i}` }); }
  for (const type of ['start_kyoku', 'tsumo', 'dahai', 'reach', 'reach_accepted', 'chi', 'pon', 'daiminkan', 'ankan', 'kakan', 'dora']) assert.ok(kinds.has(type), type);
});

test('吃：有赤五時兩種吃法都能選，選哪個就用哪個', () => {
  const hand = handOf({ hands: ['19m19p19sESWNCFP', '', '', ''], draws: '4m' });
  const p = hand.players[1];
  // 直接擺出想要的手牌：赤五萬、普通五萬、六萬
  const want = [16, 17, 20], rest = p.hand.filter((id) => !want.includes(id)).slice(0, 10);
  p.hand = [...want, ...rest].sort((a, b) => a - b);
  cut(hand, '4m');
  const req = hand.requestFor(1), chi = possibleActions(hand, req).filter((a) => a.type === 'chi' && a.consumed.includes('6m'));
  assert.deepEqual(chi.map((a) => a.consumed), [['5mr', '6m'], ['5m', '6m']]);
  assert.deepEqual(toAction(hand, req, chi[1]).tiles, [17, 20]);
  assert.deepEqual(toAction(hand, req, chi[0]).tiles, [16, 20]);
  assert.equal(toAction(hand, req, { ...chi[0], consumed: ['2m', '3m'] }), null);
});

test('立直：可以立直的牌列在 candidates；一般切牌和宣言牌分開', () => {
  const hand = handOf({ hands: ['234m567p345s6788s', '', '', ''], draws: 'E' }), req = hand.requestFor(0), can = possibleActions(hand, req), reach = can.find((a) => a.type === 'reach');
  assert.ok(reach.candidates.some((c) => c.pai === 'E' && c.tsumogiri));
  assert.equal(toAction(hand, req, { type: 'dahai', pai: 'E', tsumogiri: true }).ready, undefined);
  assert.equal(toAction(hand, req, { type: 'dahai', pai: 'E', tsumogiri: true }, true).ready, true);
  assert.equal(toAction(hand, req, { type: 'dahai', pai: '2m', tsumogiri: false }, true), null);
  assert.equal(toAction(hand, req, { type: 'dahai', pai: 'E', tsumogiri: false }), null, '手切摸切要說對');
  assert.equal(toAction(hand, req, { type: 'dahai', actor: 2, pai: 'E', tsumogiri: true }), null, '不能替別人打');
});

test('碰的事件；別家的配牌和摸牌是問號', () => {
  // 0 打 5 筒，2 碰
  const hand = handOf({ hands: ['5p19m19sESWNCFP1p', '234m234s46p789s99m', '55p147m258s2369p1m', ''], draws: '9p' }), feed = new Feed(3), out = [];
  cut(hand, paiOf(hand.players[0].hand.find((id) => id >> 2 === 13)));
  for (const { seat } of hand.pending()) hand.submit(seat, seat === 2 ? { type: 'pong' } : { type: 'pass' });
  out.push(...feed.take(matchOf(hand)));
  const pon = out.find((e) => e.type === 'pon');
  assert.deepEqual([pon.actor, pon.target, pon.consumed.length], [2, 0, 2]);
  assert.ok(pon.consumed.every((x) => x.startsWith('5p')));
  assert.equal(out.find((e) => e.type === 'start_kyoku').tehais.filter((h) => h[0] === '?').length, 3);
  assert.ok(out.filter((e) => e.type === 'tsumo' && e.actor !== 3).every((e) => e.pai === '?'));
});

test('不合法、當掉、超時、不是 JSON、自己回報錯誤：都計數，牌局照樣打完', async () => {
  const want = { illegal: 'illegal', crash: 'crash', hang: 'timeout', text: 'illegal', error: 'error' };
  await Promise.all(Object.entries(want).map(async ([mode, kind]) => {
    const seen = [], bot = new ExternalBot({ name: mode, command: process.execPath, args: [BAD, mode], timeout: 300, onFault: (f) => seen.push(f.kind) });
    playMatch({ agents: [bot, createBot('basic'), createBot('basic'), createBot('basic')], seed: '壞' });
    await bot.close();
    assert.ok(bot.faults[kind] >= 1, `${mode}: ${JSON.stringify(bot.faults)}`);
    assert.equal(seen.length, bot.faults.illegal + bot.faults.timeout + bot.faults.crash + bot.faults.error);
  }));
});

test('轉接自己補的決定會分開計數', async () => {
  const bot = new ExternalBot({ name: 'fill', command: process.execPath, args: [BAD, 'fill'] });
  playMatch({ agents: [bot, createBot('basic'), createBot('basic'), createBot('basic')], seed: '補' });
  await bot.close();
  assert.ok(bot.faults.fill['測試'] > 10);
});

test('成對比較：同一份資料差是 0；兩邊加同樣的量，差的誤差是 0', () => {
  const row = (wall, ev) => ({ wall, ev, hands: 40, rank: [1, 1, 1, 1], win: 8, tsumo: 3, deal: 4, points: 5e4, lost: 3e4, riichi: 6, open: 5, total: 0 });
  const a = [row(0, 1000), row(1, -3000), row(2, 5000)], b = a.map((r) => ({ ...r, ev: r.ev - 400 }));
  assert.deepEqual(compare(a, a)['每局輸贏'], [0, 0]);
  const [d, se] = compare(a, b)['每局輸贏'];
  assert.ok(Math.abs(d - 10) < 1e-9 && se < 1e-9);
  assert.equal(measure(a)['每局輸贏'][0], 25);
});

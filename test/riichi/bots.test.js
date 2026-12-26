// @ts-check
/** 日麻電腦打法：打得完、都合法、不偷看，還有幾個一看就知道對錯的局面 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playMatch } from '../../scripts/riichi-lab/arena.js';
import { BOT_KINDS, createBot } from '../../src/ai/riichi/bots.js';
import { discardOrder, readTable } from '../../src/ai/riichi/table.js';
import { RiichiAuditor } from '../../src/core/riichi/auditor.js';
import { createRules } from '../../src/core/riichi/rules.js';
import { Match } from '../../src/core/riichi/match.js';
import { kindOf } from '../../src/core/tiles.js';

/** '123m456p11z' → 牌種；字牌 1–7 = 東南西北中發白 @param {string} text */
const kindsOf = (text) => [...text.matchAll(/(\d+)([mpsz])/g)].flatMap(([, n, s]) => [...n].map((d) => 'mpsz'.indexOf(s) * 9 + Number(d) - 1));

/**
 * 排一個局面，自己是座位 0（東家）。
 * @param {{hand:string, drawn?:string, rivers?:string[], riichi?:number[], melds?:any[], dora?:string, drawable?:number, points?:number[]}} o
 */
function scene({ hand, drawn, rivers = ['', '', '', ''], riichi = [], melds = [], dora = '1z', drawable = 40, points = [25000, 25000, 25000, 25000] }) {
  const used = new Uint8Array(34), take = (/** @type {number} */ k) => k * 4 + 3 - used[k]++; // 先拿不是赤牌的
  const indicators = kindsOf(dora).map(take), mine = kindsOf(hand).map(take), draw = drawn ? kindsOf(drawn).map(take)[0] : null;
  const made = melds.map((m) => { const tiles = kindsOf(m.tiles).map(take); return { type: m.type, kong: null, tiles, claimedTile: tiles[0], fromSeat: 3 }; });
  const seats = [0, 1, 2, 3].map((seat) => ({
    seat, wind: seat, isDealer: seat === 0, hand: seat ? null : mine, drawn: seat ? null : draw, melds: seat ? [] : made, concealedCount: 13, hasDrawnTile: false, furiten: false,
    discards: kindsOf(rivers[seat]).map((k, i, all) => ({ tile: take(k), claimed: false, fromDrawn: false, readyDeclared: riichi.includes(seat) && i === all.length - 1 })),
    ready: { declared: riichi.includes(seat), double: false, ippatsu: false },
  }));
  return { viewer: 0, phase: 'turn', turnSeat: 0, wall: { drawable }, dora: indicators, seats, match: { points, roundWind: 0, honba: 0, deposits: 0 } };
}
const ids = (/** @type {any} */ obs) => [...obs.seats[0].hand, ...(obs.seats[0].drawn === null ? [] : [obs.seats[0].drawn])];
const turn = (/** @type {any} */ obs, /** @type {string} */ ready = '') => ({ kind: 'turn', seat: 0, tile: null, fromSeat: null, options: [...ids(obs).map((tile) => ({ type: 'discard', tile })), ...ids(obs).filter((id) => kindsOf(ready).includes(kindOf(id))).map((tile) => ({ type: 'discard', tile, ready: true }))] });
const name = (/** @type {any} */ a) => `${a.ready ? '立直 ' : ''}${a.type === 'discard' ? `${(kindOf(a.tile) % 9) + 1}${'mpsz'[(kindOf(a.tile) / 9) | 0]}` : a.type}`;

test('四家打完整場：每一步合法、牌張守恆', () => {
  const auditor = new RiichiAuditor(), agents = ['standard', 'aggressive', 'cautious', 'basic'].map((k) => createBot(k));
  const match = playMatch({ agents, seed: 'bots', onHand: (hand) => auditor.afterStep(hand) });
  assert.equal(match.points.reduce((a, b) => a + b), 100000);
  assert.deepEqual(match.placement?.map((p) => p.rank), [1, 2, 3, 4]);
});

test('每一種打法都能建立；不認得的名稱會報錯', () => {
  for (const kind of BOT_KINDS) assert.equal(typeof createBot(kind).decide, 'function');
  assert.throws(() => createBot('沒有這種'), RangeError);
});

test('不偷看：就算把別家的牌也給它，決定還是一樣', () => {
  const match = new Match({ seed: 'peek', startingDealer: 0 }), bot = createBot('standard');
  const hand = match.startHand();
  let n = 0;
  while (!hand.result) for (const { seat } of hand.pending()) {
    const req = hand.requestFor(seat);
    if (!req) continue;
    const action = bot.decide(match.observe(seat), req);
    assert.deepEqual(bot.decide(match.observe(-1), req), action);
    hand.submit(seat, action);
    n++;
  }
  assert.ok(n > 20);
});

test('同樣的局面一定做同樣的決定', () => {
  const play = () => { const m = playMatch({ agents: [0, 1, 2, 3].map(() => createBot('standard')), seed: 'same', rules: createRules({ rounds: 1 }) }); return m.points; };
  assert.deepEqual(play(), play());
});

test('早巡聽兩面就立直', () => {
  const obs = scene({ hand: '234m567p34588s67s', drawn: '3z', drawable: 50 });
  assert.equal(name(createBot('standard').decide(obs, turn(obs, '3z'))), '立直 3z');
});

test('有人立直、自己還很遠：打現物', () => {
  const obs = scene({ hand: '1479m258p1369s12z', drawn: '6z', rivers: ['3z', '9p4z9m', '', ''], riichi: [1], drawable: 40 });
  assert.equal(name(createBot('standard').decide(obs, turn(obs))), '9m');
});

test('碰役牌：一向聽變聽牌就碰；沒有役的牌不碰', () => {
  const hand = '234m67p88s55z345s4z', ask = (/** @type {string} */ tile) => { const obs = scene({ hand, drawable: 24, dora: '4s' }), k = kindsOf(tile)[0]; return createBot('standard').decide({ ...obs, phase: 'claim' }, { kind: 'claim', seat: 0, tile: k * 4, fromSeat: 2, options: [{ type: 'pong' }, { type: 'pass' }] }); };
  assert.equal(ask('5z').type, 'pong');
  assert.equal(ask('8s').type, 'pass');
});

test('對子多的時候也會碰役牌：不能只看七對子那條路', () => {
  // 一般型三向聽、七對子二向聽；以前只算七對子，連中都不碰
  const obs = scene({ hand: '156m2255p2268s55z', drawable: 40, dora: '3p' }), k = kindsOf('5z')[0];
  assert.equal(createBot('standard').decide({ ...obs, phase: 'claim' }, { kind: 'claim', seat: 0, tile: k * 4, fromSeat: 2, options: [{ type: 'pong' }, { type: 'pass' }] }).type, 'pong');
});

test('已經有役、吃了就聽牌：吃', () => {
  const obs = scene({ hand: '55668m77p', melds: [{ type: 'pong', tiles: '111z' }, { type: 'pong', tiles: '999p' }], drawable: 34, dora: '9s' }), k = kindsOf('7m')[0];
  assert.equal(createBot('standard').decide({ ...obs, phase: 'claim' }, { kind: 'claim', seat: 0, tile: k * 4, fromSeat: 3, options: [{ type: 'chow', base: k - 1 }, { type: 'chow', base: k - 2 }, { type: 'pass' }] }).type, 'chow');
});

test('打牌順序：碰會跳過中間的人，立直之後別人打過的牌都安全', () => {
  // 東家打 1 索被西家碰，西家打 9 筒，北家打 2 萬
  const seats = [
    { seat: 0, isDealer: true, wind: 0, melds: [], discards: [{ tile: 72, claimed: true }] }, { seat: 1, isDealer: false, wind: 1, melds: [], discards: [] },
    { seat: 2, isDealer: false, wind: 2, melds: [{ type: 'pong', tiles: [72, 73, 74], claimedTile: 72, fromSeat: 0 }], discards: [{ tile: 68 }] }, { seat: 3, isDealer: false, wind: 3, melds: [], discards: [{ tile: 4 }] },
  ];
  assert.deepEqual(discardOrder(seats).map((o) => [o.seat, o.kind]), [[0, 18], [2, 17], [3, 1]]);
  const t = readTable(scene({ hand: '1479m258p1369s12z', rivers: ['3z', '9p', '5s', '6m'], riichi: [1] }), 0), risk = t.threats[0].risk;
  assert.deepEqual([risk[kindsOf('9p')[0]], risk[kindsOf('5s')[0]], risk[kindsOf('6m')[0]]], [0, 0, 0]);
  assert.ok(risk[kindsOf('3z')[0]] > 0, '立直前別人打的不算');
});

test('跟 majiang-ai 同桌：兩邊的引擎同步打完一場', async (t) => {
  try { await import('@kobalab/majiang-ai'); } catch { return t.skip('沒有安裝 majiang-ai'); }
  const { playVersus } = await import('../../scripts/riichi-lab/versus.js');
  // 東風戰太短的話也算；重點是點數每局都跟 majiang-core 一樣
  const match = playVersus({ agents: [createBot('standard'), createBot('basic'), createBot('basic'), null], seed: 'versus', startingDealer: 0 });
  assert.ok(match.over);
});

test('建議：跟自己會打的一模一樣，列得出理由，也不偷看', () => {
  for (const kind of ['standard', 'aggressive', 'cautious', 'basic']) {
    const match = new Match({ seed: `advise-${kind}`, startingDealer: 0 }), bot = createBot(kind);
    let turns = 0, calls = 0;
    for (let n = 0; n < 3 && !match.over; n++) {
      const hand = match.startHand();
      while (!hand.result) for (const { seat } of hand.pending()) {
        const req = hand.requestFor(seat);
        if (!req) continue;
        const obs = match.observe(seat), action = bot.decide(obs, req), advice = bot.advise(obs, req);
        assert.deepEqual(advice.action, action);
        assert.deepEqual(bot.advise(match.observe(-1), req), advice);
        assert.equal(bot.trace, null);
        if (action.type === 'discard' && req.options.filter((/** @type {any} */ o) => o.type === 'discard' && !o.ready).length > 1) { // 只剩一張能打（立直後）就沒得比
          assert.equal(advice.rows[0].tile, action.tile);
          assert.equal(new Set(advice.rows.map((r) => r.kind)).size, advice.rows.length, '一種牌一列');
          for (const r of advice.rows) assert.ok(r.rate >= 0 && r.rate <= 1 && Number.isFinite(r.score) && r.count >= 0);
          turns++;
        }
        if (advice.calls.length) calls++;
        hand.submit(seat, action);
      }
      match.finishHand();
    }
    assert.ok(turns > 40, `${kind} ${turns}`);
    if (kind !== 'basic') assert.ok(calls > 0, kind);
  }
});

test('建議：進張和聽張數得對；有人立直時安全牌的放槍率是 0', () => {
  const obs = scene({ hand: '234m678m234s46p88p', drawn: '1z', dora: '4z' }), a = createBot('standard').advise(obs, turn(obs, '1z'));
  const east = a.rows.find((r) => r.kind === 27);
  assert.deepEqual([east?.shanten, east?.kinds, east?.count], [0, [13], 4]);
  const danger = scene({ hand: '19m19p19s1234567z', drawn: '5m', dora: '4z', rivers: ['', '1m9m', '', ''], riichi: [1] }), b = createBot('standard').advise(danger, turn(danger));
  assert.equal(b.riichi, true);
  assert.equal(b.rows.find((r) => r.kind === 0)?.rate, 0);
  assert.ok((b.rows.find((r) => r.kind === 4)?.rate ?? 0) > 0);
});

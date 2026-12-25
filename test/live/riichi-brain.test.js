// @ts-check
/** 日麻看畫面打牌：只給「畫面上看得到的」，記牌、合法動作、決定都要跟引擎真的一樣。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBot } from '../../src/ai/riichi/bots.js';
import { chowBoxes, claimRequest, turnRequest } from '../../src/assist/riichi/legal.js';
import { RiichiTracker, labelOfId } from '../../src/assist/riichi/tracker.js';
import { Match } from '../../src/core/riichi/match.js';
import { createRules } from '../../src/core/riichi/rules.js';
import { Rng } from '../../src/core/rng.js';
import { LABELS, kindOf } from '../../src/core/tiles.js';

/** 引擎的觀察 → 畫面上看得到的 @param {any} obs @returns {any} */
function screenOf(obs) {
  const me = obs.seats[0];
  return {
    hand: me.hand.map(labelOfId), drawn: me.drawn === null ? null : labelOfId(me.drawn),
    melds: obs.seats.map((/** @type {any} */ s) => s.melds.map((/** @type {any} */ m) => (m.kong === 'concealed' ? { type: 'concealedKong', tiles: ['back', ...m.tiles.slice(1, 3).map(labelOfId), 'back'] } : { type: m.type, tiles: m.tiles.map(labelOfId), called: m.tiles.indexOf(m.claimedTile), from: m.fromSeat }))),
    rivers: obs.seats.map((/** @type {any} */ s) => s.discards.filter((/** @type {any} */ d) => !d.claimed).map((/** @type {any} */ d) => labelOfId(d.tile))),
    side: obs.seats.map((/** @type {any} */ s) => { const i = s.discards.filter((/** @type {any} */ d) => !d.claimed).findIndex((/** @type {any} */ d) => d.readyDeclared); return i < 0 ? null : i; }),
    ready: obs.seats.map((/** @type {any} */ s) => s.ready.declared), last: obs.lastDiscard?.seat ?? null, dora: obs.dora.map(labelOfId), points: obs.match.points, honba: obs.match.honba, deposits: obs.match.deposits, wall: obs.wall.drawable,
    roundWind: obs.match.roundWind, roundHand: obs.match.roundHand, seatWind: me.wind,
  };
}
/** 比得出來的都比；fromDrawn、看不到的不比 @param {any} o */
const shape = (o) => ({
  dora: o.dora.map(labelOfId), wall: o.wall.drawable, last: o.lastDiscard && [o.lastDiscard.seat, labelOfId(o.lastDiscard.tile)],
  match: ['roundWind', 'roundHand', 'dealer', 'honba', 'deposits', 'points'].map((k) => o.match[k]),
  seats: o.seats.map((/** @type {any} */ s) => ({
    wind: s.wind, dealer: s.isDealer, n: s.seat ? null : s.concealedCount, hand: s.seat ? null : s.hand.map(labelOfId), drawn: s.seat || s.drawn === null ? null : labelOfId(s.drawn),
    melds: s.melds.map((/** @type {any} */ m) => [m.type, m.kong === 'added' ? 'exposed' : m.kong, m.fromSeat, m.claimedTile === null ? null : labelOfId(m.claimedTile), m.tiles.map(labelOfId).sort().join(' ')]),
    discards: s.discards.map((/** @type {any} */ d) => `${labelOfId(d.tile)}${d.claimed ? '*' : ''}`), ready: s.ready.declared,
  })),
});
const actionKey = (/** @type {any} */ a) => [a.type, a.tile === undefined ? '' : labelOfId(a.tile), a.ready ? 'r' : '', a.kind ?? a.base ?? ''].join();
/** 亮著哪些鈕 @param {any} req */
const litOf = (req) => { const has = (/** @type {(o:any) => boolean} */ f) => req.options.some(f); return { win: has((o) => /tsumo|ron/.test(o.type)), abort: has((o) => o.type === 'abort'), kong: has((o) => /kong/i.test(o.type)), ready: has((o) => o.ready), pong: has((o) => o.type === 'pong'), chow: has((o) => o.type === 'chow') }; };

/** 截圖看不出手切還是摸切：拿真的牌局來比時也遮掉 @param {any} obs */
const blurred = (obs) => ({ ...obs, seats: obs.seats.map((/** @type {any} */ s) => ({ ...s, discards: s.discards.map((/** @type {any} */ d) => ({ ...d, fromDrawn: null })) })) });

for (const [kind, games] of /** @type {[string, number][]} */ ([['simple', 12], ['standard', 4]])) test(`跟著引擎打 ${games} 場（${kind}）：只看畫面記的牌桌、能做的動作、電腦的決定都跟引擎一樣`, () => {
  const bot = createBot(kind), rng = new Rng('riichi-live'), seenKinds = new Set();
  let asked = 0, ippatsu = 0;
  for (let g = 0; g < games; g++) {
    const match = new Match({ rules: createRules({ rounds: 1 }), seed: `live-${g}`, names: ['a', 'b', 'c', 'd'] });
    while (!match.over) {
      const hand = match.startHand(), tracker = new RiichiTracker();
      while (!hand.result) {
        const obs = match.observe(0);
        tracker.update(screenOf(obs));
        assert.deepEqual(shape(tracker.observation()), shape(obs), `第 ${g} 場`);
        for (const [i, s] of tracker.observation().seats.entries()) {
          const want = obs.seats[i];
          // 宣言牌被拿走時看不出是不是雙立直、一發
          if (!want.discards.some((/** @type {any} */ d) => d.readyDeclared && d.claimed)) { assert.deepEqual([s.ready.double, s.ready.ippatsu], [want.ready.double, want.ready.ippatsu], `座位 ${i} 雙立直、一發`); if (s.ready.ippatsu) ippatsu++; }
        }
        for (const req of hand.pending()) {
          const real = match.observe(req.seat);
          // 別家一半的時候亂打、愛吃碰，才會出現各種副露
          const wild = req.options.filter((/** @type {any} */ o) => /chow|pong|kong/i.test(o.type)), act = wild.length && rng.int(2) ? wild[rng.int(wild.length)] : bot.decide(real, req);
          if (req.seat === 0) {
            asked++;
            const mine = tracker.observation(), lit = litOf(req);
            const got = req.kind === 'turn' ? turnRequest(mine, lit, new Set(req.forbiddenDiscards.map(kindOf))) : req.kind === 'claim' && req.options.some((/** @type {any} */ o) => /chow|pong|kong/.test(o.type)) ? claimRequest(mine, req.fromSeat, mine.lastDiscard.tile, lit) : null;
            if (got && !(real.seats[0].ready.declared)) {
              assert.deepEqual(got.options.map(actionKey).sort(), req.options.map(actionKey).sort());
              for (const o of req.options) seenKinds.add(o.ready ? 'ready' : o.type);
              assert.equal(actionKey(bot.decide(mine, got)), actionKey(bot.decide(blurred(real), req)));
            }
          }
          hand.submit(req.seat, act);
        }
      }
      match.finishHand();
    }
  }
  assert.ok(asked > games * 60, `問了 ${asked} 次`);
  if (kind !== 'simple') return;
  assert.ok(ippatsu > 5, '有看到一發');
  for (const k of ['ron', 'tsumo', 'ready', 'chow', 'pong', 'kong', 'concealedKong', 'addedKong', 'discard']) assert.ok(seenKinds.has(k), `有遇到 ${k}`);
});

const blank = { hand: ['1m'], drawn: null, melds: [[], [], [], []], rivers: [[], [], [], []], side: [null, null, null, null], ready: [false, false, false, false], last: null };
const thrown = (/** @type {RiichiTracker} */ t, /** @type {number} */ seat) => t.observation().seats[seat].discards.map((/** @type {any} */ d) => LABELS[kindOf(d.tile)] + (d.claimed ? '*' : ''));

test('牌河被蓋住、看不清楚：用記得的補，不會變短', () => {
  const t = new RiichiTracker();
  t.update({ ...blank, rivers: [['1p', '2p'], ['E'], [], []] });
  t.update({ ...blank, rivers: [null, [], [], []] });
  assert.deepEqual([thrown(t, 0), thrown(t, 1)], [['1p', '2p'], ['E']]);
  t.update({ ...blank, rivers: [['1p', '?', '3p'], ['E'], [], []] });
  assert.deepEqual(thrown(t, 0), ['1p', '2p', '3p']);
});

test('自己打的被碰走：牌河上看不到了，還是算打過（振聽）', () => {
  const t = new RiichiTracker(), hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 3p 4p E E'.split(' ');
  t.update({ ...blank, hand, rivers: [['N', '5p'], [], [], []], last: 0 });
  assert.equal(t.observation().seats[0].furiten, true, '聽 2、5 筒，打過 5 筒');
  t.update({ ...blank, hand, rivers: [['N'], [], [], []], melds: [[], [{ type: 'pong', tiles: ['5p', '5p', '5p'], called: 0, from: 0 }], [], []] });
  assert.deepEqual(thrown(t, 0), ['N', '5p*']);
  assert.equal(t.observation().seats[0].furiten, true);
  // 副露一次沒讀到、讀錯都不會忘記，也不會再補一張
  t.update({ ...blank, hand, rivers: [['N', '9s'], [], [], []], melds: [[], null, [], []] });
  t.update({ ...blank, hand, rivers: [['N', '9s'], [], [], []], melds: [[], [{ type: 'pong', tiles: ['5p', '5p', '5p'], called: 0, from: 0 }], [], []] });
  assert.deepEqual(thrown(t, 0), ['N', '5p*', '9s']);
});

test('一打出來就被拿走、從沒看過：照副露補回去', () => {
  const t = new RiichiTracker();
  t.update({ ...blank, rivers: [[], ['1s'], [], []] });
  t.update({ ...blank, rivers: [[], ['1s'], ['9m'], []], melds: [[], [], [{ type: 'chow', tiles: ['3s', '4s', '5s'], called: 1, from: 1 }], []] });
  assert.deepEqual([thrown(t, 1), thrown(t, 2)], [['1s', '4s*'], ['9m']]);
});

test('被拿走之後又輪到那家打了一張才看到：補在那一張前面', () => {
  const t = new RiichiTracker(), pong = { type: 'pong', tiles: ['P', 'P', 'P'], called: 2, from: 3 };
  t.update({ ...blank, rivers: [[], [], [], ['N', 'F']], last: 3 });
  t.update({ ...blank, rivers: [[], ['1m'], ['2m'], ['N', 'F', '9m']], melds: [[], [pong], [], []], last: 3 });
  assert.deepEqual(thrown(t, 3), ['N', 'F', 'P*', '9m']);
});

test('赤五分得開；認錯多出一張也不會壞掉', () => {
  const t = new RiichiTracker();
  t.update({ ...blank, hand: ['0m', '5m', '5m', '5m'], drawn: '5m', dora: ['0p'] });
  const o = t.observation();
  assert.deepEqual(o.seats[0].hand.map(labelOfId), ['0m', '5m', '5m', '5m']);
  assert.equal(LABELS[kindOf(o.seats[0].drawn)], '5m');
  assert.equal(labelOfId(o.dora[0]), '0p');
});

test('吃法的框跟沙盒列的一樣：赤五、普通五分開，赤的在前', () => {
  const [r, n] = [52, 53], hand = [r, n, 4 * 14, 4 * 11], four = 4 * 12; // 赤五筒 五筒 六筒 三筒，別人打四筒
  assert.deepEqual(chowBoxes([{ type: 'chow', base: 11 }, { type: 'chow', base: 12 }], four, hand).map((b) => b.tiles.map(labelOfId).join(' ')), ['3p 0p', '3p 5p', '0p 6p', '5p 6p']);
});

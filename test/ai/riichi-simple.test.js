// @ts-check
/** 日麻的簡單電腦打法：決定都合法、只看得到自己的牌、幾個一看就知道對不對的局面 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOT_KINDS, createBot, danger } from '../../src/ai/riichi/simple.js';
import { RiichiAuditor } from '../../src/core/riichi/auditor.js';
import { Match } from '../../src/core/riichi/match.js';
import { createRules } from '../../src/core/riichi/rules.js';
import { buildWall } from '../../src/core/riichi/wall.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';
import { sameAction } from '../../src/core/riichi/engine.js';

/** @param {any[]} bots @param {any} o */
function run(bots, o) {
  const match = new Match(o), picks = [];
  while (!match.over) {
    const hand = match.startHand();
    while (!hand.result) for (const req of hand.pending()) {
      const act = bots[req.seat].decide(match.observe(req.seat), req);
      assert.ok(req.options.some((/** @type {any} */ x) => sameAction(x, act)), JSON.stringify(act));
      picks.push(act);
      hand.submit(req.seat, act);
      if (hand.result) break;
    }
    match.finishHand();
  }
  return { match, picks };
}

test('每種打法打完整場，每個決定都合法；有人胡、有人立直', () => {
  for (const kind of BOT_KINDS) {
    const { match, picks } = run([0, 1, 2, 3].map((s) => createBot(kind, { seed: s })), { seed: `bot-${kind}`, rules: createRules() });
    assert.equal(match.points.reduce((a, b) => a + b, 0), 100000);
    if (kind === 'simple') { assert.ok(picks.some((a) => a.ready)); assert.ok(match.history.some((h) => h.type === 'win')); }
  }
  assert.ok(RiichiAuditor);
  assert.throws(() => createBot('nope'), RangeError);
});

test('不偷看：別家手牌換掉，決定不變', () => {
  const bot = createBot('simple'), match = new Match({ seed: 'peek', startingDealer: 0 }), hand = match.startHand(), req = hand.pending()[0], obs = match.observe(0);
  assert.ok(obs.seats.slice(1).every((/** @type {any} */ s) => s.hand === null));
  const act = bot.decide(obs, req);
  for (const s of [1, 2, 3]) hand.players[s].hand.reverse();
  assert.deepEqual(bot.decide(match.observe(0), req), act);
});

test('聽牌就立直；打不出役的時候不亂碰；有人立直就打他的現物', () => {
  const first = (/** @type {any} */ script) => { const m = new Match({ startingDealer: 0, wallOrders: [buildWall({ dora: 'N', ...script })] }), h = m.startHand(); return { m, h, act: createBot('simple').decide(m.observe(0), h.pending()[0]) }; };
  const a = first({ hands: ['234m 678m 234s 46p 88p'], draws: 'E' }).act;
  assert.deepEqual([kindOf(a.tile), a.ready], [kindFromLabel('E'), true]);
  assert.equal(first({ hands: ['234m 678m 234s 46p 88p'], draws: '5p' }).act.type, 'tsumo');
  const foe = { discards: [{ tile: 16 }] }, left = new Uint8Array(34).fill(3);
  assert.equal(danger(4, foe, left), 0, '現物');
  assert.ok(danger(1, foe, left) < danger(2, foe, left), '筋比無筋安全');
});

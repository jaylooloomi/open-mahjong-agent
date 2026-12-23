import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExternalBot } from '../../scripts/bot-bench/external-bot.mjs';
import { buildView, discardOrder, fallbackAction, toAction } from '../../scripts/bot-bench/view.mjs';
import { HeuristicBot } from '../../src/ai/bots.js';
import { HandEngine } from '../../src/core/engine.js';
import { createRules } from '../../src/core/rules.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';

const K = kindFromLabel;
const id = (label, copy = 0) => (K(label) < 34 ? K(label) * 4 + copy : K(label) + 102);
const match = { roundWind: 1, dealer: 2, dealerStreak: 3, seed: '不能外流', handNumber: 77 };
const river = (label, copy, extra = {}) => ({ tile: id(label, copy), claimed: false, readyDeclared: false, fromDrawn: false, ...extra });

/** 固定牌例：座位 1 的視角，莊家是座位 2 */
function sample() {
  const seat = (n, over) => ({
    seat: n, wind: (n - 2 + 4) % 4, concealedCount: 16, hand: null, drawn: null, hasDrawnTile: false, melds: [], flowers: [], discards: [],
    ready: { declared: false, earth: false }, ...over,
  });
  return {
    viewer: 1, phase: 'turn', turnSeat: 1, match,
    wall: { remaining: 60, drawable: 43, reserve: 17, total: 144, head: 70, tail: 130, dice: [1, 2, 3], breakSeat: 0, breakStack: 4 },
    seats: [
      seat(0, { concealedCount: 13, melds: [{ type: 'kong', kong: 'concealed', tiles: [null, null, null, null], claimedTile: null, fromSeat: null }], flowers: [id('f7')], discards: [river('E', 0)] }),
      seat(1, {
        concealedCount: 14, hand: [id('1m'), id('2m'), id('3m'), id('5p'), id('5p', 1), id('9s'), id('C')], drawn: id('9s', 1), hasDrawnTile: true,
        melds: [{ type: 'chow', kong: null, tiles: [id('4s'), id('3s'), id('5s')], claimedTile: id('3s'), fromSeat: 0 }], flowers: [id('f1'), id('f8')],
        discards: [river('N', 0), river('P', 0)],
      }),
      seat(2, { discards: [river('W', 0), river('1p', 0, { claimed: true })] }),
      seat(3, {
        melds: [{ type: 'pong', kong: null, tiles: [id('1p', 1), id('1p'), id('1p', 2)], claimedTile: id('1p'), fromSeat: 2 }],
        discards: [river('S', 0, { fromDrawn: true }), river('9m', 0, { readyDeclared: true })], ready: { declared: true, earth: false },
      }),
    ],
  };
}

const turnReq = {
  kind: 'turn', seat: 1, tile: null, fromSeat: null, forbiddenDiscards: [],
  options: [{ type: 'tsumo' }, { type: 'addedKong', kind: K('5p') }, { type: 'discard', tile: id('9s') }, { type: 'discard', tile: id('9s', 1) }, { type: 'discard', tile: id('9s'), ready: true }, { type: 'discard', tile: id('C') }],
};

test('固定牌例逐欄核對：牌種、副露、花、座位、牌河、張數、聽', () => {
  const obs = sample();
  // 座位 3 拿走座位 2 的 1p；座位 0 的 3s 被座位 1 吃走，牌河也要有
  obs.seats[0].discards.push(river('3s', 0, { claimed: true }));
  const v = buildView(obs, turnReq);
  assert.equal(v.seat, 1);
  assert.deepEqual([v.dealer, v.streak, v.roundWind], [2, 3, 1]);
  assert.deepEqual(v.wall, { remaining: 60, drawable: 43, reserve: 17 });
  assert.deepEqual(v.hand, [0, 1, 2, 13, 13, 26, 26, 31]);
  assert.equal(v.drawn, 26);
  assert.equal(v.afterClaim, null);
  assert.deepEqual(v.players.map((p) => p.wind), [2, 3, 0, 1]);
  assert.deepEqual(v.players.map((p) => p.concealed), [13, 14, 16, 16]);
  assert.deepEqual(v.players.map((p) => p.declared), [false, false, false, true]);
  assert.deepEqual(v.players[1].flowers, [34, 41]);
  assert.deepEqual(v.players[0].flowers, [40]);
  assert.deepEqual(v.players[0].melds, [{ type: 'kong', kong: 'concealed', tiles: null, claimed: null, from: null }]);
  assert.deepEqual(v.players[1].melds, [{ type: 'chow', kong: null, tiles: [20, 21, 22], claimed: 20, from: 0 }]);
  assert.deepEqual(v.players[3].melds, [{ type: 'pong', kong: null, tiles: [9, 9, 9], claimed: 9, from: 2 }]);
  assert.deepEqual(v.players[3].discards[1], { k: 8, claimed: false, ready: true, drawn: false });
  assert.deepEqual(v.order.map((d) => [d.seat, d.k, d.by]), [[2, 29, null], [3, 28, null], [0, 27, null], [1, 30, null], [2, 9, 3], [3, 8, null], [0, 20, 1], [1, 33, null]]);
  assert.deepEqual(v.options, [{ t: 'tsumo' }, { t: 'addedKong', k: 13 }, { t: 'discard', k: 26, ready: false }, { t: 'discard', k: 26, ready: true }, { t: 'discard', k: 31, ready: false }]);
});

test('動作對回我們的選項：同種牌先打剛摸的；對不上回 null', () => {
  const obs = sample();
  assert.deepEqual(toAction({ t: 'discard', k: 26 }, turnReq, obs), { type: 'discard', tile: id('9s', 1) });
  assert.deepEqual(toAction({ t: 'discard', k: 26, ready: true }, turnReq, obs), { type: 'discard', tile: id('9s'), ready: true });
  assert.deepEqual(toAction({ t: 'addedKong', k: 13 }, turnReq, obs), { type: 'addedKong', kind: 13 });
  assert.equal(toAction({ t: 'addedKong', k: 12 }, turnReq, obs), null);
  assert.equal(toAction({ t: 'discard', k: 0 }, turnReq, obs), null);
  assert.equal(toAction({ t: 'discard', k: 31, ready: true }, turnReq, obs), null);
  assert.equal(toAction(null, turnReq, obs), null);
  const claim = { kind: 'claim', seat: 1, tile: id('3m'), fromSeat: 0, forbiddenDiscards: [], options: [{ type: 'chow', base: 1 }, { type: 'chow', base: 2 }, { type: 'pong' }, { type: 'pass' }] };
  assert.deepEqual(toAction({ t: 'chow', base: 2 }, claim, obs), { type: 'chow', base: 2 });
  assert.equal(toAction({ t: 'chow', base: 0 }, claim, obs), null);
  assert.deepEqual(toAction({ t: 'pass' }, claim, obs), { type: 'pass' });
});

test('退路：能胡就胡；摸牌後打剛摸的；吃碰時過', () => {
  const obs = sample();
  assert.deepEqual(fallbackAction(turnReq, obs), { type: 'tsumo' });
  assert.deepEqual(fallbackAction({ ...turnReq, options: turnReq.options.slice(1) }, obs), { type: 'discard', tile: id('9s', 1) });
  assert.deepEqual(fallbackAction({ kind: 'claim', seat: 1, options: [{ type: 'pong' }, { type: 'pass' }] }, obs), { type: 'pass' });
  assert.deepEqual(fallbackAction({ kind: 'claim', seat: 1, options: [{ type: 'pong' }, { type: 'ron' }, { type: 'pass' }] }, obs), { type: 'ron' });
});

/** 打一局，每個決定都呼叫 check(engine, req, obs) @param {string} seed */
function walk(seed, check) {
  const engine = new HandEngine({ rules: createRules({ rounds: 1 }), dealer: 1, roundWind: 2, dealerStreak: 1, seed }).start();
  const bots = [0, 1, 2, 3].map((s) => new HeuristicBot({ seed: `b${s}`, style: 'fast' }));
  const discards = [];
  while (engine.phase !== 'end') {
    const reqs = engine.pending();
    const acts = reqs.map((req) => {
      const obs = { ...engine.observe(req.seat), match: { ...match, dealer: 1, roundWind: 2, dealerStreak: 1 } };
      check(engine, req, obs, discards);
      return bots[req.seat].decide(obs, req);
    });
    reqs.forEach((req, i) => {
      if (acts[i].type === 'discard') discards.push([req.seat, kindOf(acts[i].tile)]);
      engine.submit(req.seat, acts[i]);
    });
  }
}

test('公平性：把看不到的牌（別家暗手、暗槓牌種、牌牆、種子）全部換掉，送出去的內容一模一樣', () => {
  let checked = 0;
  for (let g = 0; g < 12; g++) {
    walk(`fair-${g}`, (engine, req, obs) => {
      const before = JSON.stringify(buildView(obs, req));
      // 在引擎裡真的換牌：別家暗手與剩下的牌牆全部重排（張數不變）
      const others = engine.players.filter((p) => p.seat !== req.seat);
      const saved = { wall: engine.wall.tiles.slice(), hands: others.map((p) => [p.hand.slice(), p.drawn]) };
      const slots = others.flatMap((p) => p.hand).concat(engine.wall.tiles.slice(engine.wall.head, engine.wall.tail));
      const rotated = slots.slice(17).concat(slots.slice(0, 17));
      let i = 0;
      for (const p of others) p.hand = p.hand.map(() => rotated[i++]);
      for (let w = engine.wall.head; w < engine.wall.tail; w++) engine.wall.tiles[w] = rotated[i++];
      const swapped = { ...engine.observe(req.seat), match: { ...obs.match, seed: '別的種子', handNumber: 1 } };
      assert.equal(JSON.stringify(buildView(swapped, req)), before);
      // 就算 obs 不小心帶了別家的牌，也不會送出去
      const leaky = { ...obs, seats: obs.seats.map((s) => (s.seat === req.seat ? s : { ...s, hand: [1, 2, 3], drawn: 4, melds: s.melds.map((m) => (m.kong === 'concealed' ? { ...m, tiles: [0, 1, 2, 3] } : m)) })) };
      assert.equal(JSON.stringify(buildView(leaky, req)), before);
      assert.ok(!before.includes('不能外流'));
      engine.wall.tiles = saved.wall;
      others.forEach((p, j) => { [p.hand, p.drawn] = saved.hands[j]; });
      checked++;
    });
  }
  assert.ok(checked > 300);
});

test('還原的打牌順序跟實際順序一致', () => {
  let claims = 0;
  for (let g = 0; g < 12; g++) {
    walk(`order-${g}`, (_engine, _req, obs, discards) => {
      const order = discardOrder(obs);
      assert.deepEqual(order.map((d) => [d.seat, d.k]), discards);
      claims += order.filter((d) => d.by !== null).length;
    });
  }
  assert.ok(claims > 50);
});

test('外部程式出錯、不合法都有計數，而且走固定退路；掛掉會重開', () => {
  const obs = sample();
  const req = { ...turnReq, options: turnReq.options.slice(2) };
  let starts = 0;
  const replies = [{ t: 'discard', k: 31 }, { t: 'discard', k: 5 }, { error: 'boom' }];
  const start = () => {
    starts++;
    let up = true;
    return { alive: () => up, close() {}, call: (m) => {
      if (m.op !== 'act') return { ok: true };
      if (!replies.length) { up = false; throw new Error('掛了'); }
      return replies.shift();
    } };
  };
  obs.seats[0].discards.push(river('3s', 0, { claimed: true }));
  const bot = new ExternalBot({ start });
  assert.equal(kindOf(bot.decide(obs, req).tile), 31);
  assert.equal(bot.decide(obs, req).tile, id('9s', 1));
  assert.equal(bot.decide(obs, req).tile, id('9s', 1));
  assert.equal(bot.decide(obs, req).tile, id('9s', 1));
  assert.equal(bot.decide(obs, req).tile, id('9s', 1));
  assert.deepEqual([bot.stats.asked, bot.stats.illegal, bot.stats.errors, bot.stats.restarts, starts], [5, 1, 3, 1, 2]);
  assert.equal(bot.stats.ms.length, 5);
  // 只有一種選擇時不問
  assert.equal(bot.decide(obs, { ...req, options: [req.options[0]] }), req.options[0]);
  assert.equal(bot.stats.asked, 5);
});

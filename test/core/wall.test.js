import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HandEngine } from '../../src/core/taiwan/engine.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { STACKS_PER_SIDE, WALL_STACKS, buildWall, rollDice } from '../../src/core/taiwan/wall.js';
import { wallBreak, wallStacks } from '../../src/core/wall-view.js';
import { TILE_COUNT, formatKinds, kindFromLabel, kindOf } from '../../src/core/tiles.js';

test('buildWall 產生 0..143 的排列，同種子結果相同', () => {
  const a = buildWall({ dealer: 2, hands: ['123m'], draws: 'E', seed: 'x' });
  assert.equal(a.length, TILE_COUNT);
  assert.equal(new Set(a).size, TILE_COUNT);
  assert.deepEqual(a, buildWall({ dealer: 2, hands: ['123m'], draws: 'E', seed: 'x' }));
  assert.notDeepEqual(a, buildWall({ dealer: 2, hands: ['123m'], draws: 'E', seed: 'y' }));
});

test('依劇本發牌：指定座位拿到指定的牌，莊家第一張摸到 draws 的第一張', () => {
  const hand = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 9s';
  const wall = buildWall({ dealer: 1, hands: ['', hand], draws: 'N', seed: 'script' });
  const engine = new HandEngine({ rules: createRules({ flowerWins: false }), dealer: 1, wallOrder: wall }).start();
  const p = engine.players[1];
  assert.equal(formatKinds(p.hand.map(kindOf)), '123456789m 123456p 9s');
  // 莊家若配牌沒有花，第一張就是劇本的 N
  assert.equal(kindOf(p.drawn), kindFromLabel('N'));
});

test('劇本張數超過時丟錯', () => {
  assert.throws(() => buildWall({ hands: ['1m 1m 1m 1m 1m'] }), /已無可用/);
  assert.throws(() => buildWall({ hands: ['123m 456m 789m 123p 456p 789p'] }), /超過 16 張/);
  assert.throws(() => buildWall({ dealer: 5 }), /dealer/);
});

test('骰子：三顆 1..6，同種子相同；開門從莊家起逆時針數（莊家算 1）', () => {
  const dice = rollDice('dice-seed');
  assert.equal(dice.length, 3);
  assert.ok(dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6));
  assert.deepEqual(rollDice('dice-seed'), dice);
  const rolls = new Set(Array.from({ length: 30 }, (_, i) => rollDice(`s${i}`).join(',')));
  assert.ok(rolls.size > 10, '不同種子擲出不同點數');
  // 莊家是 0：5 點數回自己、6 點到下家（座位 1）、7 點到對家、8 點到上家
  assert.deepEqual(wallBreak(0, [1, 1, 3]), { sum: 5, breakSeat: 0, breakStack: 5 });
  assert.equal(wallBreak(0, [2, 2, 2]).breakSeat, 1);
  assert.equal(wallBreak(0, [2, 2, 3]).breakSeat, 2);
  assert.equal(wallBreak(0, [2, 3, 3]).breakSeat, 3);
  assert.equal(wallBreak(2, [1, 1, 1]).breakSeat, 0);
});

test('四面牌牆：每家 18 墩上下兩張；牌頭從開門那墩摸起，牌尾補牌往回取，留牌標出來', () => {
  const full = wallStacks({ head: 0, tail: 144, reserve: 16, breakSeat: 1, breakStack: 5 });
  assert.equal(full.length, 4);
  assert.ok(full.every((side, seat) => side.length === STACKS_PER_SIDE && side.every((st) => st.seat === seat && st.tiles.length === 2)));
  const all = full.flat().flatMap((st) => st.tiles);
  assert.equal(all.length, WALL_STACKS * 2);
  assert.equal(new Set(all.map((t) => t.wallIndex)).size, 144);
  assert.equal(all.filter((t) => t.reserved).length, 16);
  assert.ok(all.filter((t) => t.reserved).every((t) => t.wallIndex >= 128));
  // 牌頭第一墩：開門那家（座位 1）牌牆的第 5 墩，上層是第 0 張
  assert.deepEqual(full[1][5].tiles.map((t) => t.wallIndex), [0, 1]);
  // 順時針往前：同一面牌牆的下一墩
  assert.deepEqual(full[1][6].tiles.map((t) => t.wallIndex), [2, 3]);
  // 牌尾（最後被摸的）在開門處的另一側
  assert.deepEqual(full[1][4].tiles.map((t) => t.wallIndex), [142, 143]);
  // 開門在第 18 墩 = 順時針下一面牌牆（座位 0 的下一面是座位 3）的第 0 墩
  assert.deepEqual(wallStacks({ head: 0, tail: 144, reserve: 16, breakSeat: 0, breakStack: 18 })[3][0].tiles.map((t) => t.wallIndex), [0, 1]);

  // 摸了 11 張、補了 3 張：前 5 墩空、第 6 墩只剩下層；牌尾最後一墩空了，倒數第二墩只剩上層
  const used = wallStacks({ head: 11, tail: 141, reserve: 16, breakSeat: 1, breakStack: 5 });
  for (let k = 0; k < 5; k++) assert.equal(used[1][5 + k].tiles.length, 0, `第 ${k} 墩`);
  assert.deepEqual(used[1][10].tiles.map((t) => t.wallIndex), [11]);
  assert.deepEqual(used[1][4].tiles, []);
  assert.deepEqual(used[1][3].tiles.map((t) => t.wallIndex), [140]);
  assert.equal(used.flat().flatMap((st) => st.tiles).length, 141 - 11);
  assert.ok(used.flat().flatMap((st) => st.tiles).filter((t) => t.reserved).every((t) => t.wallIndex >= 141 - 16));
});

test('牌局狀態帶出骰子與開門位置，畫面據此畫牌牆；骰子不影響誰拿到哪張牌', () => {
  const rules = createRules({});
  const a = new HandEngine({ rules, dealer: 0, seed: 'dice-a' }).start();
  const w = a.observe(0).wall;
  assert.equal(w.dice.length, 3);
  assert.deepEqual(wallBreak(0, w.dice), { sum: w.dice[0] + w.dice[1] + w.dice[2], breakSeat: w.breakSeat, breakStack: w.breakStack });
  const stacks = wallStacks(w);
  assert.equal(stacks.flat().flatMap((st) => st.tiles).length, w.tail - w.head);
});

test('牌牆的畫法不綁台灣：136 張就是每面 17 墩，每張牌都在', () => {
  const sides = wallStacks({ total: 136, head: 0, tail: 136, reserve: 14, ...wallBreak(1, [3, 4]) });
  assert.deepEqual(sides.map((s) => s.length), [17, 17, 17, 17]);
  assert.equal(new Set(sides.flat().flatMap((s) => s.tiles.map((t) => t.wallIndex))).size, 136);
});

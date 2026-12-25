// @ts-check
/**
 * 劇本：影片第二十三局（同一桌、你當莊；下家碰北風、九萬，吃七筒；上家碰二筒後補槓、吃四條；
 * 你碰一萬後補槓、摸到夏補六萬喊聽；對家碰一筒、六筒，打七條被上家截胡邊張）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與輸贏都要跟影片一樣。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND23 } from '../../src/core/taiwan/scripts/video-hand23.js';
import { OPPONENT_TABLES } from '../../src/core/opponents.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';
import { settlementRows, cutInWordOf } from '../../src/view/win-scenes.js';
import { TILE_COUNT, kindOf, labelOf, parseKinds } from '../../src/core/tiles.js';

const FPS = 59.711;
const labels = (/** @type {number[]} */ ids) => ids.map((id) => labelOf(kindOf(id))).join(' ');
const sortLabels = (/** @type {string} */ text) => parseKinds(text).sort((a, b) => a - b).map(labelOf).join(' ');
const onFrame = (/** @type {number} */ t) => Math.abs(t * FPS - Math.round(t * FPS)) < 1e-6;

/** 照劇本跑一局，記下每一批動作的時間、當下剩餘張數、摸到的牌與你被問到吃碰胡的時間 @param {any} script */
function runScript(script) {
  const match = new Match({ rules: createRules(script.rules), seed: script.id, ...scriptMatchOptions(script) });
  const hand = match.startHand();
  const cursor = new ScriptCursor(script);
  /** @type {Array<{at:number, drawable:number}>} */
  const timeline = [{ at: script.dealAt, drawable: hand.drawable }];
  /** @type {Map<number, string>} */
  const drawn = new Map();
  /** @type {Array<[number, string]>} */
  const myClaims = [];
  hand.drainEvents();
  let guard = 0;
  while (hand.phase !== 'end') {
    if (++guard > 500) throw new Error('劇本跑不完');
    const requests = hand.pending();
    const resolved = cursor.resolve(requests, (seat) => hand.players[seat].drawn);
    for (const r of resolved) hand.submit(r.seat, r.action);
    const events = hand.drainEvents();
    timeline.push({ at: Math.max(...resolved.map((r) => r.at)), drawable: hand.drawable });
    const mine = requests[0]?.kind === 'claim' ? resolved.find((r) => r.seat === 0) : undefined;
    if (mine) myClaims.push([Math.round(mine.at * FPS), mine.action.type]);
    for (const r of resolved) {
      if (r.step?.verb !== 'draw') continue;
      drawn.set(r.step.index, events.filter((e) => e.type === 'draw' && e.seat === r.seat).map((e) => labelOf(kindOf(/** @type {number} */ (e.tile)))).join(' '));
    }
  }
  return { match, hand, cursor, timeline, drawn, myClaims };
}

test('影片第二十三局：牌牆剛好 144 張，配牌、牌頭 70 張（莊家第 17 張起 30 張＋牌局結束時的 40 張）、牌尾 10 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND23);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND23.draws).length, 70);
  assert.equal(parseKinds(VIDEO_HAND23.back).length, 10);
  assert.equal(SCRIPTS['video-hand23'], VIDEO_HAND23, '可以依 id 重播');
});

test('影片第二十三局：換一桌、東風東局對家當莊、門風你東，開門點數 7（從你的牌牆切）；第 6 桌新對手', () => {
  const { hand, match } = runScript(VIDEO_HAND23);
  assert.equal(hand.dealer, 2);
  assert.equal(match.dealerStreak, 0);
  assert.deepEqual(hand.players.map((p) => p.wind), [0, 1, 2, 3]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [1, 2, 4]);
  assert.equal(wall.breakSeat, 0, '從你的牌牆切');
  assert.equal(VIDEO_HAND23.table, 6);
  assert.deepEqual(VIDEO_HAND23.players.slice(1).map((p) => p.name), OPPONENT_TABLES[5].map((o) => o.name));
  assert.deepEqual(VIDEO_HAND23.seatDraw.dice, [3, 6, 2]);
});

test('影片第二十三局：時間軸對齊影片的格子，每次摸到的牌（含補花、補槓）都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND23);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 180895 / FPS, '莊家（對家）打南風：第 180895 格');
  assert.equal(steps[steps.length - 1].t, 189046 / FPS, '你胡：第 189046 格');
  const { drawn, cursor } = runScript(VIDEO_HAND23);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第二十三局：你碰白板、上家八條不吃、明槓七條、上家二萬不吃、吃五筒、胡上家的一筒', () => {
  const { myClaims } = runScript(VIDEO_HAND23);
  assert.deepEqual(myClaims, [[182844, 'pong'], [184291, 'pass'], [184724, 'kong'], [185292, 'pass'], [188186, 'chow'], [189046, 'ron']]);
});

test('影片第二十三局：上方剩餘張數在每個讀數時間都對（下家明槓少 2、摸到花再少）', () => {
  const { timeline } = runScript(VIDEO_HAND23);
  for (const [t, value] of VIDEO_HAND23.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第二十三局：上家打一筒，你胡白板 1 台（沒喊聽）；上家付 700，你實得 595；過場大字是「胡」', () => {
  const { hand, match } = runScript(VIDEO_HAND23);
  const e = VIDEO_HAND23.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.winType, e.winType);
  assert.equal(result.loser, e.loser);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), e.settlementItems);
  assert.equal(settlementRows(result).total, e.totalTai);
  assert.equal(cutInWordOf(result, hand.observe(-1)).word, '胡');
  match.finishHand();
  assert.deepEqual(VIDEO_HAND23.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第二十三局：四家攤牌的手牌、副露、花牌、牌河與牌牆都跟全開看牌一樣', () => {
  const { hand } = runScript(VIDEO_HAND23);
  const e = VIDEO_HAND23.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  for (let seat = 0; seat < 4; seat++) {
    const r = result.revealed[seat];
    assert.equal(sortLabels(labels(r.hand)), sortLabels(e.hands[seat]), `座位${seat} 手牌`);
    assert.deepEqual(r.melds.map((m) => `${m.type} ${labelOf(kindOf(m.tiles[0]))}`), e.melds[seat], `座位${seat} 副露`);
    assert.equal(labels(r.flowers.slice().sort((a, b) => a - b)), e.flowers[seat], `座位${seat} 花牌`);
    assert.equal(labels(hand.players[seat].discards.filter((d) => !d.claimed).map((d) => d.tile)), e.rivers[seat], `座位${seat} 牌河`);
    assert.equal(hand.players[seat].ready.declared, e.ready[seat], `座位${seat} 聽牌`);
  }
  assert.equal(hand.remaining, e.wall.remaining);
  assert.equal(hand.drawable, e.wall.drawable);
  assert.equal(hand.wall.head, e.wall.head);
  assert.equal(hand.wall.tail, e.wall.tail);
});

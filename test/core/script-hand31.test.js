// @ts-check
/**
 * 劇本：影片第三十一局（同一桌換對家當莊，這一將最後一局；你碰一條、吃七條；對家吃八筒、碰九萬後加槓；
 * 下家碰紅中；對家打二筒，上家門清單吊胡）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與輸贏都要跟影片一樣。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND31 } from '../../src/core/taiwan/scripts/video-hand31.js';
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

test('影片第三十一局：牌牆剛好 144 張，配牌、牌頭 72 張（莊家第 17 張起 39 張＋牌局結束時的 33 張）、牌尾 8 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND31);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND31.draws).length, 72);
  assert.equal(parseKinds(VIDEO_HAND31.back).length, 8);
  assert.equal(SCRIPTS['video-hand31'], VIDEO_HAND31, '可以依 id 重播');
});

test('影片第三十一局：東風北局對家當莊、門風你東，開門點數 11（從你的牌牆切）；同第二十七局的第 7 桌', () => {
  const { hand, match } = runScript(VIDEO_HAND31);
  assert.equal(hand.dealer, 2);
  assert.equal(match.dealerStreak, 0);
  assert.deepEqual(hand.players.map((p) => p.wind), [0, 1, 2, 3]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [2, 4, 5]);
  assert.equal(wall.breakSeat, 0, '從你的牌牆切');
  assert.equal(VIDEO_HAND31.table, 7);
  assert.deepEqual(VIDEO_HAND31.players.slice(1).map((p) => p.name), OPPONENT_TABLES[6].map((o) => o.name));
});

test('影片第三十一局：時間軸對齊影片的格子，每次摸到的牌（含補花、補槓）都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND31);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 246070 / FPS, '莊家（對家）打一條：第 246070 格');
  assert.equal(steps[steps.length - 1].t, 254511 / FPS, '上家胡：第 254511 格');
  const { drawn, cursor } = runScript(VIDEO_HAND31);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第三十一局：對家打一條你碰（碰鈕第 246161 格先暗），上家打七條你吃（吃鈕第 251180 格先暗），對家打五筒你取消', () => {
  const { myClaims } = runScript(VIDEO_HAND31);
  assert.deepEqual(myClaims, [[246178, 'pong'], [251193, 'chow'], [253416, 'pass']]);
});

test('影片第三十一局：上方剩餘張數在每個讀數時間都對（摸到花、對家加槓都一次少 2）', () => {
  const { timeline } = runScript(VIDEO_HAND31);
  for (const [t, value] of VIDEO_HAND31.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第三十一局：上家門清單吊胡對家 3 台（含莊家 1 台）；對家付 1100，上家實得 935；過場是一般的「胡」', () => {
  const { hand, match } = runScript(VIDEO_HAND31);
  const e = VIDEO_HAND31.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), e.settlementItems);
  assert.equal(settlementRows(result).total, e.totalTai);
  assert.equal(cutInWordOf(result, hand.observe(-1)).word, '胡');
  match.finishHand();
  assert.deepEqual(VIDEO_HAND31.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第三十一局：四家攤牌的手牌、副露、花牌、牌河與牌牆都跟全開看牌一樣', () => {
  const { hand } = runScript(VIDEO_HAND31);
  const e = VIDEO_HAND31.expect;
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

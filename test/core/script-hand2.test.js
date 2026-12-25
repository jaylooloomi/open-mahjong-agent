// @ts-check
/**
 * 劇本：影片第二局（東風南局，對家胡上家的五條）照抄錄的牌牆與時間軸走完，
 * 每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗從一將中途開局（局序、狀態列、指定的牌牆）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND2 } from '../../src/core/taiwan/scripts/video-hand2.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';
import { TILE_COUNT, kindOf, labelOf, parseKinds } from '../../src/core/tiles.js';
import { roundLabel } from '../../src/view/scene.js';
import { replayCues } from '../../src/audio/cues.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';

const labels = (/** @type {number[]} */ ids) => ids.map((id) => labelOf(kindOf(id))).join(' ');
const sortLabels = (/** @type {string} */ text) => parseKinds(text).sort((a, b) => a - b).map(labelOf).join(' ');

/** 照劇本跑一局，記下每一批動作的時間、當下剩餘張數與摸到的牌 @param {any} script */
function runScript(script) {
  const match = new Match({ rules: createRules(script.rules), seed: script.id, ...scriptMatchOptions(script) });
  const hand = match.startHand();
  const cursor = new ScriptCursor(script);
  /** @type {Array<{at:number, drawable:number}>} */
  const timeline = [{ at: script.dealAt, drawable: hand.drawable }];
  /** @type {Map<number, string>} */
  const drawn = new Map();
  hand.drainEvents();
  let guard = 0;
  while (hand.phase !== 'end') {
    if (++guard > 500) throw new Error('劇本跑不完');
    const resolved = cursor.resolve(hand.pending(), (seat) => hand.players[seat].drawn);
    for (const r of resolved) hand.submit(r.seat, r.action);
    const events = hand.drainEvents();
    timeline.push({ at: Math.max(...resolved.map((r) => r.at)), drawable: hand.drawable });
    for (const r of resolved) {
      if (r.step?.verb !== 'draw') continue;
      drawn.set(r.step.index, events.filter((e) => e.type === 'draw' && e.seat === r.seat).map((e) => labelOf(kindOf(/** @type {number} */ (e.tile)))).join(' '));
    }
  }
  return { match, hand, cursor, timeline, drawn };
}

test('影片第二局：牌牆剛好 144 張，配牌、牌頭 75 張（含牌局結束時的 50 張）、牌尾 5 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND2);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND2.draws).length, 75);
  assert.equal(parseKinds(VIDEO_HAND2.back).length, 5);
  const counted = VIDEO_HAND2.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 75 + 5;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand2'], VIDEO_HAND2, '可以依 id 重播');
});

test('影片第二局：從一將中途開局，局序、莊家、狀態列跟影片一樣，用的是劇本的牌牆', () => {
  const { match, hand } = runScript(VIDEO_HAND2);
  const view = match.view();
  assert.equal(view.handNumber, 2);
  assert.equal(roundLabel(view), '東風南局');
  assert.equal(hand.dealer, 2);
  assert.deepEqual(hand.players.map((p) => p.wind), [2, 3, 0, 1]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [4, 5, 4]);
  assert.equal(wall.breakSeat, 2, '點數 13 從對家數回對家');
  assert.equal(wall.breakStack, 13);
});

test('影片第二局：時間軸對齊影片的格子，每次摸到的牌都跟抄錄的一樣', () => {
  const steps = scriptSteps(VIDEO_HAND2);
  assert.ok(steps.every((s) => Math.abs(s.t * 59.711 - Math.round(s.t * 59.711)) < 1e-6));
  assert.equal(steps[0].t, 7102 / 59.711, '對家打東：第 7102 格');
  assert.equal(steps[steps.length - 1].t, 11078 / 59.711, '對家胡：第 11078 格');
  const discards = steps.filter((s) => s.verb.startsWith('discard'));
  assert.ok(discards.every((s) => s.motion?.from), '每張捨牌都有放大圈出現的位置');
  const mine = discards.filter((s) => s.seat === 0);
  assert.equal(mine.length, 6);
  assert.ok(mine.every((s) => s.motion?.pick !== undefined && s.motion.hold !== undefined && s.motion.move !== undefined), '你的六次出牌都量了拿起、停住、拖過去');
  const { drawn, cursor } = runScript(VIDEO_HAND2);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第二局：上方剩餘張數在每個讀數時間都對（含蘭花補牌當格 42 直接變 40）', () => {
  const { timeline } = runScript(VIDEO_HAND2);
  for (const [t, value] of VIDEO_HAND2.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第二局：對家胡上家的五條，聽牌、花牌、莊家、門清共 4 台；上家付 1,300，對家抽成後 1,105', () => {
  const { hand, match } = runScript(VIDEO_HAND2);
  const e = VIDEO_HAND2.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.loser, e.loser);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.equal(result.items.reduce((n, i) => n + i.tai, 0) + result.dealerTai, e.totalTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.equal(result.fee, 195);
  match.finishHand();
  assert.deepEqual(match.view().netScores, e.netDeltas, '這個 Match 只算接著打的這一局');
  assert.deepEqual(VIDEO_HAND2.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第二局：四家攤牌的手牌、副露、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND2);
  const e = VIDEO_HAND2.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  for (let seat = 0; seat < 4; seat++) {
    const r = result.revealed[seat];
    assert.equal(sortLabels(labels(r.hand)), sortLabels(e.hands[seat]), `座位${seat} 手牌`);
    const melds = r.melds.map((m) => `${m.type} ${labelOf(kindOf(m.tiles[0]))}`);
    assert.deepEqual(melds, e.melds[seat], `座位${seat} 副露`);
    assert.equal(labels(r.flowers.slice().sort((a, b) => a - b)), e.flowers[seat], `座位${seat} 花牌`);
    const river = hand.players[seat].discards.filter((d) => !d.claimed).map((d) => d.tile);
    assert.equal(labels(river), e.rivers[seat], `座位${seat} 牌河`);
    assert.equal(hand.players[seat].ready.declared, e.ready[seat], `座位${seat} 聽牌`);
  }
  assert.equal(hand.remaining, e.wall.remaining);
  assert.equal(hand.drawable, e.wall.drawable);
  assert.equal(hand.wall.head, e.wall.head);
  assert.equal(hand.wall.tail, e.wall.tail);
});

test('影片第二局：上家的貼圖照時間出現；收起後又閃一下的那次不出聲', () => {
  const model = new ReplayModel(VIDEO_HAND2);
  const cues = replayCues(model);
  const sounds = cues.filter((c) => c.sound === 'sticker').map((c) => c.at);
  assert.deepEqual(sounds, [116.28, 121.62, 144.63, 174.66]);
  assert.ok(model.frameAt(117.5).ui.stickers, '第一組');
  assert.equal(model.frameAt(119.5).ui.stickers, undefined, '輪到你決定碰的時候收起');
  assert.ok(model.frameAt(120.75).ui.stickers, '碰完又閃一下');
  assert.equal(model.frameAt(121.0).ui.stickers, undefined);
});

// @ts-check
/**
 * 劇本：影片第四局（第三局你自摸連莊：你還是莊家，吃上家一筒、暗槓七筒，最後打四條被下家胡）照抄錄的牌牆與時間軸走完，
 * 每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗連莊的門風、開門骰子與牌尾補牌。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND3 } from '../../src/core/taiwan/scripts/video-hand3.js';
import { VIDEO_HAND4 } from '../../src/core/taiwan/scripts/video-hand4.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';
import { TILE_COUNT, kindOf, labelOf, parseKinds } from '../../src/core/tiles.js';
import { roundLabel } from '../../src/view/scene.js';
import { replayCues } from '../../src/audio/cues.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';

const FPS = 59.711;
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

test('影片第四局：牌牆剛好 144 張，配牌、牌頭 74 張（莊家第 17 張起 28 張＋牌局結束時的 46 張）、牌尾 6 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND4);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND4.draws).length, 74);
  assert.equal(parseKinds(VIDEO_HAND4.back).length, 6);
  const counted = VIDEO_HAND4.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 74 + 6;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand4'], VIDEO_HAND4, '可以依 id 重播');
});

test('影片第四局：你連莊（東風東局連 1），門風換一輪（你西），開門點數 7 從對家的牌牆切', () => {
  const { match, hand } = runScript(VIDEO_HAND4);
  const view = match.view();
  assert.equal(view.handNumber, 2);
  assert.equal(view.dealerStreak, 1);
  assert.equal(roundLabel(view), '東風東局');
  assert.equal(hand.dealer, 0);
  assert.deepEqual(hand.players.map((p) => p.wind), [2, 3, 0, 1]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [1, 3, 3]);
  assert.equal(wall.breakSeat, 2);
  assert.equal(wall.breakStack, 7);
});

test('影片第四局：同一桌接著打，三家跟第三局同一批人，場次編號只換尾數；每手 3 秒', () => {
  assert.deepEqual(VIDEO_HAND4.players.map((p) => p.name), VIDEO_HAND3.players.map((p) => p.name));
  assert.equal(String(VIDEO_HAND4.room).length, 14);
  assert.equal(String(VIDEO_HAND4.room).slice(0, 10), String(VIDEO_HAND3.room).slice(0, 10));
  assert.notEqual(VIDEO_HAND4.room, VIDEO_HAND3.room);
  assert.equal(VIDEO_HAND4.turnSeconds, 3);
  // 換局前的讀數就是第三局開局時的
  assert.deepEqual(VIDEO_HAND4.previous.players.map((p) => p.coins), VIDEO_HAND3.players.map((p) => p.coins));
});

test('影片第四局：時間軸對齊影片的格子，每次摸到的牌都跟抄錄的一樣', () => {
  const steps = scriptSteps(VIDEO_HAND4);
  assert.ok(steps.every((s) => Math.abs(s.t * FPS - Math.round(s.t * FPS)) < 1e-6));
  assert.equal(steps[0].t, 18857 / FPS, '你打西風：第 18857 格');
  assert.equal(steps[steps.length - 1].t, 23348 / FPS, '下家胡：第 23348 格');
  const discards = steps.filter((s) => s.verb.startsWith('discard'));
  assert.ok(discards.every((s) => s.motion?.from), '每張捨牌都有放大圈出現的位置');
  const mine = discards.filter((s) => s.seat === 0);
  assert.equal(mine.length, 10);
  assert.ok(mine.every((s) => s.motion?.pick !== undefined && s.motion.hold !== undefined && s.motion.move !== undefined), '十次都是自己拖牌');
  const kong = steps.find((s) => s.verb === 'concealedKong');
  assert.equal(kong?.t, 23125 / FPS, '第 23125 格四張七筒變成副露');
  assert.equal(kong?.motion?.press, 23115 / FPS, '第 23115 格按下補槓');
  assert.equal(kong?.motion?.draw, 23131 / FPS, '第 23131 格才補到牌');
  const chow = steps.find((s) => s.verb === 'chow' && s.seat === 0);
  assert.equal(chow?.motion?.press, 20937 / FPS, '第 20937 格按下吃');
  const { drawn, cursor } = runScript(VIDEO_HAND4);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第四局：上方剩餘張數在每個讀數時間都對（摸到菊補到秋再補，當格 51 直接變 48）', () => {
  const { timeline } = runScript(VIDEO_HAND4);
  for (const [t, value] of VIDEO_HAND4.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第四局：下家胡你打的四條，下家沒有台、你是莊家付莊家 3 台（1＋連一拉一 2）；你付 1,100，下家抽成後實得 935', () => {
  const { hand, match } = runScript(VIDEO_HAND4);
  const e = VIDEO_HAND4.expect;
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
  assert.equal(result.fee, 165);
  match.finishHand();
  assert.deepEqual(match.view().netScores, e.netDeltas);
  assert.deepEqual(VIDEO_HAND4.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第四局：四家攤牌的手牌、副露（暗槓七筒）、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND4);
  const e = VIDEO_HAND4.expect;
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
  const kong = result.revealed[0].melds.find((m) => m.type === 'kong');
  assert.equal(kong?.kong, 'concealed', '七筒是暗槓');
  assert.equal(hand.remaining, e.wall.remaining);
  assert.equal(hand.drawable, e.wall.drawable);
  assert.equal(hand.wall.head, e.wall.head);
  assert.equal(hand.wall.tail, e.wall.tail);
});

test('影片第四局：上家的貼圖照影片換組；重新淡入、留殘影的那幾次不出聲', () => {
  const sounds = replayCues(new ReplayModel(VIDEO_HAND4)).filter((c) => c.sound === 'sticker').map((c) => c.at);
  assert.deepEqual(sounds, [316.039, 318.199, 324.949, 336.219, 337.794, 352.766, 367.068, 372.879, 378.825, 390.045]);
});

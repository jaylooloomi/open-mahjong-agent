// @ts-check
/**
 * 劇本：影片第三局（換桌後新的一將第一局：你是莊家，碰西風、補聽，自摸八筒）照抄錄的牌牆與時間軸走完，
 * 每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗每手 3 秒、新的對手與抓位資料。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { VIDEO_HAND2 } from '../../src/core/taiwan/scripts/video-hand2.js';
import { VIDEO_HAND3 } from '../../src/core/taiwan/scripts/video-hand3.js';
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

test('影片第三局：牌牆剛好 144 張，配牌、牌頭 75 張（莊家第 17 張起 35 張＋牌局結束時的 40 張）、牌尾 5 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND3);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND3.draws).length, 75);
  assert.equal(parseKinds(VIDEO_HAND3.back).length, 5);
  const counted = VIDEO_HAND3.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 75 + 5;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand3'], VIDEO_HAND3, '可以依 id 重播');
});

test('影片第三局：新的一將第一局，你是莊家、門風東，開門點數 13 從你自己的牌牆切', () => {
  const { match, hand } = runScript(VIDEO_HAND3);
  const view = match.view();
  assert.equal(view.handNumber, 1);
  assert.equal(roundLabel(view), '東風東局');
  assert.equal(hand.dealer, 0);
  assert.deepEqual(hand.players.map((p) => p.wind), [0, 1, 2, 3]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [4, 4, 5]);
  assert.equal(wall.breakSeat, 0);
  assert.equal(wall.breakStack, 13);
});

test('影片第三局：換了一桌，三家是新的對手（自己取的名字），場次編號也換了；每手 3 秒', () => {
  const before = new Set([...VIDEO_HAND1.players, ...VIDEO_HAND2.players].slice(1).map((p) => p.name));
  assert.equal(VIDEO_HAND3.players[0].name, VIDEO_HAND1.players[0].name, '你還是你');
  for (const p of VIDEO_HAND3.players.slice(1)) assert.ok(!before.has(p.name), `${p.name} 是新的對手`);
  assert.equal(String(VIDEO_HAND3.room).length, 14);
  assert.notEqual(VIDEO_HAND3.room, VIDEO_HAND2.room);
  assert.equal(VIDEO_HAND3.turnSeconds, 3);
  assert.equal(new ReplayModel(VIDEO_HAND3).turnSeconds, 3, '重播的倒數照劇本');
  assert.equal(new ReplayModel(VIDEO_HAND2).turnSeconds, 5, '前兩局還是 5 秒');
  assert.equal(new ReplayModel(VIDEO_HAND3, { turnSeconds: 7 }).turnSeconds, 7, '呼叫端指定的優先');
});

test('影片第三局：時間軸對齊影片的格子，每次摸到的牌都跟抄錄的一樣', () => {
  const steps = scriptSteps(VIDEO_HAND3);
  assert.ok(steps.every((s) => Math.abs(s.t * FPS - Math.round(s.t * FPS)) < 1e-6));
  assert.equal(steps[0].t, 12901 / FPS, '你打東：第 12901 格');
  assert.equal(steps[steps.length - 1].t, 17670 / FPS, '你自摸：第 17670 格');
  const discards = steps.filter((s) => s.verb.startsWith('discard'));
  assert.ok(discards.every((s) => s.motion?.from), '每張捨牌都有放大圈出現的位置');
  const mine = discards.filter((s) => s.seat === 0);
  assert.equal(mine.length, 11);
  const dragged = mine.filter((s) => s.motion?.pick !== undefined);
  assert.equal(dragged.length, 10, '十次自己拖牌');
  assert.ok(dragged.every((s) => s.motion?.hold !== undefined && s.motion.move !== undefined && s.motion.lift !== undefined));
  const auto = mine.find((s) => s.motion?.pick === undefined);
  assert.equal(auto?.t, 17152 / FPS, '聽牌後摸到七條，倒數走完自動打出');
  assert.deepEqual(auto?.motion?.from, [1108.5, 610.5]);
  const { drawn, cursor } = runScript(VIDEO_HAND3);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第三局：上方剩餘張數在每個讀數時間都對（對家摸到秋、補到春再補，當格 52 直接變 49）', () => {
  const { timeline } = runScript(VIDEO_HAND3);
  for (const [t, value] of VIDEO_HAND3.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第三局：你自摸八筒，聽牌、自摸、莊家共 3 台；三家各付 1,100，抽成後實得 2,805', () => {
  const { hand, match } = runScript(VIDEO_HAND3);
  const e = VIDEO_HAND3.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.equal(result.items.reduce((n, i) => n + i.tai, 0) + result.dealerTai, e.totalTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.equal(result.fee, 495);
  match.finishHand();
  assert.deepEqual(match.view().netScores, e.netDeltas);
  assert.deepEqual(VIDEO_HAND3.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第三局：四家攤牌的手牌、副露、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND3);
  const e = VIDEO_HAND3.expect;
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

test('影片第三局：上家的貼圖照影片換組；重新淡入的那幾次不出聲', () => {
  const model = new ReplayModel(VIDEO_HAND3);
  const sounds = replayCues(model).filter((c) => c.sound === 'sticker').map((c) => c.at);
  assert.deepEqual(sounds, [213.671, 225.285, 227.856, 262.983, 264.332, 278.391, 280.593]);
});

// @ts-check
/**
 * 劇本：影片第五局（第四局你放槍下莊：下家當莊，你碰白板、摸到兩張花沒聽；上家、對家先後聽牌，對家胡下家打的五萬）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗換莊後的門風、開門骰子、
 * 開局照配牌順序補花，以及逐格拖牌的格式。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND4 } from '../../src/core/taiwan/scripts/video-hand4.js';
import { VIDEO_HAND5 } from '../../src/core/taiwan/scripts/video-hand5.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';
import { TILE_COUNT, kindOf, labelOf, parseKinds } from '../../src/core/tiles.js';
import { roundLabel } from '../../src/view/scene.js';
import { replayCues } from '../../src/audio/cues.js';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';

const FPS = 59.711;
const labels = (/** @type {number[]} */ ids) => ids.map((id) => labelOf(kindOf(id))).join(' ');
const sortLabels = (/** @type {string} */ text) => parseKinds(text).sort((a, b) => a - b).map(labelOf).join(' ');
const onFrame = (/** @type {number} */ t) => Math.abs(t * FPS - Math.round(t * FPS)) < 1e-6;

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

test('影片第五局：牌牆剛好 144 張，配牌、牌頭 75 張（莊家第 17 張起 33 張＋牌局結束時的 42 張）、牌尾 5 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND5);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND5.draws).length, 75);
  assert.equal(parseKinds(VIDEO_HAND5.back).length, 5);
  const counted = VIDEO_HAND5.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 75 + 5;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand5'], VIDEO_HAND5, '可以依 id 重播');
});

test('影片第五局：你下莊，莊家換到下家（東風南局），門風換一輪（你北、下家東），開門點數 13 從下家自己的牌牆切', () => {
  const { match, hand } = runScript(VIDEO_HAND5);
  const view = match.view();
  assert.equal(view.handNumber, 3);
  assert.equal(view.dealerStreak, 0);
  assert.equal(roundLabel(view), '東風南局');
  assert.equal(hand.dealer, 1);
  assert.deepEqual(hand.players.map((p) => p.wind), [3, 0, 1, 2]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [6, 5, 2]);
  assert.equal(wall.breakSeat, 1);
  assert.equal(wall.breakStack, 13);
});

test('影片第五局：同一桌接著打，三家跟第四局同一批人，場次編號只換尾數；換局前的讀數是第四局開局的，這一局的是第四局結算後的', () => {
  assert.deepEqual(VIDEO_HAND5.players.map((p) => p.name), VIDEO_HAND4.players.map((p) => p.name));
  assert.equal(String(VIDEO_HAND5.room).length, 14);
  assert.equal(String(VIDEO_HAND5.room).slice(0, 10), String(VIDEO_HAND4.room).slice(0, 10));
  assert.notEqual(VIDEO_HAND5.room, VIDEO_HAND4.room);
  assert.equal(VIDEO_HAND5.turnSeconds, 3);
  assert.deepEqual(VIDEO_HAND5.previous.players.map((p) => p.coins), VIDEO_HAND4.players.map((p) => p.coins));
  assert.deepEqual(VIDEO_HAND5.players.map((p) => p.coins), VIDEO_HAND4.expect.coinsAfter);
});

test('影片第五局：開局補花照配牌的順序：下家先補蘭、再補秋（戰況面板與全開看牌都是蘭在前）', () => {
  const { hand } = runScript(VIDEO_HAND5);
  assert.equal(labels(hand.players[1].flowers), 'f6 f3');
  assert.equal(labels(hand.players[0].flowers), 'f1 f8 f7', '你：開局的春，之後摸到竹、菊');
});

test('影片第五局：時間軸對齊影片的格子，你的十次打牌都是逐格拖的（dragPath），每次摸到的牌都跟抄錄的一樣', () => {
  const steps = scriptSteps(VIDEO_HAND5);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 24461 / FPS, '莊家（下家）打北風：第 24461 格');
  assert.equal(steps[steps.length - 1].t, 29934 / FPS, '對家胡：第 29934 格');
  const discards = steps.filter((s) => s.verb.startsWith('discard'));
  const mine = discards.filter((s) => s.seat === 0);
  assert.equal(mine.length, 10);
  for (const s of mine) {
    const path = s.motion?.dragPath;
    assert.ok(path && path.length >= 4, `${s.t}s 有逐格拖牌`);
    assert.ok(path.every(([t]) => onFrame(t) && t < s.t), '每一點都對齊格子、在打出之前');
    assert.equal(s.motion?.from, undefined, '放大圈從拖到的最後一點出現');
  }
  assert.ok(discards.filter((s) => s.seat !== 0).every((s) => s.motion?.from), '別家的捨牌都有放大圈出現的位置');
  const pong = steps.find((s) => s.verb === 'pong' && s.seat === 0);
  assert.equal(pong?.t, 24632 / FPS, '第 24632 格碰白板');
  assert.equal(pong?.motion?.press, 24616 / FPS, '第 24616 格按下碰');
  const { drawn, cursor } = runScript(VIDEO_HAND5);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('逐格拖牌的格式：只有打牌能寫，每點 [時間, x, y]、時間遞增而且在打出之前', () => {
  const base = { ...VIDEO_HAND5 };
  const withStep = (/** @type {any} */ step) => ({ ...base, steps: [step] });
  const ok = [413.609, 0, 'discard', '1p', { dragPath: [[413.341, 497, 479], [413.441, 510, 366.5]] }];
  assert.doesNotThrow(() => scriptSteps(/** @type {any} */ (withStep(ok))));
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([413.609, 0, 'pong', '', { dragPath: [[413.341, 497, 479]] }]))), /只有打牌/);
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([413.609, 0, 'discard', '1p', { dragPath: [[413.441, 510, 366.5], [413.341, 497, 479]] }]))), /時間遞增/);
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([413.609, 0, 'discard', '1p', { dragPath: [[413.7, 510, 366.5]] }]))), /打出之前/);
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([413.609, 0, 'discard', '1p', { dragPath: [[413.341, 497]] }]))), /\[時間, x, y\]/);
});

test('影片第五局：上方剩餘張數在每個讀數時間都對（摸到竹、菊那兩手當格少 2）', () => {
  const { timeline } = runScript(VIDEO_HAND5);
  assert.equal(VIDEO_HAND5.counterAt.length, 33);
  for (const [t, value] of VIDEO_HAND5.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第五局：對家胡下家打的五萬，聽牌 1 台＋莊家 1 台；下家付 900，對家抽成 15%（135）後實得 765', () => {
  const { hand, match } = runScript(VIDEO_HAND5);
  const e = VIDEO_HAND5.expect;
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
  assert.equal(result.fee, 135);
  match.finishHand();
  assert.deepEqual(match.view().netScores, e.netDeltas);
  assert.deepEqual(VIDEO_HAND5.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第五局：四家攤牌的手牌、副露、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND5);
  const e = VIDEO_HAND5.expect;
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

test('影片第五局：上家的貼圖照影片換組；換成新的一組當格出聲，之後重新淡入的那幾次不出聲', () => {
  const sounds = replayCues(new ReplayModel(VIDEO_HAND5)).filter((c) => c.sound === 'sticker').map((c) => c.at);
  assert.deepEqual(sounds, [408.513, 413.604, 414.977, 430.87, 439.177, 443.665, 465.152, 471.7, 474.598, 480.108, 484.026, 486.522, 494.443]);
});

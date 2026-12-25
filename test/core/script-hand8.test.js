// @ts-check
/**
 * 劇本：影片第八局（配桌換了一桌之後新一將的第一局：你當莊，碰西風、五萬後喊聽，下家自摸二條）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗新一桌的對手、開門骰子、
 * 四家開局補花、下家聽牌後你碰他打的五萬，以及你喊聽後聽鈕換成「取消聽」。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND8 } from '../../src/core/taiwan/scripts/video-hand8.js';
import { OPPONENT_TABLES } from '../../src/core/opponents.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';
import { TILE_COUNT, kindOf, labelOf, parseKinds } from '../../src/core/tiles.js';
import { roundLabel } from '../../src/view/scene.js';

const FPS = 59.711;
const labels = (/** @type {number[]} */ ids) => ids.map((id) => labelOf(kindOf(id))).join(' ');
const sortLabels = (/** @type {string} */ text) => parseKinds(text).sort((a, b) => a - b).map(labelOf).join(' ');
const onFrame = (/** @type {number} */ t) => Math.abs(t * FPS - Math.round(t * FPS)) < 1e-6;

/** 照劇本跑一局，記下每一批動作的時間、當下剩餘張數、摸到的牌與你被問到吃碰的時間 @param {any} script */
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

test('影片第八局：牌牆剛好 144 張，配牌、牌頭 76 張（莊家第 17 張起 31 張＋牌局結束時的 45 張）、牌尾 4 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND8);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND8.draws).length, 76);
  assert.equal(parseKinds(VIDEO_HAND8.back).length, 4);
  const counted = VIDEO_HAND8.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 76 + 4;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand8'], VIDEO_HAND8, '可以依 id 重播');
});

test('影片第八局：新一將的第一局（東風東局），你當莊，門風你東、下家南、對家西、上家北，開門點數 9 從你的牌牆切', () => {
  const { match, hand } = runScript(VIDEO_HAND8);
  const view = match.view();
  assert.equal(view.handNumber, 1);
  assert.equal(view.dealerStreak, 0);
  assert.equal(roundLabel(view), '東風東局');
  assert.equal(hand.dealer, 0);
  assert.deepEqual(hand.players.map((p) => p.wind), [0, 1, 2, 3]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [2, 3, 4]);
  assert.equal(wall.breakSeat, 0);
});

test('影片第八局：換了一桌，三家是第一次配桌的對手（名字、人物照 core/opponents.js 第 1 桌），每家分數從 0 起', () => {
  assert.equal(VIDEO_HAND8.table, 1);
  assert.deepEqual(VIDEO_HAND8.players.slice(1).map((p) => p.name), OPPONENT_TABLES[0].map((o) => o.name));
  assert.ok(VIDEO_HAND8.players.every((p) => p.score === 0));
  assert.deepEqual(VIDEO_HAND8.seatDraw.seats, { top: 2, left: 1, right: 3 });
});

test('影片第八局：開局四家各有一張花（你冬、下家蘭、對家梅、上家竹），照輪次補花，你補冬補到六筒', () => {
  const { hand } = runScript(VIDEO_HAND8);
  assert.deepEqual(hand.players.map((p) => labels(p.flowers)), ['f4', 'f6', 'f5', 'f8']);
  assert.equal(parseKinds(VIDEO_HAND8.back).map(labelOf)[0], '6p');
});

test('影片第八局：時間軸對齊影片的格子，每次摸到的牌都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND8);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 46034 / FPS, '莊家（你）打一萬：第 46034 格');
  assert.equal(steps[steps.length - 1].t, 51215 / FPS, '下家自摸：第 51215 格');
  const { drawn, cursor } = runScript(VIDEO_HAND8);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第八局：你碰下家的西風、五萬（下家打五萬時聽牌）；打東風時喊聽，按下聽第 5 格換成「取消聽」', () => {
  const { myClaims } = runScript(VIDEO_HAND8);
  assert.deepEqual(myClaims, [[46248, 'pong'], [48160, 'pong']]);
  const steps = scriptSteps(VIDEO_HAND8);
  const ready = steps.filter((s) => s.verb === 'discardReady').map((s) => [s.seat, s.arg, Math.round(s.t * FPS)]);
  assert.deepEqual(ready, [[1, '5m', 48053], [0, 'E', 49828]]);
  const mine = steps.find((s) => s.seat === 0 && s.verb === 'discardReady');
  assert.deepEqual(['press', 'toggle'].map((k) => Math.round(/** @type {any} */ (mine?.motion)[k] * FPS)), [49761, 49766]);
});

test('影片第八局：喊「取消聽」要寫在喊聽、按下聽之後、打出之前', () => {
  const bad = { ...VIDEO_HAND8, steps: VIDEO_HAND8.steps.map((s) => (s[2] === 'discardReady' && s[1] === 0 ? [s[0], 0, 'discardReady', 'E', { press: 49761 / FPS, toggle: 49700 / FPS }] : s)) };
  assert.throws(() => scriptSteps(bad), /取消聽/);
});

test('影片第八局：上方剩餘張數在每個讀數時間都對', () => {
  const { timeline } = runScript(VIDEO_HAND8);
  assert.equal(VIDEO_HAND8.counterAt.length, 31);
  for (const [t, value] of VIDEO_HAND8.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第八局：下家自摸二條，聽牌、自摸、花牌（蘭）各 1 台再加莊家 1 台；你是莊家付 1,300、兩家各 1,100，抽成後實得 2,975', () => {
  const { hand, match } = runScript(VIDEO_HAND8);
  const e = VIDEO_HAND8.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  match.finishHand();
  assert.deepEqual(VIDEO_HAND8.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第八局：四家攤牌的手牌、副露、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND8);
  const e = VIDEO_HAND8.expect;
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

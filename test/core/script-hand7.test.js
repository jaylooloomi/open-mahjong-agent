// @ts-check
/**
 * 劇本：影片第七局（第六局下家胡：上家當莊，這一將的最後一局；對家碰發財、吃八條，胡你打的一筒）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗換莊後的門風、開門骰子、
 * 開局照輪次補花（上家先補竹、再補菊），以及你五次可以吃、四次按取消。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND6 } from '../../src/core/taiwan/scripts/video-hand6.js';
import { VIDEO_HAND7 } from '../../src/core/taiwan/scripts/video-hand7.js';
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

test('影片第七局：牌牆剛好 144 張，配牌、牌頭 74 張（莊家第 17 張起 43 張＋牌局結束時的 31 張）、牌尾 6 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND7);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND7.draws).length, 74);
  assert.equal(parseKinds(VIDEO_HAND7.back).length, 6);
  const counted = VIDEO_HAND7.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 74 + 6;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand7'], VIDEO_HAND7, '可以依 id 重播');
});

test('影片第七局：對家下莊，莊家換到上家（東風北局），門風你東、下家南、對家西、上家北，開門點數 10 從你的牌牆切', () => {
  const { match, hand } = runScript(VIDEO_HAND7);
  const view = match.view();
  assert.equal(view.handNumber, 5);
  assert.equal(view.dealerStreak, 0);
  assert.equal(roundLabel(view), '東風北局');
  assert.equal(hand.dealer, 3);
  assert.deepEqual(hand.players.map((p) => p.wind), [0, 1, 2, 3]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [4, 2, 4]);
  assert.equal(wall.breakSeat, 0);
});

test('影片第七局：同一桌接著打，三家跟第六局同一批人，場次編號只換尾數；這一局的讀數是第六局結算後的', () => {
  assert.deepEqual(VIDEO_HAND7.players.map((p) => p.name), VIDEO_HAND6.players.map((p) => p.name));
  assert.equal(String(VIDEO_HAND7.room).slice(0, 10), String(VIDEO_HAND6.room).slice(0, 10));
  assert.equal(Number(String(VIDEO_HAND7.room).slice(10)) - Number(String(VIDEO_HAND6.room).slice(10)), 36);
  assert.deepEqual(VIDEO_HAND7.previous.players.map((p) => p.coins), VIDEO_HAND6.players.map((p) => p.coins));
  assert.deepEqual(VIDEO_HAND7.players.map((p) => p.coins), VIDEO_HAND6.expect.coinsAfter);
  // 分數是這一將累計：第六局上家付 700、下家收 700（抽成不扣分數）
  assert.deepEqual(VIDEO_HAND7.players.map((p, s) => p.score - VIDEO_HAND6.players[s].score), VIDEO_HAND6.expect.deltas);
});

test('影片第七局：開局補花照輪次（莊家上家先、再你、下家）：上家先補竹、再補菊，你補夏補到七條；之後上家摸到秋、對家摸到蘭', () => {
  const { hand, drawn } = runScript(VIDEO_HAND7);
  assert.equal(labels(hand.players[0].flowers), 'f2');
  assert.equal(labels(hand.players[1].flowers), 'f4');
  assert.equal(labels(hand.players[2].flowers), 'f6');
  assert.equal(labels(hand.players[3].flowers), 'f8 f7 f3');
  const steps = scriptSteps(VIDEO_HAND7);
  const flowerDraws = steps.filter((s) => s.verb === 'draw' && s.arg.startsWith('f'));
  assert.deepEqual(flowerDraws.map((s) => [s.seat, drawn.get(s.index)]), [[3, 'f3 W'], [2, 'f6 9m']]);
});

test('影片第七局：時間軸對齊影片的格子，每次摸到的牌都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND7);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 37494 / FPS, '莊家（上家）打白板：第 37494 格');
  assert.equal(steps[steps.length - 1].t, 44149 / FPS, '對家胡：第 44149 格四家攤牌');
  const { drawn, cursor } = runScript(VIDEO_HAND7);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第七局：你只有上家打七萬、六萬、三萬、六萬、三萬那五次可以吃，第三次選了一二三萬吃，其餘四次按取消', () => {
  const { myClaims } = runScript(VIDEO_HAND7);
  assert.deepEqual(myClaims.map(([, type]) => type), ['pass', 'pass', 'chow', 'pass', 'pass']);
  assert.deepEqual(myClaims.map(([k]) => k), [37924, 38810, 39504, 41687, 42341]);
  assert.equal(VIDEO_HAND7.prompts.length, 5);
  const chow = scriptSteps(VIDEO_HAND7).find((s) => s.seat === 0 && s.verb === 'chow');
  assert.equal(chow?.arg, '1m');
  // 三種吃法（一二三、二三四、三四五）：第 39409 格按吃、第 39412 格跳出吃法框、第 39443 格點一二三，第 39504 格吃進來
  assert.deepEqual(['press', 'choose', 'chosen'].map((k) => Math.round(/** @type {any} */ (chow?.motion)[k] * FPS)), [39409, 39412, 39443]);
});

test('影片第七局：上方剩餘張數在每個讀數時間都對（上家、對家補花那一格一次少 2）', () => {
  const { timeline } = runScript(VIDEO_HAND7);
  assert.equal(VIDEO_HAND7.counterAt.length, 43);
  for (const [t, value] of VIDEO_HAND7.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第七局：對家胡你打的一筒，只有青發 1 台（雙方都不是莊家）；你付 700，對家抽成 15%（105）後實得 595', () => {
  const { hand, match } = runScript(VIDEO_HAND7);
  const e = VIDEO_HAND7.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.loser, e.loser);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai, '莊家台照算');
  assert.deepEqual(result.payments.map((p) => [p.from, p.to, p.tai, p.amount]), [[0, 2, e.totalTai, 700]], '莊家沒參與這筆付款，莊家台不加');
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.equal(result.fee, 105);
  match.finishHand();
  assert.deepEqual(match.view().netScores, e.netDeltas);
  assert.deepEqual(VIDEO_HAND7.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第七局：四家攤牌的手牌、副露、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND7);
  const e = VIDEO_HAND7.expect;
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

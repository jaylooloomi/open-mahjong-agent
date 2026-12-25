// @ts-check
/**
 * 劇本：影片第十五局（上家連二；你補五張花、碰八條；對家碰四條；下家三暗刻胡對家的紅中）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗過水不碰
 * （你放棄碰對家的三條後，上家再打三條就不問你），以及過場大字是「三暗刻」。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND15 } from '../../src/core/taiwan/scripts/video-hand15.js';
import { settlementRows, cutInWordOf } from '../../src/view/win-scenes.js';
import { OPPONENT_TABLES } from '../../src/core/opponents.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';
import { TILE_COUNT, kindOf, labelOf, parseKinds } from '../../src/core/tiles.js';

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

test('影片第十五局：牌牆剛好 144 張，配牌、牌頭 73 張（莊家第 17 張起 28 張＋牌局結束時的 45 張）、牌尾 7 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND15);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND15.draws).length, 73);
  assert.equal(parseKinds(VIDEO_HAND15.back).length, 7);
  assert.equal(SCRIPTS['video-hand15'], VIDEO_HAND15, '可以依 id 重播');
});

test('影片第十五局：上家連二（東風西局連二），門風照面板（你西、下家北、對家東、上家南），開門點數 8 從對家的牌牆切；同第十局的第 3 桌', () => {
  const { hand } = runScript(VIDEO_HAND15);
  assert.equal(hand.dealer, 3);
  assert.deepEqual(hand.players.map((p) => p.wind), [2, 3, 0, 1]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [2, 3, 3]);
  assert.equal(wall.breakSeat, 2);
  assert.equal(VIDEO_HAND15.dealerStreak, 2);
  assert.equal(VIDEO_HAND15.table, 3);
  assert.deepEqual(VIDEO_HAND15.players.slice(1).map((p) => p.name), OPPONENT_TABLES[2].map((o) => o.name));
});

test('影片第十五局：時間軸對齊影片的格子，每次摸到的牌（含你一次連摸兩張花、對家與下家各摸到一張花）都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND15);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 104398 / FPS, '莊家（上家）打東風：第 104398 格');
  assert.equal(steps[steps.length - 1].t, 109428 / FPS, '下家胡：第 109428 格');
  const { drawn, cursor } = runScript(VIDEO_HAND15);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第十五局：下家打八條你碰（第 107559 格），對家打三條可以碰按取消（第 108463 格）；上家接著打三條時過水不碰，不再問你', () => {
  const { myClaims } = runScript(VIDEO_HAND15);
  assert.deepEqual(myClaims, [[107559, 'pong'], [108463, 'pass']]);
});

test('影片第十五局：上方剩餘張數在每個讀數時間都對（摸到花多補一張；你摸秋補春再補，一次少 3）', () => {
  const { timeline } = runScript(VIDEO_HAND15);
  for (const [t, value] of VIDEO_HAND15.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第十五局：下家胡對家打的紅中：三暗刻 2 台＋紅中 1 台＋門清 1 台，對家付 1300，抽成後實得 1105；過場大字是「三暗刻」', () => {
  const { hand, match } = runScript(VIDEO_HAND15);
  const e = VIDEO_HAND15.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.loser, e.loser);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), e.settlementItems);
  assert.equal(settlementRows(result).total, e.totalTai);
  assert.deepEqual(cutInWordOf(result, hand.observe(-1)).word, '三暗刻');
  match.finishHand();
  assert.deepEqual(VIDEO_HAND15.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第十五局：四家攤牌的手牌、副露、花牌、牌河與牌牆都跟全開看牌一樣（你碰八條、對家碰四條）', () => {
  const { hand } = runScript(VIDEO_HAND15);
  const e = VIDEO_HAND15.expect;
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

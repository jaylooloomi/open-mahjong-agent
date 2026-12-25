// @ts-check
/**
 * 劇本：影片第十一局（第十局流局、下家連莊的第二局：你碰九筒九條再加槓，聽三萬自摸）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗連莊時的門風、開門骰子、
 * 加槓補牌之後剩餘張數多留一張，以及結算面板台數多的先列。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND11 } from '../../src/core/taiwan/scripts/video-hand11.js';
import { settlementRows } from '../../src/view/win-scenes.js';
import { VIDEO_HAND9 } from '../../src/core/taiwan/scripts/video-hand9.js';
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


test('影片第十一局：牌牆剛好 144 張，配牌、牌頭 73 張（莊家第 17 張起 32 張＋牌局結束時的 41 張）、牌尾 7 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND11);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND11.draws).length, 73);
  assert.equal(parseKinds(VIDEO_HAND11.back).length, 7);
  assert.equal(SCRIPTS['video-hand11'], VIDEO_HAND11, '可以依 id 重播');
});

test('影片第十一局：下家連莊（連一），門風你南、下家西、對家北、上家東，開門點數 7 從上家的牌牆切；同第十局的第 3 桌', () => {
  const { hand, match } = runScript(VIDEO_HAND11);
  assert.equal(hand.dealer, 1);
  assert.deepEqual(hand.players.map((p) => p.wind), [1, 2, 3, 0]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [1, 2, 4]);
  assert.equal(wall.breakSeat, 3);
  assert.equal(match.dealerStreak ?? VIDEO_HAND11.dealerStreak, 1);
  assert.equal(VIDEO_HAND11.table, 3);
  assert.deepEqual(VIDEO_HAND11.players.slice(1).map((p) => p.name), OPPONENT_TABLES[2].map((o) => o.name));
});

test('影片第十一局：時間軸對齊影片的格子，每次摸到的牌（含補花、加槓補牌）都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND11);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 69802 / FPS, '莊家（下家）打東風：第 69802 格');
  assert.equal(steps[steps.length - 1].t, 76082 / FPS, '你自摸：第 76082 格');
  const { drawn, cursor } = runScript(VIDEO_HAND11);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第十一局：你碰上家的九筒（第 72085 格）、下家的九條（第 72424 格），摸到第四張九條加槓（第 73902 格）', () => {
  const { myClaims } = runScript(VIDEO_HAND11);
  assert.deepEqual(myClaims, [[72085, 'pong'], [72424, 'pong']]);
  const kong = scriptSteps(VIDEO_HAND11).find((s) => s.verb === 'addedKong');
  assert.equal(kong?.arg, '9s');
  assert.equal(Math.round(/** @type {number} */ (kong?.t) * FPS), 73902);
});

test('影片第十一局：上方剩餘張數在每個讀數時間都對（摸到夏、對家摸到菊一次少 2，加槓之後留牌多 1）', () => {
  const { timeline } = runScript(VIDEO_HAND11);
  for (const [t, value] of VIDEO_HAND11.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第十一局：你自摸三萬：自摸、花牌、邊張各 1 台，莊家連一 3 台；三家付 1,700／1,100／1,100，抽成後實得 3,315', () => {
  const { hand, match } = runScript(VIDEO_HAND11);
  const e = VIDEO_HAND11.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), e.settlementItems, '結算面板台數多的先列');
  assert.equal(settlementRows(result).total, e.totalTai);
  match.finishHand();
  assert.deepEqual(VIDEO_HAND11.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第十一局：四家攤牌的手牌、副露、花牌、牌河與牌牆都跟全開看牌一樣（你沒有喊聽）', () => {
  const { hand } = runScript(VIDEO_HAND11);
  const e = VIDEO_HAND11.expect;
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

test('結算面板台數多的先列：第九局花牌 2 台排第一，東風牌跟白板同一級排在聽牌、自摸前面', () => {
  const { hand } = runScript(VIDEO_HAND9);
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.deepEqual(settlementRows(result).rows.map((r) => [r.name, r.tai]), VIDEO_HAND9.expect.settlementItems);
});

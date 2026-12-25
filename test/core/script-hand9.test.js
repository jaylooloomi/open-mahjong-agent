// @ts-check
/**
 * 劇本：影片第九局（又配桌換了一桌之後新一將的第一局：對家當莊，你吃二條，上家碰東風、九筒後自摸四筒）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗第二桌的對手、對家當莊時的門風與開門骰子、
 * 你兩次按取消，以及對家的幣不夠付時只付到 0（分數照算）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND9 } from '../../src/core/taiwan/scripts/video-hand9.js';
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

test('影片第九局：牌牆剛好 144 張，配牌、牌頭 76 張（莊家第 17 張起 20 張＋牌局結束時的 56 張）、牌尾 4 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND9);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND9.draws).length, 76);
  assert.equal(parseKinds(VIDEO_HAND9.back).length, 4);
  const counted = VIDEO_HAND9.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 76 + 4;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand9'], VIDEO_HAND9, '可以依 id 重播');
});

test('影片第九局：新一將的第一局（東風東局），對家當莊，門風你北、下家東、對家南、上家西，開門點數 12 從下家的牌牆切', () => {
  const { match, hand } = runScript(VIDEO_HAND9);
  const view = match.view();
  assert.equal(view.handNumber, 1);
  assert.equal(roundLabel(view), '東風東局');
  assert.equal(hand.dealer, 2);
  assert.deepEqual(hand.players.map((p) => p.wind), [3, 0, 1, 2]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [3, 4, 5]);
  assert.equal(wall.breakSeat, 1);
});

test('影片第九局：又換了一桌，三家是第二次配桌的對手（core/opponents.js 第 2 桌），抓位時坐上方的是下家', () => {
  assert.equal(VIDEO_HAND9.table, 2);
  assert.deepEqual(VIDEO_HAND9.players.slice(1).map((p) => p.name), OPPONENT_TABLES[1].map((o) => o.name));
  assert.ok(VIDEO_HAND9.players.every((p) => p.score === 0));
  assert.deepEqual(VIDEO_HAND9.seatDraw.seats, { top: 1, left: 3, right: 2 });
  assert.deepEqual(VIDEO_HAND9.seatDraw.dice, [5, 4, 1]);
});

test('影片第九局：上家開局有夏、秋、菊三張花（64 → 61），對家打牌中摸到冬補二條', () => {
  const { hand } = runScript(VIDEO_HAND9);
  assert.deepEqual(hand.players.map((p) => labels(p.flowers.slice().sort((a, b) => a - b))), ['', '', 'f4', 'f2 f3 f7']);
  assert.equal(parseKinds(VIDEO_HAND9.back).map(labelOf)[3], '2s');
});

test('影片第九局：時間軸對齊影片的格子，每次摸到的牌都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND9);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 52937 / FPS, '莊家（對家）打北風：第 52937 格');
  assert.equal(steps[steps.length - 1].t, 56082 / FPS, '上家自摸：第 56082 格');
  const { drawn, cursor } = runScript(VIDEO_HAND9);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第九局：你吃上家的二條（第 53177 格按下吃），上家打四萬、下家打五萬時你都按取消；上家打八萬時聽牌', () => {
  const { myClaims } = runScript(VIDEO_HAND9);
  assert.deepEqual(myClaims, [[53189, 'chow'], [54442, 'pass'], [55282, 'pass']]);
  const steps = scriptSteps(VIDEO_HAND9);
  const chow = steps.find((s) => s.verb === 'chow');
  assert.equal(Math.round(/** @type {any} */ (chow?.motion).press * FPS), 53177);
  const ready = steps.filter((s) => s.verb === 'discardReady').map((s) => [s.seat, s.arg, Math.round(s.t * FPS)]);
  assert.deepEqual(ready, [[3, '8m', 55555]]);
});

test('影片第九局：上方剩餘張數在每個讀數時間都對（對家摸到冬那次一次少 2 張）', () => {
  const { timeline } = runScript(VIDEO_HAND9);
  assert.equal(VIDEO_HAND9.counterAt.length, 20);
  for (const [t, value] of VIDEO_HAND9.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第九局：上家自摸四筒 6 台；對家只剩 1,304 幣，付完變 0（分數照算 -1,700），上家抽成後實得 3,658', () => {
  const { hand, match } = runScript(VIDEO_HAND9);
  const e = VIDEO_HAND9.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.items.reduce((n, i) => n + i.tai, 0) + result.dealerTai, e.totalTai);
  assert.equal(result.dealerTai, e.dealerTai);
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  match.finishHand();
  assert.deepEqual(VIDEO_HAND9.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第九局：四家攤牌的手牌、副露、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND9);
  const e = VIDEO_HAND9.expect;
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

test('幣不夠付：給了 bankrolls 時輸家最多付到 0，分數照算，抽成照實付的算；沒給就照原本付', () => {
  const { hand } = runScript({ ...VIDEO_HAND9, players: VIDEO_HAND9.players.map((p, s) => (s === 2 ? { ...p, coins: 100000 } : p)) });
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.deepEqual(result.netDeltas, [-1500, -1500, -1700, Math.round(4700 * 0.85)]);
  assert.deepEqual(result.deltas, VIDEO_HAND9.expect.deltas);
});

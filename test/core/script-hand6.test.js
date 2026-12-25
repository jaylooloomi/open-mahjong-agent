// @ts-check
/**
 * 劇本：影片第六局（第五局對家胡：對家當莊，你碰白板、碰一條沒聽；下家碰西風、吃八萬後聽牌，胡上家打的二萬）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌與結算都要跟影片一樣；也驗換莊後的門風、開門骰子、
 * 開局照輪次補花（你補春補到蘭、第二輪再補），以及先拿起又放回（putBack）的格式。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND5 } from '../../src/core/taiwan/scripts/video-hand5.js';
import { VIDEO_HAND6 } from '../../src/core/taiwan/scripts/video-hand6.js';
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

test('影片第六局：牌牆剛好 144 張，配牌、牌頭 75 張（莊家第 17 張起 27 張＋牌局結束時的 48 張）、牌尾 5 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND6);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND6.draws).length, 75);
  assert.equal(parseKinds(VIDEO_HAND6.back).length, 5);
  const counted = VIDEO_HAND6.hands.reduce((n, h) => n + parseKinds(h).length, 0) + 75 + 5;
  assert.equal(counted, TILE_COUNT);
  assert.equal(SCRIPTS['video-hand6'], VIDEO_HAND6, '可以依 id 重播');
});

test('影片第六局：下家下莊，莊家換到對家（東風西局），門風跟第五局一樣（你北、下家東），開門點數 16 從下家的牌牆切', () => {
  const { match, hand } = runScript(VIDEO_HAND6);
  const view = match.view();
  assert.equal(view.handNumber, 4);
  assert.equal(view.dealerStreak, 0);
  assert.equal(roundLabel(view), '東風西局');
  assert.equal(hand.dealer, 2);
  assert.deepEqual(hand.players.map((p) => p.wind), [3, 0, 1, 2]);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [6, 6, 4]);
  assert.equal(wall.breakSeat, 1);
  assert.equal(wall.breakStack, 16);
});

test('影片第六局：同一桌接著打，三家跟第五局同一批人，場次編號只換尾數；換局前的讀數是第五局開局的，這一局的是第五局結算後的', () => {
  assert.deepEqual(VIDEO_HAND6.players.map((p) => p.name), VIDEO_HAND5.players.map((p) => p.name));
  assert.equal(String(VIDEO_HAND6.room).length, 14);
  assert.equal(String(VIDEO_HAND6.room).slice(0, 10), String(VIDEO_HAND5.room).slice(0, 10));
  assert.equal(Number(String(VIDEO_HAND6.room).slice(10)) - Number(String(VIDEO_HAND5.room).slice(10)), 36, '影片這一次尾數 +36');
  assert.equal(VIDEO_HAND6.turnSeconds, 3);
  assert.deepEqual(VIDEO_HAND6.previous.players.map((p) => p.coins), VIDEO_HAND5.players.map((p) => p.coins));
  assert.deepEqual(VIDEO_HAND6.players.map((p) => p.coins), VIDEO_HAND5.expect.coinsAfter);
  // 分數是這一將累計：第五局下家付 900、對家收 900（抽成不扣分數）
  assert.deepEqual(VIDEO_HAND6.players.map((p, s) => p.score - VIDEO_HAND5.players[s].score), VIDEO_HAND5.expect.deltas);
});

test('影片第六局：開局補花照輪次（莊家對家先、再上家、你、下家）：你補春補到蘭，第二輪才補蘭；下家先補冬、再補夏', () => {
  const { hand } = runScript(VIDEO_HAND6);
  assert.equal(labels(hand.players[0].flowers), 'f1 f6');
  assert.equal(labels(hand.players[1].flowers), 'f4 f2');
  assert.equal(labels(hand.players[2].flowers), 'f3');
  assert.equal(hand.players[3].flowers.length, 0);
});

test('影片第六局：時間軸對齊影片的格子，你的七次打牌都是逐格拖的（dragPath），每次摸到的牌都跟抄錄的一樣', () => {
  const steps = scriptSteps(VIDEO_HAND6);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 31046 / FPS, '莊家（對家）打北風：第 31046 格');
  assert.equal(steps[steps.length - 1].t, 35344 / FPS, '下家胡：第 35344 格');
  const discards = steps.filter((s) => s.verb.startsWith('discard'));
  const mine = discards.filter((s) => s.seat === 0);
  assert.equal(mine.length, 7);
  for (const s of mine) {
    const path = s.motion?.dragPath;
    assert.ok(path && path.length >= 5, `${s.t}s 有逐格拖牌`);
    assert.ok(path.every(([t]) => onFrame(t) && t < s.t), '每一點都對齊格子、在打出之前');
    assert.equal(s.motion?.from, undefined, '放大圈從拖到的最後一點出現');
  }
  assert.ok(discards.filter((s) => s.seat !== 0).every((s) => s.motion?.from), '別家的捨牌都有放大圈出現的位置');
  const pongs = steps.filter((s) => s.verb === 'pong' && s.seat === 0);
  assert.deepEqual(pongs.map((s) => [Math.round(s.t * FPS), Math.round(/** @type {number} */ (s.motion?.press) * FPS)]), [[31446, 31432], [32973, 32959]]);
  const { drawn, cursor } = runScript(VIDEO_HAND6);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第六局：打東風之前先拿起南風又放回去（putBack）：時間對齊格子、在拿起東風之前放回；格式不對就擋下來', () => {
  const steps = scriptSteps(VIDEO_HAND6);
  const east = steps.find((s) => s.seat === 0 && s.arg === 'E');
  const back = /** @type {any} */ (east?.motion?.putBack);
  assert.equal(back.tile, 'S');
  assert.equal(Math.round(back.path[0][0] * FPS), 34782, '第 34782 格拿起南風');
  assert.equal(Math.round(back.release * FPS), 34833, '第 34833 格放開');
  assert.equal(Math.round(back.path[back.path.length - 1][0] * FPS), 34838, '第 34838 格之後回到手牌');
  assert.ok(back.path.every((/** @type {number[]} */ [t]) => onFrame(t)));
  assert.ok(back.path[back.path.length - 1][0] < /** @type {any} */ (east?.motion?.dragPath)[0][0], '放回去之後才拿起東風');

  const withStep = (/** @type {any} */ step) => ({ ...VIDEO_HAND6, steps: [step] });
  const path = [[582.506, 1019.5, 481], [583.2, 1010, 480], [583.444, 1019, 584]];
  const ok = [584.13, 0, 'discard', 'E', { putBack: { tile: 'S', path, release: 583.36 }, dragPath: [[583.896, 978, 485], [583.963, 978, 467]] }];
  assert.doesNotThrow(() => scriptSteps(/** @type {any} */ (withStep(ok))));
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([584.13, 0, 'pong', '', { putBack: { tile: 'S', path, release: 583.36 } }]))), /只有打牌之前/);
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([584.13, 0, 'discard', 'E', { putBack: { tile: 'S', path, release: 584 } }]))), /release/);
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([584.13, 0, 'discard', 'E', { putBack: { tile: 'S', path: [path[1], path[0]], release: 583.36 } }]))), /時間遞增/);
  assert.throws(() => scriptSteps(/** @type {any} */ (withStep([584.13, 0, 'discard', 'E', { putBack: { tile: 'S', path, release: 583.36 }, dragPath: [[583.3, 978, 485], [583.963, 978, 467]] }]))), /拿起要打的那張之前/);
});

test('影片第六局：上方剩餘張數在每個讀數時間都對', () => {
  const { timeline } = runScript(VIDEO_HAND6);
  assert.equal(VIDEO_HAND6.counterAt.length, 27);
  for (const [t, value] of VIDEO_HAND6.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第六局：下家胡上家打的二萬，只有聽牌 1 台（雙方都不是莊家）；上家付 700，下家抽成 15%（105）後實得 595', () => {
  const { hand, match } = runScript(VIDEO_HAND6);
  const e = VIDEO_HAND6.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'win');
  assert.equal(result.winner, e.winner);
  assert.equal(result.loser, e.loser);
  assert.equal(result.winType, e.winType);
  assert.equal(labelOf(kindOf(/** @type {number} */ (result.tile))), e.tile);
  assert.deepEqual(result.items.map((i) => [i.name, i.tai]), e.items);
  assert.equal(result.dealerTai, e.dealerTai, '莊家台照算');
  assert.deepEqual(result.payments.map((p) => [p.from, p.to, p.tai, p.amount]), [[3, 1, e.totalTai, 700]], '莊家沒參與這筆付款，莊家台不加');
  assert.deepEqual(result.deltas, e.deltas);
  assert.deepEqual(result.netDeltas, e.netDeltas);
  assert.equal(result.fee, 105);
  match.finishHand();
  assert.deepEqual(match.view().netScores, e.netDeltas);
  assert.deepEqual(VIDEO_HAND6.players.map((p, s) => p.coins + e.netDeltas[s]), e.coinsAfter);
});

test('影片第六局：四家攤牌的手牌、副露、花牌、牌河、聽牌與牌牆都跟影片一樣', () => {
  const { hand } = runScript(VIDEO_HAND6);
  const e = VIDEO_HAND6.expect;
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

test('影片第六局：上家的貼圖六組，每組當格出聲', () => {
  const sounds = replayCues(new ReplayModel(VIDEO_HAND6)).filter((c) => c.sound === 'sticker').map((c) => c.at);
  assert.deepEqual(sounds, [518.782, 527.692, 544.54, 553.416, 575.154, 586.793]);
});

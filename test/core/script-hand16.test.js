// @ts-check
/**
 * 劇本：影片第十六局（你當莊；下家吃九萬碰一筒、對家明槓東風、上家暗槓五筒碰二萬七筒；牌摸完流局）
 * 照抄錄的牌牆與時間軸走完，每一步、每個讀數、最後的牌都要跟影片一樣；也驗自己剛打出的牌不能吃
 * （你打六萬之後上家也打六萬，不問你吃）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Match } from '../../src/core/taiwan/match.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { ScriptCursor, scriptMatchOptions, scriptSteps } from '../../src/core/taiwan/script.js';
import { VIDEO_HAND16 } from '../../src/core/taiwan/scripts/video-hand16.js';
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

test('影片第十六局：牌牆剛好 144 張，配牌、牌頭 71 張（莊家第 17 張起 53 張＋流局時的 18 張）、牌尾 9 張', () => {
  const { wallOrders } = scriptMatchOptions(VIDEO_HAND16);
  assert.equal(wallOrders[0].length, TILE_COUNT);
  assert.equal(new Set(wallOrders[0]).size, TILE_COUNT);
  assert.equal(parseKinds(VIDEO_HAND16.draws).length, 71);
  assert.equal(parseKinds(VIDEO_HAND16.back).length, 9);
  assert.equal(SCRIPTS['video-hand16'], VIDEO_HAND16, '可以依 id 重播');
});

test('影片第十六局：你當莊（東風北局），門風你北，開門點數 18（三顆六）從下家的牌牆切；同第十局的第 3 桌', () => {
  const { hand } = runScript(VIDEO_HAND16);
  assert.equal(hand.dealer, 0);
  assert.equal(hand.players[0].wind, 3);
  const wall = hand.observe(-1).wall;
  assert.deepEqual(wall.dice, [6, 6, 6]);
  assert.equal(wall.breakSeat, 1);
  assert.equal(VIDEO_HAND16.roundHand, 3);
  assert.equal(VIDEO_HAND16.table, 3);
  assert.deepEqual(VIDEO_HAND16.players.slice(1).map((p) => p.name), OPPONENT_TABLES[2].map((o) => o.name));
});

test('影片第十六局：時間軸對齊影片的格子，每次摸到的牌（含上家一次連摸兩張花）都跟抄錄的一樣，劇本剛好走完', () => {
  const steps = scriptSteps(VIDEO_HAND16);
  assert.ok(steps.every((s) => onFrame(s.t)));
  assert.equal(steps[0].t, 110539 / FPS, '莊家（你）打南風：第 110539 格');
  assert.equal(steps[steps.length - 1].t, 121021 / FPS, '你打最後一張南風：第 121021 格');
  const { drawn, cursor } = runScript(VIDEO_HAND16);
  assert.ok(cursor.done, '劇本要剛好走完');
  for (const step of steps) {
    if (step.verb !== 'draw') continue;
    assert.equal(drawn.get(step.index), step.arg, `${step.t}s 座位${step.seat} 摸到的牌`);
  }
});

test('影片第十六局：上家兩次打九萬你可以吃都取消（第 111815、119474 格）；上家打六萬時你剛打過六萬，不問你吃', () => {
  const { myClaims } = runScript(VIDEO_HAND16);
  assert.deepEqual(myClaims, [[111815, 'pass'], [119474, 'pass']]);
});

test('影片第十六局：上方剩餘張數在每個讀數時間都對（上家連摸兩張花一次少 3，兩次槓多留兩張）', () => {
  const { timeline } = runScript(VIDEO_HAND16);
  for (const [t, value] of VIDEO_HAND16.counterAt) {
    const state = timeline.filter((s) => s.at <= t).pop();
    assert.equal(state?.drawable, value, `${t}s 的剩餘張數`);
  }
});

test('影片第十六局：牌摸完沒人胡就流局，沒有輸贏；四家的牌、副露、花牌、牌河與牌牆都跟全開看牌一樣', () => {
  const { hand } = runScript(VIDEO_HAND16);
  const e = VIDEO_HAND16.expect;
  const result = /** @type {import('../../src/core/contracts.js').HandResult} */ (hand.result);
  assert.equal(result.type, 'draw');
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
});

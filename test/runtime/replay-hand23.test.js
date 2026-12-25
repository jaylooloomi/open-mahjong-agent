// @ts-check
/**
 * 劇本重播（影片第二十三局）：換了一桌，開場抓位、資訊面板蓋住四輪配牌；
 * 碰白板（碰鈕先暗）、明槓七條（槓鈕先暗）、吃五筒（吃鈕先暗），吃完提示列有聽但沒按；
 * 上家打一筒你按胡（胡鈕先暗）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND23 } from '../../src/core/taiwan/scripts/video-hand23.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND23);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：抓位、第 180430 格起資訊面板、四輪配牌在面板後面，對家第 180582 格摸第 17 張', () => {
  assert.equal(at(180350).ui.intro.stage, 'seatDraw');
  assert.equal(at(180470).ui.intro.stage, 'info');
  assert.equal(at(180541).ui.intro.dealt, 4);
  assert.equal(at(180581).observation.seats[2].hasDrawnTile, false);
  assert.equal(at(180583).observation.seats[2].hasDrawnTile, true);
});

test('碰白板第 182831 格按下碰；明槓七條第 184716 格按下槓；吃五筒第 188184 格按下吃；吃完有聽沒按', () => {
  assert.ok(at(182800).ui.buttons.pong);
  assert.notEqual(at(182829).ui.pressed, 'pong');
  assert.equal(at(182835).ui.pressed, 'pong');
  assert.ok(at(184100).ui.buttons.chow);
  const kong = at(184700).ui.buttons;
  assert.ok(kong.kong);
  assert.ok(kong.pong);
  assert.equal(at(184720).ui.pressed, 'kong');
  assert.ok(at(185250).ui.buttons.chow);
  assert.equal(at(188185).ui.pressed, 'chow');
  assert.ok(at(188250).ui.buttons.ready);
  assert.equal(at(188400).observation.seats[0].ready.declared, false);
});

test('上家打一筒：第 189034 格按下胡；推倒、過場、第 189286 格結算、第 189391 格起全開看牌', () => {
  assert.ok(at(189000).ui.buttons.win);
  assert.equal(at(189040).ui.pressed, 'win');
  assert.equal(at(189050).ui.winSequence.stage, 'winShow');
  assert.equal(at(189110).ui.winSequence.stage, 'winPush');
  assert.equal(at(189200).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(189300).ui.winSequence.stage, 'settlement');
  const reveal = at(189400);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('你胡：結算面板上你的戰力從 594 跳到 624', () => {
  const panel = 189286;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '594');
  assert.equal(rating(panel + 40), String(VIDEO_HAND23.expect.ratingAfter[0]));
});

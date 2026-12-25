// @ts-check
/**
 * 劇本重播（影片第二十六局）：同一桌下家當莊，資訊面板第 207907 格換數字；
 * 上家打一萬你取消；下家打七條你碰（碰鈕先暗）；摸五萬喊聽；對家自摸。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND26 } from '../../src/core/taiwan/scripts/video-hand26.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND26);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板第 207907 格換成這一局的數字，第 207937 格起淡出，下家第 208030 格摸第 17 張', () => {
  assert.ok(at(207900).ui.intro);
  assert.equal(at(208010).ui.intro.dealt, 4);
  assert.equal(at(208029).observation.seats[1].hasDrawnTile, false);
  assert.equal(at(208032).observation.seats[1].hasDrawnTile, true);
});

test('上家打一萬有吃（取消）；下家打七條第 213760 格按下碰；摸到五萬有聽', () => {
  assert.ok(at(210100).ui.buttons.chow);
  assert.ok(at(213720).ui.buttons.pong);
  assert.notEqual(at(213758).ui.pressed, 'pong');
  assert.equal(at(213765).ui.pressed, 'pong');
  assert.ok(at(214800).ui.buttons.ready);
});

test('對家自摸：第 215336 格推倒、過場、第 215577 格結算、第 215697 格起全開看牌', () => {
  assert.equal(at(215300).ui.winSequence.stage, 'winShow');
  assert.equal(at(215360).ui.winSequence.stage, 'winPush');
  assert.equal(at(215500).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(215600).ui.winSequence.stage, 'settlement');
  const reveal = at(215750);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('對家自摸：結算面板上你的戰力從 606 數到 597', () => {
  const panel = 215577;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '606');
  assert.equal(rating(panel + 40), String(VIDEO_HAND26.expect.ratingAfter[0]));
});

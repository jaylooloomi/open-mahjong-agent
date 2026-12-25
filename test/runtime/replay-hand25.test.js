// @ts-check
/**
 * 劇本重播（影片第二十五局）：同一桌你當莊，資訊面板先是上一局開局的數字、第 201437 格才換；
 * 上家打二條你吃（吃鈕先暗）；你打五條下家胡。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND25 } from '../../src/core/taiwan/scripts/video-hand25.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND25);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板第 201437 格換成這一局的數字，第 201491 格起淡出，第 201585 格你的第 17 張到手', () => {
  assert.ok(at(201400).ui.intro);
  assert.equal(at(201552).ui.intro.dealt, 4);
  assert.equal(at(201583).observation.seats[0].hasDrawnTile, false);
  assert.equal(at(201587).observation.seats[0].hasDrawnTile, true);
});

test('上家打二條有吃，第 204737 格按下吃', () => {
  assert.ok(at(204700).ui.buttons.chow);
  assert.notEqual(at(204735).ui.pressed, 'chow');
  assert.equal(at(204740).ui.pressed, 'chow');
});

test('下家胡：第 207056 格推倒、過場、第 207242 格結算、第 207285 格起全開看牌', () => {
  assert.equal(at(207030).ui.winSequence.stage, 'winShow');
  assert.equal(at(207070).ui.winSequence.stage, 'winPush');
  assert.equal(at(207150).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(207260).ui.winSequence.stage, 'settlement');
  const reveal = at(207320);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('你放槍：結算面板上你的戰力從 615 數到 606', () => {
  const panel = 207242;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '615');
  assert.equal(rating(panel + 40), String(VIDEO_HAND25.expect.ratingAfter[0]));
});

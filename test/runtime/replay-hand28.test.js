// @ts-check
/**
 * 劇本重播（影片第二十八局）：同一桌你當莊，資訊面板第 224233 格換數字；
 * 上家打五萬你吃（吃鈕先暗）；中途兩次按「戰況」；摸一萬有聽（沒按）；下家打發財你胡（胡鈕先暗）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND28 } from '../../src/core/taiwan/scripts/video-hand28.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND28);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板第 224233 格換成這一局的數字，四輪配牌第 224347 格配完，你第 224379 格摸第 17 張', () => {
  assert.ok(at(224250).ui.intro);
  assert.equal(at(224347).ui.intro.dealt, 4);
  assert.equal(at(224378).observation.seats[0].hasDrawnTile, false);
  assert.equal(at(224381).observation.seats[0].hasDrawnTile, true);
});

test('上家打五萬第 227211 格按下吃；摸到一萬有聽；下家打發財有胡、第 229004 格按下胡', () => {
  assert.ok(at(227150).ui.buttons.chow);
  assert.notEqual(at(227209).ui.pressed, 'chow');
  assert.equal(at(227215).ui.pressed, 'chow');
  assert.ok(at(228600).ui.buttons.ready);
  assert.ok(at(228980).ui.buttons.win);
  assert.equal(at(229010).ui.pressed, 'win');
});

test('你胡：第 229073 格推倒、過場、第 229262 格結算、第 229380 格起全開看牌', () => {
  assert.equal(at(229050).ui.winSequence.stage, 'winShow');
  assert.equal(at(229090).ui.winSequence.stage, 'winPush');
  assert.equal(at(229200).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(229300).ui.winSequence.stage, 'settlement');
  const reveal = at(229450);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('你胡：結算面板上你的戰力從 597 數到 627', () => {
  const panel = 229262;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '597');
  assert.equal(rating(panel + 80), String(VIDEO_HAND28.expect.ratingAfter[0]));
});

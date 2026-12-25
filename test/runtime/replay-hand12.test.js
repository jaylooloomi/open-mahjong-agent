// @ts-check
/**
 * 劇本重播（影片第十二局）：資訊面板淡入時還是上一局開局的數字，第 77022 格換成這一局的、下家那一列標「莊」，
 * 第 77092 格出門風標籤；你吃八萬（第 78315 格按下吃）；最後下家胡對家打的二筒（四家攤牌、綠圈出「胡」字）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND12 } from '../../src/core/taiwan/scripts/video-hand12.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND12);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：第 76917 格起資訊面板，第 77150 格四輪配完，對家第 77180 格摸第 17 張', () => {
  assert.equal(at(76900).ui.intro.stage, 'empty');
  assert.equal(at(76935).ui.intro.stage, 'info');
  assert.equal(at(77150).ui.intro.dealt, 4);
  assert.equal(at(77179).observation.seats[2].hasDrawnTile, false);
  assert.equal(at(77181).observation.seats[2].hasDrawnTile, true);
});

test('你吃八萬：第 78315 格按下吃；取消一萬、三條', () => {
  assert.equal(at(78316).ui.pressed, 'chow');
  assert.ok(at(79480).ui.buttons.chow);
  assert.ok(at(81600).ui.buttons.chow);
});

test('下家胡：第 82918 格四家攤牌，之後推倒、過場、結算、全開看牌', () => {
  assert.equal(at(82917).ui.winSequence ?? null, null);
  assert.equal(at(82930).ui.winSequence.stage, 'winShow');
  assert.equal(at(82971).ui.winSequence.stage, 'winPush');
  assert.equal(at(83011).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(83163).ui.winSequence.stage, 'settlement');
  assert.equal(at(83234).ui.winSequence.stage, 'reveal');
});

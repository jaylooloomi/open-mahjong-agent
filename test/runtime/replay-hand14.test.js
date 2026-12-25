// @ts-check
/**
 * 劇本重播（影片第十四局）：資訊面板淡入時是上一局開局的數字，第 97499 格換成這一局的、上家標「莊」；
 * 骰子在面板淡掉後看得到（6、5、4）；你碰西風（第 98742 格按下碰）；上家暗槓；最後上家胡你打的二萬。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND14 } from '../../src/core/taiwan/scripts/video-hand14.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND14);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：第 97451 格起資訊面板，第 97558 格狀態列換成這一局，第 97615 格四輪配完，上家第 97651 格摸第 17 張', () => {
  assert.equal(at(97440).ui.intro.stage, 'empty');
  assert.equal(at(97470).ui.intro.stage, 'info');
  assert.equal(at(97550).ui.intro.status, 'previous');
  assert.equal(at(97560).ui.intro.status, 'current');
  assert.equal(at(97615).ui.intro.dealt, 4);
  assert.equal(at(97650).observation.seats[3].hasDrawnTile, false);
  assert.equal(at(97652).observation.seats[3].hasDrawnTile, true);
});

test('你碰西風：第 98742 格按下碰；上家打二條時提示列有吃', () => {
  assert.equal(at(98743).ui.pressed, 'pong');
  assert.ok(at(99600).ui.buttons.chow);
});

test('上家胡：第 103234 格四家攤牌，之後推倒、過場、結算、全開看牌', () => {
  assert.equal(at(103233).ui.winSequence ?? null, null);
  assert.equal(at(103250).ui.winSequence.stage, 'winShow');
  assert.equal(at(103290).ui.winSequence.stage, 'winPush');
  assert.equal(at(103330).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(103480).ui.winSequence.stage, 'settlement');
  assert.equal(at(103605).ui.winSequence.stage, 'reveal');
});

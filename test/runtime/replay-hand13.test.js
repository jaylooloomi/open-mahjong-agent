// @ts-check
/**
 * 劇本重播（影片第十三局）：資訊面板一淡入就是這一局的數字，「莊」先標在對家（上一局的莊家），
 * 第 83872 格出門風標籤；你吃七萬（第 85562 格按下吃）；最後上家胡對家打的八萬（四家攤牌、綠圈出「胡」字）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND13 } from '../../src/core/taiwan/scripts/video-hand13.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND13);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：第 83794 格起資訊面板，第 83929 格四輪配完，上家第 83961 格摸第 17 張', () => {
  assert.equal(at(83780).ui.intro.stage, 'empty');
  assert.equal(at(83810).ui.intro.stage, 'info');
  assert.equal(at(83929).ui.intro.dealt, 4);
  assert.equal(at(83960).observation.seats[3].hasDrawnTile, false);
  assert.equal(at(83962).observation.seats[3].hasDrawnTile, true);
});

test('你吃七萬：第 85562 格按下吃；下家打二條時提示列有碰', () => {
  assert.equal(at(85563).ui.pressed, 'chow');
  assert.ok(at(93220).ui.buttons.pong);
});

test('上家胡：第 96606 格四家攤牌，之後推倒、過場、結算、全開看牌', () => {
  assert.equal(at(96605).ui.winSequence ?? null, null);
  assert.equal(at(96620).ui.winSequence.stage, 'winShow');
  assert.equal(at(96660).ui.winSequence.stage, 'winPush');
  assert.equal(at(96698).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(96853).ui.winSequence.stage, 'settlement');
  assert.equal(at(96968).ui.winSequence.stage, 'reveal');
});

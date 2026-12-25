// @ts-check
/**
 * 劇本重播（影片第十五局）：資訊面板先閃一下（上一局開局的數字）再淡入，第 104133 格換成這一局的、上家標「莊 x1」，
 * 第 104190 格出門風、「莊 x2」；面板一直蓋到莊家摸第 17 張之後；你碰八條；最後下家胡對家的紅中。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND15 } from '../../src/core/taiwan/scripts/video-hand15.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND15);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：第 104104 格起資訊面板，第 104133 格狀態列換成這一局，第 104247 格四輪配完，上家第 104269 格摸第 17 張；面板到第 104388 格才收', () => {
  assert.equal(at(104090).ui.intro.stage, 'empty');
  assert.equal(at(104120).ui.intro.stage, 'info');
  assert.equal(at(104125).ui.intro.status, 'previous');
  assert.equal(at(104140).ui.intro.status, 'current');
  assert.equal(at(104247).ui.intro.dealt, 4);
  assert.equal(at(104268).observation.seats[3].hasDrawnTile, false);
  assert.equal(at(104270).observation.seats[3].hasDrawnTile, true);
  assert.ok(at(104300).ui.introPanel, '莊家摸牌後面板還在');
  assert.equal(at(104390).ui.introPanel ?? null, null);
});

test('你碰八條：第 107546 格按下碰；對家打三條時提示列有碰', () => {
  assert.equal(at(107547).ui.pressed, 'pong');
  assert.ok(at(108300).ui.buttons.pong);
  assert.ok(!at(108610).ui.buttons?.pong, '上家再打三條：過水不碰');
});

test('下家胡：第 109428 格四家攤牌，之後推倒、過場、結算、全開看牌', () => {
  assert.equal(at(109427).ui.winSequence ?? null, null);
  assert.equal(at(109440).ui.winSequence.stage, 'winShow');
  assert.equal(at(109490).ui.winSequence.stage, 'winPush');
  assert.equal(at(109540).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(109700).ui.winSequence.stage, 'settlement');
  assert.equal(at(109960).ui.winSequence.stage, 'reveal');
});

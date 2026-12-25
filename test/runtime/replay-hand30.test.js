// @ts-check
/**
 * 劇本重播（影片第三十局）：資訊面板蓋住整段配牌，第 239165 格換數字；
 * 對家打九條你碰、上家打六條你吃（鈕先暗）；上家、下家喊聽；上家胡對家的一條。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND30 } from '../../src/core/taiwan/scripts/video-hand30.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND30);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板第 239165 格換成這一局的數字，第 239287 格配完，下家第 239303 格摸第 17 張', () => {
  assert.ok(at(239180).ui.intro);
  assert.equal(at(239287).ui.intro.dealt, 4);
  assert.equal(at(239302).observation.seats[1].hasDrawnTile, false);
  assert.equal(at(239305).observation.seats[1].hasDrawnTile, true);
});

test('對家打九條第 240433 格按下碰；上家打六條第 241112 格按下吃；上家打一筒、下家打二萬時喊聽', () => {
  assert.ok(at(240400).ui.buttons.pong);
  assert.notEqual(at(240431).ui.pressed, 'pong');
  assert.equal(at(240436).ui.pressed, 'pong');
  assert.ok(at(241080).ui.buttons.chow);
  assert.equal(at(241115).ui.pressed, 'chow');
  assert.equal(at(243690).observation.seats[3].ready.declared, false);
  assert.equal(at(243720).observation.seats[3].ready.declared, true);
  assert.equal(at(244590).observation.seats[1].ready.declared, false);
  assert.equal(at(244620).observation.seats[1].ready.declared, true);
});

test('上家胡：第 244958 格推倒、一般過場、第 245146 格結算、第 245252 格起全開看牌', () => {
  assert.equal(at(244930).ui.winSequence.stage, 'winShow');
  assert.equal(at(244970).ui.winSequence.stage, 'winPush');
  assert.equal(at(245050).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(245200).ui.winSequence.stage, 'settlement');
  const reveal = at(245400);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
  const fw = buildScene(at(245050)).items.filter((/** @type {any} */ it) => it.gt?.type === 'fireworks');
  assert.equal(fw.length, 0, '一般的胡不放煙火');
});

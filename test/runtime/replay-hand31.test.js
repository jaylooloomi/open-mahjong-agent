// @ts-check
/**
 * 劇本重播（影片第三十一局）：資訊面板第 245796 格換數字、配牌前淡出，開局按一次「戰況」；
 * 對家打一條你碰、上家打七條你吃（鈕先暗）、對家打五筒你取消；對家加槓九萬；上家胡對家的二筒。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND31 } from '../../src/core/taiwan/scripts/video-hand31.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND31);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板第 245796 格換成這一局的數字，第 245911 格配完，對家第 245945 格摸第 17 張', () => {
  assert.ok(at(245800).ui.intro);
  assert.equal(at(245911).ui.intro.dealt, 4);
  assert.equal(at(245944).observation.seats[2].hasDrawnTile, false);
  assert.equal(at(245947).observation.seats[2].hasDrawnTile, true);
});

test('對家打一條第 246161 格按下碰；上家打七條第 251180 格按下吃；對家打五筒有碰（取消）；對家加槓九萬', () => {
  assert.ok(at(246140).ui.buttons.pong);
  assert.notEqual(at(246159).ui.pressed, 'pong');
  assert.equal(at(246164).ui.pressed, 'pong');
  assert.ok(at(251150).ui.buttons.chow);
  assert.equal(at(251183).ui.pressed, 'chow');
  assert.ok(at(253350).ui.buttons.pong);
  const melds = at(248700).observation.seats[2].melds.map((/** @type {any} */ m) => m.type);
  assert.ok(melds.includes('kong'));
});

test('上家胡：第 254567 格推倒、一般過場、第 254759 格結算、第 254884 格起全開看牌', () => {
  assert.equal(at(254540).ui.winSequence.stage, 'winShow');
  assert.equal(at(254580).ui.winSequence.stage, 'winPush');
  assert.equal(at(254650).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(254800).ui.winSequence.stage, 'settlement');
  const reveal = at(255000);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
  const fw = buildScene(at(254650)).items.filter((/** @type {any} */ it) => it.gt?.type === 'fireworks');
  assert.equal(fw.length, 0, '一般的胡不放煙火');
});

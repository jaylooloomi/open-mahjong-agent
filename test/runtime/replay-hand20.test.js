// @ts-check
/**
 * 劇本重播（影片第二十局）：同一桌接著開，資訊面板先是上一局開局的數字、換值、出門風與花牌；
 * 上家打二條可以吃按取消、打六萬你碰（碰鈕先暗）；摸到五筒時提示列有聽，按下聽（換成取消聽）打三筒；上家胡你的五筒。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND20 } from '../../src/core/taiwan/scripts/video-hand20.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND20);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板後面四輪配牌，對家第 152766 格摸第 17 張', () => {
  assert.equal(at(152560).ui.intro.stage, 'info');
  assert.equal(at(152715).ui.intro.dealt, 4);
  assert.equal(at(152765).observation.seats[2].hasDrawnTile, false);
  assert.equal(at(152767).observation.seats[2].hasDrawnTile, true);
});

test('上家打二條提示列有吃（取消）；打六萬第 156802 格按下碰；摸到五筒提示列有聽，第 157575 格按下聽', () => {
  assert.ok(at(154650).ui.buttons.chow);
  assert.ok(at(156750).ui.buttons.pong);
  assert.notEqual(at(156795).ui.pressed, 'pong');
  assert.equal(at(156808).ui.pressed, 'pong');
  assert.ok(at(157540).ui.buttons.ready);
  assert.equal(at(157577).ui.pressed, 'ready');
  assert.ok(at(157700).observation.seats[0].ready);
});

test('上家胡：推倒、過場、第 161390 格結算、第 161470 格起全開看牌', () => {
  assert.equal(at(161300).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(161420).ui.winSequence.stage, 'settlement');
  const reveal = at(161700);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('你放槍：結算面板上你的戰力從 573 數到 564（同第九局一格一格往下減，第 161430 格已到 564、-9）', () => {
  const panel = 161390;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '573');
  assert.equal(rating(panel + 40), String(VIDEO_HAND20.expect.ratingAfter[0]));
});

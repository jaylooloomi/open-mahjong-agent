// @ts-check
/**
 * 劇本重播（影片第十九局）：換桌後先抓位、資訊面板後面配牌；你碰七筒（碰鈕先暗）、三次可以吃都取消、吃四條；
 * 中途按「戰況」；下家打七萬喊聽、上家胡。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND19 } from '../../src/core/taiwan/scripts/video-hand19.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND19);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：抓位、第 141594 格起資訊面板、四輪配牌在面板後面，下家第 141730 格摸第 17 張', () => {
  assert.equal(at(141500).ui.intro.stage, 'seatDraw');
  assert.equal(at(141640).ui.intro.stage, 'info');
  assert.equal(at(141702).ui.intro.dealt, 4);
  assert.equal(at(141729).observation.seats[1].hasDrawnTile, false);
  assert.equal(at(141731).observation.seats[1].hasDrawnTile, true);
});

test('上家打七筒提示列有吃有碰，第 144039 格按下碰；打四條第 149574 格按下吃', () => {
  const pong = at(144000).ui.buttons;
  assert.ok(pong.pong);
  assert.ok(pong.chow);
  assert.notEqual(at(144030).ui.pressed, 'pong');
  assert.equal(at(144045).ui.pressed, 'pong');
  assert.ok(at(146350).ui.buttons.chow);
  assert.ok(at(148500).ui.buttons.chow);
  assert.equal(at(149580).ui.pressed, 'chow');
  assert.ok(at(150260).ui.buttons.chow);
});

test('第 147486 格起戰況面板；上家胡：推倒、過場、第 151945 格結算、第 152078 格起全開看牌', () => {
  assert.ok(at(147560).ui.statusPanel);
  assert.ok(!at(147700).ui.statusPanel);
  assert.equal(at(151850).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(152000).ui.winSequence.stage, 'settlement');
  const reveal = at(152300);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

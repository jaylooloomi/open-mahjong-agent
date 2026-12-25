// @ts-check
/**
 * 劇本重播（影片第十八局）：換桌後先抓位、資訊面板後面配牌；上家兩次打一筒時提示列有吃；
 * 下家打九萬你按胡（胡鈕暗下來）；胡牌之後結算面板與全開看牌之間切換了兩次。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND18 } from '../../src/core/taiwan/scripts/video-hand18.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND18);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：抓位、第 135725 格起資訊面板、四輪配牌在面板後面，你第 135884 格摸第 17 張', () => {
  assert.equal(at(135650).ui.intro.stage, 'seatDraw');
  assert.equal(at(135760).ui.intro.stage, 'info');
  assert.equal(at(135839).ui.intro.dealt, 4);
  assert.equal(at(135883).observation.seats[0].hasDrawnTile, false);
  assert.equal(at(135885).observation.seats[0].hasDrawnTile, true);
});

test('上家打一筒時提示列有吃；下家打九萬時有碰、有胡，第 140054 格按下胡之後胡鈕暗著', () => {
  assert.ok(at(137960).ui.buttons.chow);
  assert.ok(at(139570).ui.buttons.chow);
  const ron = at(140000).ui.buttons;
  assert.ok(ron.win);
  assert.ok(ron.pong);
  assert.notEqual(at(140050).ui.pressed, 'win');
  assert.equal(at(140060).ui.pressed, 'win');
});

test('你胡：推倒、過場、第 140309 格結算、第 140419 格全開看牌；第 140588 格切回結算、第 140713 格又切到全開看牌', () => {
  assert.equal(at(140200).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(140350).ui.winSequence.stage, 'settlement');
  const reveal = at(140500);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
  assert.ok(!reveal.ui.settlement);
  // 切回結算：先交叉淡換，之後整個是結算面板
  const fading = at(140592).ui;
  assert.equal(fading.winSequence.stage, 'reveal');
  assert.ok(fading.settlement.fade > 0 && fading.settlement.fade < 1);
  assert.equal(at(140650).ui.winSequence.stage, 'settlement');
  assert.ok(at(140650).ui.settlement.fade == null);
  // 又切到全開看牌
  assert.ok(at(140716).ui.settlement.fade < 1);
  assert.equal(at(140760).ui.winSequence.stage, 'reveal');
  assert.ok(!at(140760).ui.settlement);
});

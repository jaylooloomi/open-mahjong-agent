// @ts-check
/**
 * 劇本重播（影片第十六局）：資訊面板淡入時是上一局開局的數字、上家出「莊 x2」，第 110356 格換成這一局的；
 * 面板淡掉後骰盤裡三顆六；你當莊第 110467 格摸第 17 張；對家明槓東風；最後流局、全開看牌。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND16 } from '../../src/core/taiwan/scripts/video-hand16.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND16);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：第 110239 格起資訊面板，第 110381 格狀態列換成這一局，第 110437 格四輪配完，你第 110467 格摸第 17 張', () => {
  assert.equal(at(110230).ui.intro.stage, 'empty');
  assert.equal(at(110260).ui.intro.stage, 'info');
  assert.equal(at(110370).ui.intro.status, 'previous');
  assert.equal(at(110385).ui.intro.status, 'current');
  assert.equal(at(110437).ui.intro.dealt, 4);
  assert.equal(at(110466).observation.seats[0].hasDrawnTile, false);
  assert.equal(at(110468).observation.seats[0].hasDrawnTile, true);
});

test('上家兩次打九萬時提示列有吃；上家打六萬時沒有', () => {
  assert.ok(at(111760).ui.buttons.chow);
  assert.ok(at(119420).ui.buttons.chow);
  assert.ok(!at(116100).ui.buttons?.chow);
});

test('聽牌的回合：第 118423、119483 格是吃碰槓聽胡列，第 119993 格起換成補聽／補槓列', () => {
  assert.equal(at(118440).ui.readyStyle, 'ready');
  assert.ok(at(118440).ui.buttons.ready);
  assert.equal(at(119500).ui.readyStyle, 'ready');
  assert.equal(at(120010).ui.readyStyle, 'lateReady');
  assert.equal(at(120960).ui.readyStyle, 'lateReady');
});

test('流局：第 121102 格起桌面變暗、「流局」字樣，第 121209 格起全開看牌', () => {
  assert.equal(at(121101).ui.drawSequence ?? null, null);
  assert.ok(at(121150).ui.drawSequence.age > 0);
  assert.equal(at(121150).observation.seats[2].hand, null, '流局字樣時對家的牌還蓋著');
  const r = at(121300);
  assert.equal(r.ui.winSequence.stage, 'reveal');
  assert.ok(r.ui.revealWall);
});

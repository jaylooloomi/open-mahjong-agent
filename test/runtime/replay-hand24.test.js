// @ts-check
/**
 * 劇本重播（影片第二十四局）：同一桌接著開，資訊面板先閃一次、擲骰後再出來蓋住配牌；
 * 中途按「戰況」；上家打一筒、三萬你按取消；碰八筒（碰鈕先暗）、下家打三筒你取消；對家自摸。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND24 } from '../../src/core/taiwan/scripts/video-hand24.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND24);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板先閃一次，骰盤出現後面板再淡入蓋住四輪配牌，上家第 190082 格摸第 17 張', () => {
  assert.ok(at(189840).ui.intro);
  assert.equal(at(190055).ui.intro.dealt, 4);
  assert.equal(at(190081).observation.seats[3].hasDrawnTile, false);
  assert.equal(at(190083).observation.seats[3].hasDrawnTile, true);
});

test('第 191567 格起戰況面板；上家打一筒有吃（取消）；下家打八筒第 199971 格按下碰；打三筒有碰（取消）', () => {
  assert.ok(at(191600).ui.statusPanel);
  assert.ok(!at(191750).ui.statusPanel);
  assert.ok(at(195280).ui.buttons.chow);
  assert.ok(at(199900).ui.buttons.pong);
  assert.notEqual(at(199969).ui.pressed, 'pong');
  assert.equal(at(199975).ui.pressed, 'pong');
  assert.ok(at(200320).ui.buttons.pong);
});

test('對家自摸：第 200540 格推倒、過場、第 200785 格結算、第 200865 格起全開看牌', () => {
  assert.equal(at(200500).ui.winSequence.stage, 'winShow');
  assert.equal(at(200560).ui.winSequence.stage, 'winPush');
  assert.equal(at(200700).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(200800).ui.winSequence.stage, 'settlement');
  const reveal = at(200900);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('對家自摸：結算面板上你的戰力從 624 跳到 615', () => {
  const panel = 200785;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '624');
  assert.equal(rating(panel + 40), String(VIDEO_HAND24.expect.ratingAfter[0]));
});

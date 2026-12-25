// @ts-check
/**
 * 劇本重播（影片第二十七局）：配桌換了新的一桌，開場抓位，上家當莊；
 * 對家打八筒你碰（碰鈕先暗）；上家打五筒你取消；摸六條可喊聽沒按；上家打七條你吃；上家打二筒你取消，對家胡。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND27 } from '../../src/core/taiwan/scripts/video-hand27.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND27);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：抓位、資訊面板之後四輪配牌，第 216966 格配完，上家第 217035 格摸第 17 張（竹，補一張）', () => {
  assert.ok(at(216900).ui.intro);
  assert.equal(at(216966).ui.intro.dealt, 4);
  assert.equal(at(217034).observation.seats[3].hasDrawnTile, false);
  assert.equal(at(217037).observation.seats[3].hasDrawnTile, true);
});

test('對家打八筒第 218546 格按下碰；上家打五筒有吃（取消）；摸六條有聽；上家打七條第 222445 格按下吃', () => {
  assert.ok(at(218520).ui.buttons.pong);
  assert.notEqual(at(218544).ui.pressed, 'pong');
  assert.equal(at(218550).ui.pressed, 'pong');
  assert.ok(at(220080).ui.buttons.chow);
  assert.ok(at(221650).ui.buttons.ready);
  assert.ok(at(222400).ui.buttons.chow);
  assert.equal(at(222450).ui.pressed, 'chow');
});

test('對家胡：第 223389 格推倒、過場、第 223580 格結算、第 223646 格起全開看牌', () => {
  assert.equal(at(223360).ui.winSequence.stage, 'winShow');
  assert.equal(at(223400).ui.winSequence.stage, 'winPush');
  assert.equal(at(223500).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(223600).ui.winSequence.stage, 'settlement');
  const reveal = at(223700);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('對家胡上家：你沒付錢，結算面板上你的戰力一直是 597', () => {
  const panel = 223580;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '597');
  assert.equal(rating(panel + 40), String(VIDEO_HAND27.expect.ratingAfter[0]));
});

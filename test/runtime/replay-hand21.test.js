// @ts-check
/**
 * 劇本重播（影片第二十一局）：同一桌接著開，資訊面板先是上一局開局的數字、換值、面板淡出時骰子已經停住；
 * 你碰三次（碰鈕先暗）、吃八條（吃鈕先暗，吃完提示列留著、聽鈕亮著）；摸到五筒自摸（自摸鈕先暗）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND21 } from '../../src/core/taiwan/scripts/video-hand21.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND21);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板淡出後骰盤還在，四輪配牌，上家第 162187 格摸第 17 張', () => {
  assert.equal(at(162000).ui.intro.stage, 'info');
  assert.equal(at(162100).ui.intro.stage, 'dice');
  assert.equal(at(162159).ui.intro.dealt, 4);
  assert.equal(at(162186).observation.seats[3].hasDrawnTile, false);
  assert.equal(at(162188).observation.seats[3].hasDrawnTile, true);
});

test('碰九萬第 164660 格按下碰；吃八條第 166738 格按下吃，吃完提示列有聽；摸到五筒第 167474 格按下自摸', () => {
  assert.ok(at(164650).ui.buttons.pong);
  assert.notEqual(at(164650).ui.pressed, 'pong');
  assert.equal(at(164662).ui.pressed, 'pong');
  assert.ok(at(166700).ui.buttons.chow);
  assert.equal(at(166740).ui.pressed, 'chow');
  assert.ok(at(166790).ui.buttons.ready);
  assert.equal(at(166900).observation.seats[0].ready.declared, false, '沒喊聽');
  assert.equal(at(167440).ui.buttons.winLabel, '自摸');
  assert.equal(at(167476).ui.pressed, 'win');
});

test('你自摸：手掌、大字、推倒、過場、第 167792 格結算、第 167969 格起全開看牌', () => {
  assert.equal(at(167500).ui.winSequence.stage, 'winGrab');
  assert.equal(at(167520).ui.winSequence.stage, 'winText');
  assert.equal(at(167600).ui.winSequence.stage, 'winPush');
  assert.equal(at(167700).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(167850).ui.winSequence.stage, 'settlement');
  const reveal = at(168000);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('你自摸：結算面板上你的戰力從 564 數到 594（+30）', () => {
  const panel = 167792;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '564');
  assert.equal(rating(panel + 40), String(VIDEO_HAND21.expect.ratingAfter[0]));
});

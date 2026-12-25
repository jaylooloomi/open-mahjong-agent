// @ts-check
/**
 * 劇本重播（影片第二十九局）：同一桌你連莊，資訊面板第 229912 格換數字、狀態列第 229974 格才換；
 * 上家打九條你吃（吃鈕先暗）；下家打白板喊聽；下家自摸碰碰胡，煙火過場。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND29 } from '../../src/core/taiwan/scripts/video-hand29.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND29);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板第 229912 格換成這一局的數字，四輪配牌第 230030 格配完，你第 230060 格摸第 17 張', () => {
  assert.ok(at(229930).ui.intro);
  assert.equal(at(230030).ui.intro.dealt, 4);
  assert.equal(at(230059).observation.seats[0].hasDrawnTile, false);
  assert.equal(at(230062).observation.seats[0].hasDrawnTile, true);
});

test('上家打九條第 231676 格按下吃；上家打七筒、五筒有吃（取消）；下家打白板之後聽', () => {
  assert.ok(at(231620).ui.buttons.chow);
  assert.notEqual(at(231674).ui.pressed, 'chow');
  assert.equal(at(231680).ui.pressed, 'chow');
  assert.ok(at(234660).ui.buttons.chow);
  assert.ok(at(235300).ui.buttons.chow);
  assert.equal(at(236150).observation.seats[1].ready.declared, false);
  assert.equal(at(236300).observation.seats[1].ready.declared, true);
});

test('下家自摸：第 238316 格推倒、煙火過場、第 238517 格結算、第 238649 格起全開看牌', () => {
  assert.equal(at(238290).ui.winSequence.stage, 'winShow');
  assert.equal(at(238340).ui.winSequence.stage, 'winPush');
  assert.equal(at(238450).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(238600).ui.winSequence.stage, 'settlement');
  const reveal = at(238800);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
  const fw = buildScene(at(238450)).items.filter((/** @type {any} */ it) => it.gt?.type === 'fireworks');
  assert.equal(fw.length, 1, '碰碰胡用煙火版的過場');
});

test('下家自摸：結算面板上你的戰力從 627 數到 618', () => {
  const panel = 238517;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '627');
  assert.equal(rating(panel + 80), String(VIDEO_HAND29.expect.ratingAfter[0]));
});

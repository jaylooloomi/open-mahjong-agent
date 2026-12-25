// @ts-check
/**
 * 劇本重播（影片第二十二局）：同一桌接著開，資訊面板蓋住整段配牌，面板淡出時補花理牌；
 * 上家打一條你按取消；碰一萬（碰鈕先暗）、摸到第四張一萬補槓（槓鈕先暗）；摸到夏補六萬喊聽（聽鈕先暗）；
 * 對家打七條你的提示列有胡，上家截胡。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND22 } from '../../src/core/taiwan/scripts/video-hand22.js';
import { buildScene } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND22);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：資訊面板蓋住四輪配牌，第 168586 格面板淡完、你摸第 17 張', () => {
  assert.equal(at(168400).ui.intro.stage, 'info');
  assert.equal(at(168520).ui.intro.dealt, 1);
  assert.equal(at(168560).ui.intro.dealt, 4);
  assert.equal(at(168585).observation.seats[0].hasDrawnTile, false);
  assert.equal(at(168587).observation.seats[0].hasDrawnTile, true);
});

test('上家打一條有吃；碰一萬第 172195 格按下碰；補槓第 175278 格按下槓；喊聽第 177060 格按下聽', () => {
  assert.ok(at(170600).ui.buttons.chow);
  assert.ok(at(172190).ui.buttons.pong);
  assert.notEqual(at(172190).ui.pressed, 'pong');
  assert.equal(at(172197).ui.pressed, 'pong');
  assert.ok(at(175275).ui.buttons.kong);
  assert.equal(at(175280).ui.pressed, 'kong');
  assert.ok(at(177050).ui.buttons.ready);
  assert.equal(at(177062).ui.pressed, 'ready');
  assert.equal(at(177110).observation.seats[0].ready.declared, true);
});

test('對家打七條：你的提示列有胡，第 178746 格上家截胡；推倒、過場、第 178980 格結算、第 179104 格起全開看牌', () => {
  assert.ok(at(178700).ui.buttons.win);
  assert.equal(at(178750).ui.winSequence.stage, 'winShow');
  assert.equal(at(178800).ui.winSequence.stage, 'winPush');
  assert.equal(at(178830).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(179000).ui.winSequence.stage, 'settlement');
  const reveal = at(179110);
  assert.equal(reveal.ui.winSequence.stage, 'reveal');
  assert.ok(reveal.ui.revealWall);
});

test('上家胡：結算面板上你的戰力 594 沒變', () => {
  const panel = 178980;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '594');
  assert.equal(rating(panel + 40), String(VIDEO_HAND22.expect.ratingAfter[0]));
});

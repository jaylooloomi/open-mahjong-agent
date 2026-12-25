// @ts-check
/**
 * 劇本重播（影片第七局）：開場骰盤比玩家資訊面板早出來，牌牆先露 2 墩；面板「莊」還標在上一局的莊家；
 * 理好牌之後、莊家摸第 17 張之前按「戰況」打開四家資料面板；上家的貼圖遇到你的提示列只剩半透明殘影；
 * 你放槍，戰力數到 -9；全開看牌照影片逐張抄錄的牌牆。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND7 } from '../../src/core/taiwan/scripts/video-hand7.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { wallStacksShown } from '../../src/view/intro-scenes.js';
import { replayCues } from '../../src/audio/cues.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND7);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));
const truth = (/** @type {number} */ k) => groundTruth(buildScene(at(k)));

test('開場：第 36243 格骰盤出現、第 36244 格牌牆先露 2 墩、第 36248 格起每 3 格多 2 墩；面板第 36251–36293 格，「莊」標在上一局的莊家對家', () => {
  assert.equal(truth(36242).filter((g) => g.type === 'diceTray').length, 0);
  assert.equal(truth(36243).filter((g) => g.type === 'diceTray').length, 1);
  assert.deepEqual([36243, 36244, 36247, 36248, 36251, 36254, 36269].map((k) => wallStacksShown(at(k).ui)), [0, 2, 2, 4, 6, 8, 18]);
  assert.equal(at(36250).ui.intro.stage, 'empty');
  assert.equal(at(36251).ui.intro.stage, 'info');
  assert.ok(truth(36270).some((g) => g.type === 'infoPanel'));
  assert.equal(at(36293).ui.intro.stage, 'dice');
  assert.equal(at(36298).ui.intro.status, 'previous');
  assert.equal(at(36299).ui.intro.status, 'current');
  assert.equal(at(36300).ui.intro.dealt, 1);
  assert.equal(at(36355).ui.intro.dealt, 4);
});

test('理好牌之後、莊家摸牌之前按「戰況」：第 36593–36889 格四家資料面板（門風、上家的竹菊、下家的冬、你的夏）', () => {
  assert.equal(at(36592).ui.statusPanel, undefined);
  assert.ok(at(36593).ui.statusPanel.alpha > 0);
  assert.equal(at(36605).ui.statusPanel.alpha, 1);
  assert.ok(at(36889).ui.statusPanel.alpha > 0);
  assert.equal(at(36890).ui.statusPanel, undefined);
  const gt = truth(36700);
  assert.deepEqual(gt.filter((g) => g.area === 'statusFlower').map((g) => g.label).length, 4);
  assert.equal(at(37130).ui.stage, 'intro', '莊家第 37131 格才摸第 17 張');
});

test('上家的貼圖：遇到你的提示列（第 38716 格）只剩半透明殘影，你摸牌之後整組淡入；每次新傳的那組才出聲', () => {
  assert.deepEqual(at(37200).ui.stickers.kinds, ['feed', 'god', 'come']);
  assert.equal(at(38730).ui.stickers.ghost, true);
  assert.equal(at(38900).ui.stickers.ghost, undefined);
  const sounds = replayCues(model).filter((c) => c.sound === 'sticker').map((c) => Math.round(c.at * FPS));
  assert.equal(sounds.length, 10);
});

test('你放槍：結算面板上你的戰力從 558 數到 549（-9）；全開看牌之後到第 44872 格為止', () => {
  const panel = 44389;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((it) => it.type === 'text').map((it) => /** @type {any} */ (it))
    .find((it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '558');
  assert.equal(rating(panel + 35), String(VIDEO_HAND7.expect.ratingAfter[0]));
  assert.ok(at(44440).ui.revealWall, '第 44430 格起全開看牌');
  assert.equal(model.end, 751.486);
});

test('選吃法：第 39409 格按吃，第 39412 格三個吃法框取代圓鈕（被吃的三萬暗灰），第 39443 格點一二三那框先暗、5 格後三框都暗，第 39504 格吃進來', () => {
  assert.equal(at(39411).ui.promptMode, 'main');
  assert.equal(at(39411).ui.pressed, 'chow');
  const open = at(39412).ui;
  assert.equal(open.promptMode, 'variants');
  assert.deepEqual(open.variants.map((v) => v.kinds.length), [3, 3, 3]);
  assert.equal(open.variantChosen, undefined);
  const gt = truth(39430);
  const boxes = gt.filter((g) => g.type === 'button' && g.area === 'variants');
  assert.deepEqual(boxes.map((g) => g.bounds.map(Math.round)), [[235, 452, 181, 76], [485, 452, 181, 76], [735, 452, 181, 76]]);
  assert.deepEqual(gt.filter((g) => g.type === 'button' && g.area === 'actionBar').map((g) => g.label), ['取消']);
  assert.deepEqual(at(39443).ui.variantChosen?.index, 0);
  assert.equal(at(39503).ui.promptMode, 'variants');
  assert.notEqual(at(39504).ui.promptMode, 'variants');
});

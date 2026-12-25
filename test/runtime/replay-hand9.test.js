// @ts-check
/**
 * 劇本重播（影片第九局）：又換了一桌，三家換成第 2 桌對手的人物；開場抓位；牌局中途兩次打開戰況面板；
 * 你吃上家的二條、兩次按取消；上家自摸跟別家胡同一套（綠圈與「自摸」字、攤牌、推倒、過場、結算、全開看牌）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND9 } from '../../src/core/taiwan/scripts/video-hand9.js';
import { OPPONENT_TABLES } from '../../src/core/opponents.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND9);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));
const truth = (/** @type {number} */ k) => groundTruth(buildScene(at(k)));

test('又換了一桌：三家的人物、衣服換成第 2 桌對手', () => {
  const looks = at(53000).ui.looks;
  assert.equal(looks[0], null);
  assert.deepEqual(looks.slice(1).map((l) => l.avatar), OPPONENT_TABLES[1].map((o) => o.avatar));
  assert.deepEqual(looks.slice(1).map((l) => l.outfit), OPPONENT_TABLES[1].map((o) => o.outfit));
});

test('開場同第一局先抓位：玩家資訊面板第 52728 格起，第 52842 格四輪配完，對家第 52875 格摸第 17 張', () => {
  assert.equal(at(52600).ui.intro.stage, 'seatDraw');
  assert.equal(at(52760).ui.intro.stage, 'info');
  assert.equal(at(52842).ui.intro.dealt, 4);
  assert.equal(at(52874).observation.seats[2].hasDrawnTile, false);
  assert.equal(at(52876).observation.seats[2].hasDrawnTile, true);
  assert.equal(at(52876).observation.seats[2].concealedCount, 17);
});

test('戰況面板：第 53281 格起淡入、第 53463 格收完；第 53573 格再打開到第 53744 格', () => {
  assert.equal(at(53280).ui.statusPanel ?? null, null);
  assert.equal(at(53300).ui.statusPanel.alpha, 1);
  assert.equal(at(53464).ui.statusPanel ?? null, null);
  assert.equal(at(53600).ui.statusPanel.alpha, 1);
  assert.equal(at(53745).ui.statusPanel ?? null, null);
});

test('你吃二條：第 53177 格按下吃（鈕暗下來），第 53189 格吃；上家打四萬時「取消」先暗幾格、第 54442 格收起往右滑出', () => {
  assert.equal(at(53177).ui.pressed, 'chow');
  assert.equal(at(54437).ui.pressed, 'cancel');
  assert.equal(at(54443).ui.pressed ?? null, null, '收起之後提示列往右滑出');
  assert.ok(at(54443).ui.promptOffset > 0);
  assert.equal(at(54450).ui.promptMode, 'none');
});

test('上家自摸：第 56082 格起綠圈與「自摸」字（三家還蓋著），第 56133 格四家攤牌，之後推倒、過場、結算、全開看牌', () => {
  assert.equal(at(56081).ui.winSequence ?? null, null);
  const show = at(56110);
  assert.equal(show.ui.winSequence.kind, 'ron');
  assert.equal(show.ui.winSequence.stage, 'winShow');
  assert.ok(truth(56110).some((g) => g.type === 'winText' && g.label === '自摸'));
  assert.equal(at(56131).observation.seats[2].hand, null, '攤牌前對家的手牌還是背面');
  assert.equal(at(56134).observation.seats[2].hand?.length, 16, '第 56133 格起四家攤牌');
  assert.equal(at(56190).ui.winSequence.stage, 'winPush');
  assert.equal(at(56228).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(56378).ui.winSequence.stage, 'settlement');
  assert.equal(at(56701).ui.winSequence.stage, 'reveal');
});

test('別家自摸你也付錢：結算面板上你的戰力同放槍一樣從 540 數到 531（-9，第 56377–56407 格）', () => {
  const panel = 56377;
  const rating = (/** @type {number} */ k) => buildScene(at(k)).items.filter((/** @type {any} */ it) => it.type === 'text')
    .find((/** @type {any} */ it) => Math.abs(it.y - 513) < 0.5 && /^\d{3}$/.test(it.text))?.text;
  assert.equal(rating(panel + 1), '540');
  assert.equal(rating(panel + 3), '539');
  assert.equal(rating(panel + 40), String(VIDEO_HAND9.expect.ratingAfter[0]));
});

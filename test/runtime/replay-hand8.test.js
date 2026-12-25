// @ts-check
/**
 * 劇本重播（影片第八局）：配桌換了一桌，三家換成第 1 桌對手的人物；開場抓位；你喊聽之後聽鈕換成「取消聽」；
 * 下家自摸跟別家胡同一套：倒數消失那一格起贏家位置繞綠圈、出「自摸」字，約 0.95 秒後四家一起攤牌，接著推倒、過場、結算。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND8 } from '../../src/core/taiwan/scripts/video-hand8.js';
import { OPPONENT_TABLES } from '../../src/core/opponents.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND8);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));
const truth = (/** @type {number} */ k) => groundTruth(buildScene(at(k)));

test('新的一桌：三家的人物、衣服、地區換成第 1 桌對手，你的座位維持預設', () => {
  const looks = at(46000).ui.looks;
  assert.equal(looks[0], null);
  assert.deepEqual(looks.slice(1).map((l) => l.avatar), OPPONENT_TABLES[0].map((o) => o.avatar));
  assert.deepEqual(looks.slice(1).map((l) => l.outfit), OPPONENT_TABLES[0].map((o) => o.outfit));
});

test('開場同第一局先抓位：配牌完成前是抓位、玩家資訊面板，第 45816 格補花理牌', () => {
  assert.equal(at(45600).ui.intro.stage, 'seatDraw');
  assert.equal(at(45740).ui.intro.stage, 'info');
  assert.equal(at(45798).ui.intro.dealt, 4);
});

test('喊聽：第 49761 格按下聽（鈕暗下來），第 49766 格換成「取消聽」又亮起來，到打出東風', () => {
  assert.equal(at(49760).ui.pressed ?? null, null);
  assert.equal(at(49761).ui.pressed, 'ready');
  assert.equal(at(49765).ui.readyToggle ?? false, false);
  assert.equal(at(49766).ui.readyToggle, true);
  assert.equal(at(49766).ui.pressed, null);
  const texts = buildScene(at(49790)).items.filter((/** @type {any} */ i) => i.type === 'text').map((/** @type {any} */ i) => i.text);
  assert.ok(texts.includes('取消') && texts.includes('聽'));
  // 換字那一格起，打了不能聽的牌都暗下來，只剩東風亮著
  assert.equal(at(49765).ui.selectableTiles.length > 1, true);
  assert.equal(at(49766).ui.selectableTiles.length, 1);
});

test('下家自摸：第 51215 格起綠圈與「自摸」字（四家還蓋著），第 51272 格四家攤牌，之後推倒、過場、結算、全開看牌', () => {
  assert.equal(at(51214).ui.winSequence ?? null, null);
  const show = at(51250);
  assert.equal(show.ui.winSequence.kind, 'ron');
  assert.equal(show.ui.winSequence.stage, 'winShow');
  assert.ok(truth(51250).some((g) => g.type === 'winText' && g.label === '自摸'));
  assert.equal(at(51270).observation.seats[2].hand, null, '攤牌前對家的手牌還是背面');
  assert.equal(at(51273).observation.seats[2].hand?.length, 16, '第 51272 格起四家攤牌');
  assert.equal(at(51326).ui.winSequence.stage, 'winPush');
  assert.equal(at(51366).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(51514).ui.winSequence.stage, 'settlement');
  assert.equal(at(51634).ui.winSequence.stage, 'reveal');
});

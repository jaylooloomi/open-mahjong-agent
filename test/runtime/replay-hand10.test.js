// @ts-check
/**
 * 劇本重播（影片第十局）：又換一桌（第 3 桌對手），開場抓位，兩次戰況面板，你碰四萬後喊聽；
 * 最後一張打出去沒人要：第 68654 格桌面變暗出「流局」字樣（四家的牌還蓋著），第 68858 格起全開看牌。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND10 } from '../../src/core/taiwan/scripts/video-hand10.js';
import { OPPONENT_TABLES } from '../../src/core/opponents.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { kindOf, labelOf } from '../../src/core/tiles.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND10);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));
const truth = (/** @type {number} */ k) => groundTruth(buildScene(at(k)));

test('第 3 桌對手的人物；開場抓位、資訊面板，第 57723 格下家摸第 17 張', () => {
  const looks = at(58000).ui.looks;
  assert.deepEqual(looks.slice(1).map((/** @type {any} */ l) => l.avatar), OPPONENT_TABLES[2].map((o) => o.avatar));
  assert.equal(at(57500).ui.intro.stage, 'seatDraw');
  assert.equal(at(57620).ui.intro.stage, 'info');
  assert.equal(at(57722).observation.seats[1].hasDrawnTile, false);
  assert.equal(at(57724).observation.seats[1].hasDrawnTile, true);
});

test('戰況面板兩次：第 58242–58391 格、第 62457–62532 格', () => {
  assert.equal(at(58241).ui.statusPanel ?? null, null);
  assert.equal(at(58300).ui.statusPanel.alpha, 1);
  assert.equal(at(58392).ui.statusPanel ?? null, null);
  assert.equal(at(62490).ui.statusPanel.alpha, 1);
});

test('碰四萬（第 64111 格按下）、喊聽（第 64225 格按下、第 64234 格換「取消聽」）', () => {
  assert.equal(at(64111).ui.pressed, 'pong');
  assert.equal(at(64225).ui.pressed, 'ready');
  assert.equal(at(64234).ui.readyToggle, true);
});

test('流局：第 68654 格起桌面變暗、「流局」字樣，別家的牌還蓋著；第 68858 格起全開看牌，你聽的五、八筒是金底', () => {
  assert.equal(at(68653).ui.drawSequence ?? null, null);
  const d = at(68700);
  assert.ok(d.ui.drawSequence.age > 0);
  assert.equal(d.observation.seats[2].hand, null, '流局字樣時對家的牌還蓋著');
  assert.ok(truth(68700).some((g) => g.type === 'draw' && g.label === '流局'));
  assert.equal(at(68857).ui.winSequence ?? null, null);
  const r = at(68900);
  assert.equal(r.ui.winSequence.stage, 'reveal');
  assert.ok(r.ui.revealWall);
  const items = buildScene(r).items;
  const gold = items.filter((/** @type {any} */ i) => i.type === 'tile' && Object.keys(i).some((k) => /gold/i.test(k)))
    .map((/** @type {any} */ i) => labelOf(kindOf(i.tileId)));
  assert.ok(gold.length > 0 && gold.every((g) => g === '5p' || g === '8p'), '只有五、八筒是金底');
  assert.equal(model.end, 1162.047);
});

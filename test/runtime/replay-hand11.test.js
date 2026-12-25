// @ts-check
/**
 * 劇本重播（影片第十一局）：第十局流局後下家連莊；開場資訊面板第 69606 格出門風標籤；你碰九筒、九條，
 * 摸到第四張九條時只有九條亮著（其他手牌變暗）、加槓那一格剩餘張數先少 1、補到七條再少 1；最後你自摸（手掌拍下、「自摸」大字）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND11 } from '../../src/core/taiwan/scripts/video-hand11.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND11);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：第 69462 格起資訊面板（莊標在下家），第 69661 格四輪配完，下家第 69686 格摸第 17 張', () => {
  assert.equal(at(69420).ui.intro.stage, 'empty');
  assert.equal(at(69470).ui.intro.stage, 'info');
  assert.equal(at(69661).ui.intro.dealt, 4);
  assert.equal(at(69685).observation.seats[1].hasDrawnTile, false);
  assert.equal(at(69687).observation.seats[1].hasDrawnTile, true);
});

test('你碰九筒、九條：第 72070、72409 格按下碰', () => {
  assert.equal(at(72071).ui.pressed, 'pong');
  assert.equal(at(72410).ui.pressed, 'pong');
});

test('摸到第四張九條：槓聽胡列只有九條亮著；第 73896 格按下槓，第 73902 格剩餘 35、第 73908 格補到七條剩 34', () => {
  const f = at(73800);
  assert.equal(f.ui.buttons.kong, true);
  assert.deepEqual(f.ui.selectableTiles.map((/** @type {number} */ id) => kindOf(id)), [kindFromLabel('9s')]);
  assert.equal(at(73897).ui.pressed, 'kong');
  assert.equal(at(73903).observation.wall.drawable, 35);
  assert.equal(at(73909).observation.wall.drawable, 34);
  // 槓完補到七條：聽亮藍的列，手牌照樣都能打
  assert.ok(at(73990).ui.selectableTiles.length > 1);
});

test('你自摸：第 76082 格起手掌拍下，第 76113 格「自摸」大字，之後推倒、過場、結算、全開看牌', () => {
  assert.equal(at(76081).ui.winSequence ?? null, null);
  assert.equal(at(76090).ui.winSequence.stage, 'winGrab');
  assert.equal(at(76115).ui.winSequence.stage, 'winText');
  assert.equal(at(76190).ui.winSequence.stage, 'winPush');
  assert.equal(at(76227).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(76384).ui.winSequence.stage, 'settlement');
  assert.equal(at(76617).ui.winSequence.stage, 'reveal');
});

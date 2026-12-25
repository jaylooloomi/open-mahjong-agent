// @ts-check
/**
 * 劇本重播（影片第十七局）：沒有資訊面板，空桌之後骰盤、牌牆、擲骰（五、一、一）；你連莊第 122149 格摸第 17 張；
 * 上家傳了十四組貼圖；對家補花自摸，煙火過場「槓上開花」，之後全開看牌。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND17 } from '../../src/core/taiwan/scripts/video-hand17.js';

const FPS = 59.711;
const model = new ReplayModel(VIDEO_HAND17);
/** 影片第 k 格（那一格開始那一刻的狀態，同比對頁） */
const at = (/** @type {number} */ k) => /** @type {any} */ (model.frameAt(k / FPS + 1e-6));

test('開場：第 122005 格以前空桌（沒有資訊面板），之後擲骰；第 122061 格狀態列換成這一局，你第 122149 格摸第 17 張', () => {
  assert.equal(at(121900).ui.intro.stage, 'empty');
  assert.equal(at(122030).ui.intro.stage, 'dice');
  assert.equal(at(122050).ui.intro.status, 'previous');
  assert.equal(at(122065).ui.intro.status, 'current');
  assert.equal(at(122118).ui.intro.dealt, 4);
  assert.equal(at(122148).observation.seats[0].hasDrawnTile, false);
  assert.equal(at(122150).observation.seats[0].hasDrawnTile, true);
});

test('下家打紅中、一萬時提示列有碰；聽牌的回合先是吃碰槓聽胡列、再是補聽／補槓列，第 128841 格又是吃碰槓聽胡列', () => {
  assert.ok(at(123300).ui.buttons.pong);
  assert.ok(at(124080).ui.buttons.pong);
  assert.equal(at(124750).ui.readyStyle, 'ready');
  assert.equal(at(126560).ui.readyStyle, 'lateReady');
  assert.equal(at(128860).ui.readyStyle, 'ready');
});

test('對家自摸：第 134292 格四家攤牌，推倒之後是煙火過場，第 134540 格結算、第 134620 格起全開看牌', () => {
  assert.equal(at(134390).ui.winSequence.stage, 'winCutIn');
  assert.equal(at(134560).ui.winSequence.stage, 'settlement');
  const r = at(134700);
  assert.equal(r.ui.winSequence.stage, 'reveal');
  assert.ok(r.ui.revealWall);
});

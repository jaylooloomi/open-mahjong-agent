// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { buildScene } from '../../src/view/scene.js';
import { DRAW_LAYOUT } from '../../src/view/win-scenes.js';

const model = new ReplayModel(VIDEO_HAND1);
/** @param {number|null} age */
const sceneWith = (age) => {
  const frame = model.frameAt(60);
  return buildScene({ ...frame, ui: { ...frame.ui, drawSequence: age == null ? null : { age } } });
};

test('流局：桌面變暗、浪花與金色「流局」大字在量到的位置，左上三顆看牌鈕', () => {
  const items = sceneWith(1.5).items;
  const word = items.find((i) => i.type === 'text' && i.text === '流局');
  assert.ok(word);
  assert.equal(word.x, DRAW_LAYOUT.cx);
  assert.equal(word.y, DRAW_LAYOUT.cy);
  assert.equal(word.alpha ?? 1, 1);
  assert.ok(items.some((i) => i.gt?.area === 'draw' && i.gt.type === 'draw'));
  assert.deepEqual(items.filter((i) => i.gt?.area === 'draw' && i.gt.type === 'button').map((i) => i.gt.label), ['清單看牌', '牌桌看牌', '全開看牌']);
});

test('流局字樣 0.15 秒內淡入；沒有流局時不畫', () => {
  const early = sceneWith(0.05).items.find((i) => i.type === 'text' && i.text === '流局');
  assert.ok(early && (early.alpha ?? 1) < 0.5);
  assert.equal(sceneWith(null).items.some((i) => i.gt?.area === 'draw'), false);
});

test('一般牌局第二局起的擲骰開場：沒有劇本時用 ui.introSpec 的時間畫骰盤', () => {
  const frame = model.frameAt(60);
  const spec = { kind: 'dice', trayAt: -1.9, trayOut: -0.9, trayGone: -0.7, infoIn: -2, infoGone: -1.5, roll: null };
  const ui = { ...frame.ui, replay: undefined, introSpec: spec, intro: { kind: 'dice', stage: 'dice', rel: -1.2, dealt: 0, counter: null, status: 'current' } };
  const items = buildScene({ ...frame, ui }).items;
  assert.ok(items.some((i) => i.gt?.type === 'diceTray'));
  const late = buildScene({ ...frame, ui: { ...ui, intro: { ...ui.intro, rel: -0.5 } } }).items;
  assert.equal(late.some((i) => i.gt?.type === 'diceTray'), false);
});

test('一般牌局的抓位：沒有劇本時照 ui.seatDrawSpec 換座位、標所在地，換位那一格之後照牌局的座位', async () => {
  const { seatDrawSeats, seatDrawPins, INTRO } = await import('../../src/view/intro-scenes.js');
  const spec = { seats: { top: 3, left: 1, right: 2 }, pins: { top: { text: '甲市', icon: true }, right: { text: '乙市', icon: true }, left: { text: '丙市', icon: true } } };
  const ui = { seatDrawSpec: spec, intro: { kind: 'seatDraw', stage: 'seatDraw', rel: -3, dealt: 0, counter: null } };
  const seats = seatDrawSeats(ui);
  assert.ok(seats);
  assert.deepEqual(Object.values(seats).sort(), [1, 2, 3]);
  assert.deepEqual((seatDrawPins(ui) ?? []).map((p) => p.text).sort(), ['丙市', '乙市', '甲市']);
  const after = { ...ui, intro: { ...ui.intro, rel: INTRO.swapAt + 0.01 } };
  assert.equal(seatDrawSeats(after), null);
  assert.equal(seatDrawPins(after), null);
});

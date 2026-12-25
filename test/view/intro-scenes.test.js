// @ts-check
/**
 * 開場畫面（第一局 15.6–20.6 秒）：抓位、玩家資訊、配牌，每一段畫出來的東西、位置與數字都對得上影片。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { INTRO } from '../../src/view/intro-scenes.js';
import * as L from '../../src/view/layout.js';

const model = new ReplayModel(VIDEO_HAND1);
const truthAt = (/** @type {number} */ t) => groundTruth(buildScene(model.frameAt(t)));
/** @param {number} t @param {string} type */
const ofType = (t, type) => truthAt(t).filter((g) => g.type === type);

test('抓位一開始：只有骰盤，桌邊還沒有人、頂列沒有剩餘張數與按鈕', () => {
  const g = truthAt(15.7);
  assert.deepEqual(g.filter((x) => x.type === 'diceTray').map((x) => x.bounds), [[423, 287, 305, 158]]);
  assert.equal(g.filter((x) => x.type === 'avatar').length, 0);
  assert.equal(g.filter((x) => x.type === 'counter').length, 0);
  assert.deepEqual(g.filter((x) => x.type === 'button' && x.area === 'topBar').map((x) => x.label), []);
  assert.equal(g.filter((x) => x.type === 'tile' && x.area === 'hand').length, 0, '還沒配牌');
});

test('抓位：骰子停在 5、4、6，東南西北擺在骰盤四周，上方與右方有所在地標籤', () => {
  const g = truthAt(17.2);
  assert.deepEqual(g.filter((x) => x.type === 'die').map((x) => [x.label, x.bounds[0] + 23, x.bounds[1] + 23]), [['5', 476, 343], ['4', 632, 296], ['6', 588, 369]]);
  const winds = g.filter((x) => x.type === 'tile' && x.area === 'seatDraw');
  assert.deepEqual(winds.map((x) => x.label).sort(), ['E', 'N', 'S', 'W']);
  const at = Object.fromEntries(winds.map((x) => [x.label, x.bounds.slice(0, 2)]));
  assert.deepEqual(at, { E: [548, 402], S: [705, 312], W: [548, 222], N: [390, 312] });
  assert.deepEqual(g.filter((x) => x.type === 'pin').map((x) => x.label).sort(), ['新北市', '海外地區']);
  assert.ok(g.filter((x) => x.type === 'avatar').length >= 3, '三家人物已經出來');
});

test('抓位的風牌依序飛走（東 17.45、南 17.65、西 17.85、北 18.05 起飛），18.1 秒骰子收起', () => {
  const seatDrawTiles = (/** @type {number} */ t) => truthAt(t).filter((x) => x.type === 'tile' && x.area === 'seatDraw');
  const labels = (/** @type {number} */ t) => seatDrawTiles(t).map((x) => x.label).sort();
  assert.deepEqual(labels(17.3), ['E', 'N', 'S', 'W']);
  assert.deepEqual(labels(17.7), ['N', 'S', 'W']);
  assert.deepEqual(labels(18.1), ['N']);
  assert.deepEqual(labels(18.25), []);
  assert.equal(ofType(18.1, 'die').length, 0);
  // 逐格量的位置：東 17.55 秒下移約 152、南 17.75 秒右移約 290、西 17.95 秒上移約 149、北 18.1 秒左移約 177
  const at = (/** @type {number} */ t, /** @type {string} */ label) => seatDrawTiles(t).find((x) => x.label === label)?.bounds ?? [];
  const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ what) => assert.ok(Math.abs(a - b) <= 12, `${what}: ${a} vs ${b}`);
  near(at(17.55, 'E')[1] - 402, 152, '東');
  near(at(17.75, 'S')[0] - 705, 290, '南');
  near(222 - at(17.95, 'W')[1], 149, '西');
  near(390 - at(18.1, 'N')[0], 177, '北');
});

test('玩家資訊：四列依序對家、上家、下家、自己；19.05 秒起出現門風與莊家標籤', () => {
  const at18 = truthAt(18.5);
  assert.equal(at18.filter((x) => x.type === 'infoPanel').length, 1);
  const rows = at18.filter((x) => x.type === 'infoRow');
  assert.deepEqual(rows.map((x) => [x.label, x.seat, x.bounds[1]]), [['芸芸', 2, 38], ['志豪', 3, 189], ['小凱', 1, 340], ['阿明', 0, 490]]);
  assert.ok(rows.every((x) => x.bounds[0] === INTRO.info.x && x.bounds[2] === INTRO.info.w && x.bounds[3] === INTRO.info.h));
  assert.equal(at18.filter((x) => x.type === 'windTag').length, 0, '標籤還沒出來');
  assert.equal(at18.filter((x) => x.type === 'diceTray').length, 0, '抓位收掉了');

  const at19 = truthAt(19.2);
  const tags = Object.fromEntries(at19.filter((x) => x.type === 'windTag').map((x) => [x.seat, x.label]));
  assert.deepEqual(tags, { 0: '門風西', 1: '門風北', 2: '門風東', 3: '門風南' });
  assert.deepEqual(at19.filter((x) => x.type === 'dealerTag').map((x) => x.seat), [1]);
});

test('玩家資訊 19.75 秒收掉；20.1 秒剩餘張數滑下來，頂列按鈕要到 20.5 秒才出現', () => {
  assert.equal(ofType(19.8, 'infoPanel').length, 0);
  assert.equal(ofType(19.8, 'counter').length, 0);
  assert.deepEqual(ofType(20.1, 'counter').map((x) => x.label), ['64']);
  assert.deepEqual(ofType(20.1, 'button').filter((x) => x.area === 'topBar').map((x) => x.label), []);
  assert.deepEqual(ofType(20.6, 'button').filter((x) => x.area === 'topBar').map((x) => x.label), ['代打', '戰況', '設定']);
});

test('配牌時四家都從自己的左手端排起：你從最左邊、對家從畫面右端、下家從近端、上家從遠端', () => {
  const rack = (/** @type {number} */ t, /** @type {number} */ seat) => truthAt(t).filter((x) => x.type === 'tile' && x.area === 'rack' && x.seat === seat);
  const close = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ what) => assert.ok(Math.abs(a - b) < 0.6, `${what}: ${a} vs ${b}`);
  const hand = truthAt(19.8).filter((x) => x.type === 'tile' && x.area === 'hand');
  assert.deepEqual(hand.map((x) => x.bounds[0]), Array.from({ length: 12 }, (_, i) => L.handSlotX(i)));
  const top = rack(19.8, 2);
  assert.equal(top.length, 12);
  close(Math.max(...top.map((x) => x.bounds[0] + x.bounds[2])), Math.max(...rack(20.1, 2).map((x) => x.bounds[0] + x.bounds[2])), '對家右端');
  close(Math.max(...rack(19.8, 1).map((x) => x.bounds[1] + x.bounds[3])), Math.max(...rack(20.1, 1).map((x) => x.bounds[1] + x.bounds[3])), '下家近端');
  close(Math.min(...rack(19.8, 3).map((x) => x.bounds[1])), Math.min(...rack(20.1, 3).map((x) => x.bounds[1])), '上家遠端');
  assert.ok(Math.min(...rack(19.8, 1).map((x) => x.bounds[1])) > Math.min(...rack(20.1, 1).map((x) => x.bounds[1])) + 20, '下家遠端還空著');
});

test('18.067 秒人物換到牌局座位、骰子收起；18.083 秒起四邊牌牆從第 17 墩往外長，每 0.1 秒 2 墩', () => {
  const avatarAt = (/** @type {number} */ t) => Object.fromEntries(ofType(t, 'avatar').map((x) => [x.index, x.seat]));
  assert.deepEqual(avatarAt(18.05), { 1: 1, 2: 3, 3: 2 }, '抓位時的位置');
  assert.deepEqual(avatarAt(18.08), { 1: 1, 2: 2, 3: 3 }, '牌局的座位');
  assert.deepEqual(ofType(18.05, 'pin').map((x) => x.label).sort(), ['新北市', '海外地區']);
  assert.deepEqual(ofType(18.08, 'pin').map((x) => [x.label, x.seat]), [['新北市', 1]]);
  assert.equal(ofType(18.05, 'die').length, 3);
  assert.equal(ofType(18.08, 'die').length, 0);
  const walls = (/** @type {number} */ t) => ofType(t, 'wall');
  assert.equal(walls(18.08).length, 0);
  const at = (/** @type {number} */ t) => [0, 1, 2, 3].map((seat) => walls(t).filter((x) => x.seat === seat).map((x) => x.index).sort((a, b) => a - b));
  assert.deepEqual(at(18.1), [[16, 17], [16, 17], [16, 17], [16, 17]]);
  assert.deepEqual(at(18.2), [[14, 15, 16, 17], [14, 15, 16, 17], [14, 15, 16, 17], [14, 15, 16, 17]]);
  assert.equal(walls(19.0).length, 72, '配牌前長滿');
});

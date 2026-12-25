// @ts-check
/**
 * 胡牌後的動畫細節（兩局逐格量，格號 k 的時間是 k / 59.711 秒）：
 * 分段邊界、綠色大字的淡出、變暗曲線、煙、推倒最後的浮起、過場金字的大小與上下順序、自摸橫幅淡入、別家胡的分段。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { VIDEO_HAND2 } from '../../src/core/taiwan/scripts/video-hand2.js';
import { buildScene } from '../../src/view/scene.js';
import { TSUMO_RISE, WIN_WORD_MOTION, cutInWordSize, smokeBlobs, smokeStrength } from '../../src/view/win-scenes.js';

const FPS = 59.711;
const hand1 = new ReplayModel(VIDEO_HAND1);
const hand2 = new ReplayModel(VIDEO_HAND2);
/** @param {ReplayModel} m @param {number} k 影片格號 */
const stageAt = (m, k) => m.frameAt(k / FPS).ui.winSequence?.stage;
/** @param {ReplayModel} m @param {number} k */
const itemsAt = (m, k) => buildScene(m.frameAt(k / FPS)).items;
/** @param {{alpha?: number}|undefined} item */
const alphaOf = (item) => (item ? item.alpha ?? 1 : 0);

test('自摸的分段邊界（逐格）：第 5852 格大字、5942 格推倒、5982 格過場、6134 格結算、6286 格全開', () => {
  const at = (/** @type {number} */ k) => stageAt(hand1, k);
  assert.deepEqual([at(5851), at(5852)], ['winGrab', 'winText']);
  assert.deepEqual([at(5941), at(5942)], ['winText', 'winPush']);
  assert.deepEqual([at(5981), at(5982)], ['winPush', 'winCutIn']);
  assert.deepEqual([at(6133), at(6134)], ['winCutIn', 'settlement']);
  assert.deepEqual([at(6285), at(6286)], ['settlement', 'reveal']);
  const w = hand1.frameAt(100).ui.winSequence;
  assert.equal(w.kind, 'tsumo');
  assert.deepEqual(Object.keys(w.starts), ['winGrab', 'winText', 'winPush', 'winCutIn', 'settlement', 'reveal']);
  assert.equal(w.starts.winText, 0.28);
  assert.ok(Math.abs(w.starts.winPush - 1.784) < 1e-9);
});

test('別家胡的分段邊界（第二局逐格）：第 11078 格攤牌、11128 格躺平、11168 格過場、11323 格結算、11496 格全開', () => {
  const at = (/** @type {number} */ k) => stageAt(hand2, k);
  assert.deepEqual([at(11077), at(11078)], [undefined, 'winShow']);
  assert.deepEqual([at(11127), at(11128)], ['winShow', 'winPush']);
  assert.deepEqual([at(11167), at(11168)], ['winPush', 'winCutIn']);
  assert.deepEqual([at(11322), at(11323)], ['winCutIn', 'settlement']);
  assert.deepEqual([at(11495), at(11496)], ['settlement', 'reveal']);
  const w = hand2.frameAt(187).ui.winSequence;
  assert.equal(w.kind, 'ron');
  assert.equal(w.starts.winShow, 0);
  assert.ok(Math.abs(w.starts.reveal - 6.991) < 1e-9);
});

test('綠色「自摸！」跨過推倒那一格才淡掉：1.43–1.625 秒等速（影片扣掉底的明暗後第 5944 格 0.36、5947 格 0.13、5949 格沒了）', () => {
  const word = (/** @type {number} */ k) => itemsAt(hand1, k).find((i) => i.gt?.type === 'winText');
  assert.equal(alphaOf(word(5936)), 1);
  assert.ok(Math.abs(alphaOf(word(5944)) - 0.36) < 0.06, String(alphaOf(word(5944))));
  assert.ok(Math.abs(alphaOf(word(5947)) - 0.13) < 0.04, String(alphaOf(word(5947))));
  assert.equal(stageAt(hand1, 5947), 'winPush', '推倒時還在');
  assert.equal(word(5949), undefined);
  assert.deepEqual([WIN_WORD_MOTION.fadeFrom, WIN_WORD_MOTION.fadeTo], [1.43, 1.625]);
});

test('自摸的變暗：0.71 → 推倒前亮回 0.31（第 5943 格）→ 第 5955 格起 0.91', () => {
  const dimAt = (/** @type {number} */ k) => itemsAt(hand1, k)
    .filter((i) => i.type === 'rect' && i.x === 0 && i.y === 0 && i.w === 1150 && i.h === 720 && String(i.fill).startsWith('rgba(0,0,0,'))
    .map((i) => Number(String(i.fill).slice(11, -1)));
  assert.deepEqual(dimAt(5930), [0.71]);
  assert.ok(Math.abs(dimAt(5943)[0] - 0.31) < 0.01);
  assert.deepEqual(dimAt(5960), [0.91]);
});

test('牌放下時的煙：0.155 秒冒出、0.2 秒最濃，0.31 秒蓋過整排手牌（影片 x 159–1025），0.52 秒散光', () => {
  assert.deepEqual(smokeBlobs(0.15), []);
  assert.equal(smokeStrength(0.2), 1);
  const span = (/** @type {number} */ t) => {
    const blobs = smokeBlobs(t);
    return [Math.min(...blobs.map(([x, , r]) => x - r)), Math.max(...blobs.map(([x, , r]) => x + r))];
  };
  const [a0, a1] = span(0.206);
  const [b0, b1] = span(0.306);
  assert.ok(b0 < a0 && b1 > a1, '往左右散開');
  assert.ok(b0 < 159 && b1 > 1025, `0.306 秒 ${b0}–${b1}`);
  assert.ok(smokeBlobs(0.45).length < smokeBlobs(0.3).length, '一塊一塊散掉');
  assert.deepEqual(smokeBlobs(0.53), []);
  // 畫在 winText 裡：第 5870 格有煙、第 5884 格沒有
  const puffs = (/** @type {number} */ k) => itemsAt(hand1, k).filter((i) => i.type === 'circle' && i.fill?.kind === 'radial' && String(i.fill.stops?.[0]?.[1]).startsWith('rgba(232,240,255')).length;
  assert.ok(puffs(5870) > 10);
  assert.equal(puffs(5884), 0);
});

test('自摸推倒的最後 0.1 秒：光亮起、贏家的整排浮起淡入到一半（第 5976 格起），過場第一格才全亮、躺平的那排收起', () => {
  const rowAt = (/** @type {number} */ k) => itemsAt(hand1, k).filter((i) => i.gt?.area === 'cutInRow');
  const pushAt = (/** @type {number} */ k) => itemsAt(hand1, k).some((i) => i.gt?.type === 'pushRow');
  assert.equal(rowAt(5975).length, 0);
  assert.equal(rowAt(5978).length, 17);
  assert.ok(alphaOf(rowAt(5978)[0]) > 0.4 && alphaOf(rowAt(5978)[0]) <= TSUMO_RISE.row);
  assert.equal(alphaOf(rowAt(5981)[0]), TSUMO_RISE.row);
  assert.ok(pushAt(5981), '躺平的那排還在');
  assert.equal(alphaOf(rowAt(5982)[0]), 1);
  assert.equal(pushAt(5982), false);
});

test('自摸的過場：橫幅與名字緞帶 0.075–0.26 秒淡入（第 5986–5997 格），之前只有巨大的金字', () => {
  const find = (/** @type {number} */ k, /** @type {string} */ type) => itemsAt(hand1, k).find((i) => i.gt?.type === type);
  assert.equal(find(5984, 'banner'), undefined);
  assert.equal(find(5984, 'ribbon'), undefined);
  assert.ok(find(5984, 'cutInText'));
  const mid = alphaOf(find(5990, 'banner'));
  assert.ok(mid > 0.2 && mid < 0.6, String(mid));
  assert.equal(alphaOf(find(5990, 'ribbon')), mid, '緞帶跟橫幅一起');
  assert.equal(alphaOf(find(6000, 'banner')), 1);
});

test('過場金字：第一局第 6002 格字級約 275、第 6009 格起定位 104；第二局定位 127；字疊在整排牌上面', () => {
  const word = (/** @type {ReplayModel} */ m, /** @type {number} */ k) => {
    const items = itemsAt(m, k);
    const w = items.find((i) => i.gt?.type === 'cutInText');
    const lastRow = Math.max(...items.map((i, j) => (i.gt?.area === 'cutInRow' ? j : -1)));
    return { size: w?.size, alpha: alphaOf(w), above: items.indexOf(/** @type {any} */ (w)) > lastRow };
  };
  assert.ok(Math.abs(/** @type {number} */ (word(hand1, 6002).size) - 275) < 8);
  assert.equal(word(hand1, 6010).size, 104);
  assert.equal(word(hand1, 5990).alpha, 0.4, '一開始只有 0.4 不透明');
  assert.ok(word(hand1, 6002).above);
  assert.equal(word(hand2, 11200).size, 127);
  assert.ok(Math.abs(/** @type {number} */ (word(hand2, 11185).size) - 533 / 0.94) < 15, '第 11185 格字框寬 533');
  // 兩段縮：先等速再平方曲線，越來越小
  const W = { size: 104, s0: 900, t1: 0.31, s1: 390, end: 0.453 };
  const sizes = [0, 0.1, 0.2, 0.31, 0.35, 0.4, 0.453, 0.6].map((t) => cutInWordSize(W, t));
  assert.ok(sizes.every((v, i) => i === 0 || v <= sizes[i - 1]));
  assert.deepEqual([sizes[0], sizes[3], sizes[6], sizes[7]], [900, 390, 104, 104]);
});

test('過場的神獸（自己畫的）：踩在橫幅上、佔影片神獸那塊位置；你自摸是金獅、對家胡是金獅、下家／上家是老虎；出場從下面彈上來', async () => {
  const { BEAST_LAYOUT, beastKindOf } = await import('../../src/view/beasts.js');
  assert.deepEqual([0, 1, 2, 3].map(beastKindOf), ['lion', 'tiger', 'lion', 'tiger']);
  const late = itemsAt(hand1, 6100).find((i) => i.gt?.type === 'beast');
  assert.equal(late?.gt.label, 'lion');
  assert.equal(late?.cx, BEAST_LAYOUT.cx);
  const early = itemsAt(hand1, 5983);
  const shadowAt = early.findIndex((i) => i.gt?.type === 'beast');
  assert.ok(shadowAt >= 0);
  assert.ok(early.slice(shadowAt + 1).some((i) => (i.alpha ?? 1) < 1), '剛出場時淡淡的');
});

test('過場大字照主要的牌型換：連莊（贏家是連莊中的莊家）、三暗刻用粉紅字；槓上開花改成放煙火、字一個一個跳出來', async () => {
  const { cutInWordOf, CUT_IN_FIREWORKS } = await import('../../src/view/win-scenes.js');
  const obs = { seats: [{ seat: 0, isDealer: true }, { seat: 1 }, { seat: 2 }, { seat: 3 }] };
  assert.deepEqual(cutInWordOf({ winner: 0, winType: 'tsumo', items: [{ name: '自摸', tai: 1 }], dealerTai: 3 }, obs), { word: '連莊', featured: true });
  assert.deepEqual(cutInWordOf({ winner: 1, winType: 'ron', items: [], dealerTai: 3 }, obs), { word: '胡', featured: false }, '閒家胡、莊家連莊不算');
  assert.deepEqual(cutInWordOf({ winner: 1, winType: 'tsumo', items: [{ name: '三暗刻', tai: 2 }, { name: '自摸', tai: 1 }], dealerTai: 1 }, obs), { word: '三暗刻', featured: true });
  assert.equal(cutInWordOf({ winner: 1, winType: 'tsumo', items: [{ name: '自摸', tai: 1 }, { name: '槓上開花', tai: 1 }], dealerTai: 1 }, obs).word, '槓上開花');
  // 影片前九局的大字照舊（自摸、胡）
  const frame = hand1.frameAt(6100 / FPS);
  const result = { ...frame.observation.result, items: [{ name: '自摸', tai: 1 }, { name: '槓上開花', tai: 1 }] };
  const scene = (/** @type {number} */ k) => {
    const f = hand1.frameAt(k / FPS);
    return buildScene({ ...f, observation: { ...f.observation, result } }).items;
  };
  const start = 5982;
  const early = scene(start + 5);
  assert.ok(early.some((i) => i.gt?.type === 'fireworks'));
  assert.equal(early.some((i) => i.gt?.type === 'banner'), false, '沒有綠色橫幅');
  assert.equal(early.some((i) => i.gt?.type === 'beast'), false, '沒有神獸');
  const chars = (/** @type {any[]} */ items) => items.filter((i) => i.type === 'text' && '槓上開花'.includes(i.text) && i.text.length === 1).length;
  assert.equal(chars(early), 1);
  assert.equal(chars(scene(start + Math.round(CUT_IN_FIREWORKS.charEvery * 3 * FPS) + 2)), 4);
});

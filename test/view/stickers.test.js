// @ts-check
/**
 * 貼圖與頂列訊號格：時間、位置、大小對得上影片第一局（圖案是自己畫的）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { buildScene, groundTruth } from '../../src/view/scene.js';
import { STICKERS } from '../../src/view/stickers.js';

const model = new ReplayModel(VIDEO_HAND1);
const truthAt = (/** @type {number} */ t) => groundTruth(buildScene(model.frameAt(t)));
const stickersAt = (/** @type {number} */ t) => truthAt(t).filter((g) => g.type === 'sticker');

test('上家的貼圖：三張直排在左緣 x 45、y 310/390/470，半徑 40', () => {
  const s = stickersAt(21.0);
  assert.deepEqual(s.map((g) => [g.label, g.seat, g.bounds]), [
    ['feed', 3, [5, 270, 80, 80]],
    ['god', 3, [5, 350, 80, 80]],
    ['come', 3, [5, 430, 80, 80]],
  ]);
});

test('每組貼圖照劇本的開始與結束時間出現、消失', () => {
  for (const [from, to, seat, kinds] of /** @type {Array<[number, number, number, string[]]>} */ (VIDEO_HAND1.stickers)) {
    assert.deepEqual(stickersAt(from - 0.05), [], `${from} 之前`);
    assert.deepEqual(stickersAt((from + to) / 2).map((g) => [g.label, g.seat]), kinds.map((k) => [k, seat]), `${from}–${to}`);
    assert.deepEqual(stickersAt(to + 0.05), [], `${to} 之後`);
  }
  assert.deepEqual(stickersAt(24.0), []);
  assert.deepEqual(stickersAt(40.0), []);
});

test('貼圖淡入淡出各 0.1 秒', () => {
  const frame = model.frameAt(20.6);
  const st = /** @type {{age:number}} */ (frame.ui.stickers);
  assert.ok(st && Math.abs(st.age - 0.05) < 1e-6);
  const circle = buildScene(frame).items.find((it) => it.gt?.type === 'sticker');
  assert.ok(circle && circle.alpha > 0 && circle.alpha < 1);
});

test('每一種貼圖都有自己的字', () => {
  const kinds = new Set(/** @type {Array<[number, number, number, string[]]>} */ (VIDEO_HAND1.stickers).flatMap((s) => s[3]));
  for (const k of kinds) assert.ok(STICKERS[/** @type {keyof typeof STICKERS} */ (k)], k);
});

test('重播的左上是三格訊號（左緣 10/26/41，頂 21/17/12，底 50）', () => {
  const items = buildScene(model.frameAt(30)).items.filter((it) => it.fill === '#7be000');
  assert.deepEqual(items.map((it) => [it.x, it.y, it.y + it.h]), [[10, 21, 50], [26, 17, 50], [41, 12, 50]]);
});

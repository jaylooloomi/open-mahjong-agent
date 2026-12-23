// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { densestBlob, rimShare, ringScore, rowRuns } from '../../src/vision/blob.js';
import { colorDistance, inkedPaper, paperLike } from '../../src/vision/color.js';
import { WHITE, canvas } from './canvas.js';

const ORANGE = [240, 110, 20], GOLD = [220, 170, 40], DARK = [20, 20, 30];
const orange = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 220 && g > 60 && g < 150 && b < 60;
const gold = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 150 && g > 110 && r - b > 80;
const dark = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r + g + b < 200;

test('找最密的一團：兩團時取大的那團的中心，不會平均到中間', () => {
  const c = canvas(600, 200, [30, 90, 60]);
  c.disc(100, 100, 0, 30, ORANGE);
  c.disc(460, 100, 0, 42, ORANGE);
  const b = densestBlob(c.im, orange, { y0: 40, y1: 160 });
  assert.ok(b && Math.abs(b.x - 460) <= 3 && Math.abs(b.y - 100) <= 3, JSON.stringify(b));
});

test('太小的一團不算', () => {
  const c = canvas(600, 200, [30, 90, 60]);
  c.disc(100, 100, 0, 8, ORANGE);
  assert.equal(densestBlob(c.im, orange, { y0: 40, y1: 160 }), null);
});

test('一條線上的每一段（包含貼到右邊界的）', () => {
  const c = canvas(100, 10);
  c.rect(5, 0, 10, 10, ORANGE);
  c.rect(90, 0, 10, 10, ORANGE);
  assert.deepEqual(rowRuns(c.im, 5, orange), [[5, 15], [90, 100]]);
});

test('圓圈：要有框也要有底，少一樣就不算', () => {
  const both = canvas(200, 200, [0, 120, 80]), rimOnly = canvas(200, 200, [0, 120, 80]);
  both.disc(100, 100, 0, 60, DARK);
  for (const c of [both, rimOnly]) c.disc(100, 100, 61, 69, GOLD);
  const o = { outer: [62, 65, 68], inner: 55, rim: gold, base: dark };
  assert.equal(ringScore(both.im, 100, 100, o), 1);
  assert.equal(ringScore(rimOnly.im, 100, 100, o), 0);
  assert.equal(rimShare(rimOnly.im, 100, 100, { radii: [63, 66], points: 48, rim: gold }), 1);
  assert.ok(ringScore(both.im, 2, 2, o) < 0.3);
});

test('牌面：有紙色又有墨跡才算；一片平的桌面或一片白都不算', () => {
  const tile = canvas(40, 60, [235, 235, 225]);
  tile.rect(10, 10, 14, 30, [20, 20, 20]);
  assert.equal(inkedPaper(tile.im, 0, 0, 40, 60), true);
  assert.equal(inkedPaper(canvas(40, 60, WHITE).im, 0, 0, 40, 60), false);
  assert.equal(inkedPaper(canvas(40, 60, [20, 90, 160]).im, 0, 0, 40, 60), false);
  assert.equal(paperLike(200, 200, 160), true);
  assert.equal(paperLike(200, 120, 90), false);
  assert.equal(colorDistance(null, [0, 0, 0]), 999);
});

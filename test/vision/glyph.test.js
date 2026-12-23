// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digitCells, dot, findMask, maskOf, nearestDigit, readDigits, segments, unit } from '../../src/vision/glyph.js';
import { WHITE, canvas } from './canvas.js';

const ONE = ['.#.', '##.', '.#.', '.#.', '###'], SEVEN = ['###', '..#', '.#.', '.#.', '.#.'];
const white = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.min(r, g, b) > 170;
const area = { x0: 0, x1: 60, y0: 0, y1: 30 };
/** @param {[string, string[]][]} glyphs */
function templates(glyphs) {
  return glyphs.map(([d, rows]) => { const c = canvas(60, 30); c.text(5, 5, rows, WHITE, 3); return { d, v: digitCells(c.im, segments(c.im, area, white)[0], white) }; });
}
const T = templates([['1', ONE], ['7', SEVEN]]);
const limit = { maxErr: 6, minGap: 0.5 };

test('切字：由左到右，每個字的外框', () => {
  const c = canvas(60, 30);
  c.text(4, 6, ONE, WHITE, 3);
  c.text(20, 6, SEVEN, WHITE, 3);
  assert.deepEqual(segments(c.im, area, white).map(({ a, b, y0, y1, w, h }) => [a, b, y0, y1, w, h]), [[4, 12, 6, 20, 9, 15], [20, 28, 6, 20, 9, 15]]);
});

test('貼到範圍右邊界的字也要切出來', () => {
  const c = canvas(60, 30);
  c.rect(55, 5, 5, 10, WHITE);
  assert.deepEqual(segments(c.im, area, white).map((s) => [s.a, s.b]), [[55, 59]]);
});

test('讀數字：換底色照樣讀得到', () => {
  for (const bg of [[0, 0, 0], [90, 30, 120], [20, 120, 60]]) {
    const c = canvas(60, 30, bg);
    c.text(4, 6, SEVEN, WHITE, 3);
    c.text(20, 6, ONE, WHITE, 3);
    assert.equal(readDigits(c.im, segments(c.im, area, white), white, T, limit), '71');
  }
});

test('不像任何數字：整串回 null，不回最像的那個', () => {
  const c = canvas(60, 30);
  c.text(4, 6, ONE, WHITE, 3);
  c.rect(20, 6, 9, 15, WHITE);
  assert.equal(readDigits(c.im, segments(c.im, area, white), white, T, limit), null);
  assert.equal(readDigits(c.im, [], white, T, limit), null);
});

test('兩個數字一樣像：分不出來就回 null', () => {
  const twins = [T[0], { d: '4', v: T[0].v }];
  const c = canvas(60, 30);
  c.text(4, 6, ONE, WHITE, 3);
  const segs = segments(c.im, area, white);
  assert.equal(nearestDigit(digitCells(c.im, segs[0], white), twins).gap, 0);
  assert.equal(readDigits(c.im, segs, white, twins, limit), null);
  // 同一個數字有好幾個樣板不算分不出來
  assert.equal(readDigits(c.im, segs, white, [T[0], T[0], T[1]], limit), '1');
});

test('找字形：移到別的位置也找得到，畫面外不會出錯', () => {
  const src = canvas(40, 40);
  src.text(10, 10, SEVEN, WHITE, 2);
  const tpl = maskOf(src.im, 10, 10, 6, 10, white);
  const c = canvas(80, 60, [40, 40, 40]);
  c.text(61, 33, SEVEN, WHITE, 2);
  assert.deepEqual(findMask(c.im, tpl, white, [0, 76], [0, 56]), { j: 1, x: 61, y: 33 });
  assert.equal(findMask(canvas(80, 60).im, tpl, white, [-3, 10], [-3, 10]).j, 0);
  const edge = maskOf(c.im, -2, -2, 6, 10, white);
  assert.equal(edge.n, 0);
});

test('接著上一次的結果找：沒有更像的就維持原本的', () => {
  const c = canvas(40, 40);
  c.text(10, 10, ONE, WHITE, 2);
  const tpl = maskOf(c.im, 10, 10, 6, 10, white), best = { j: 1, x: 3, y: 3 };
  assert.deepEqual(findMask(c.im, tpl, white, [0, 20], [0, 20], best), best);
});

test('相關係數：整體變亮、對比變大都不影響', () => {
  const a = [1, 5, 2, 8, 3], b = a.map((x) => 40 + 3 * x);
  assert.ok(Math.abs(dot(unit(Float64Array.from(a)), unit(Float64Array.from(b))) - 1) < 1e-12);
  assert.ok(dot(unit(Float64Array.from(a)), unit(Float64Array.from(a.map((x) => -x)))) < -0.99);
});

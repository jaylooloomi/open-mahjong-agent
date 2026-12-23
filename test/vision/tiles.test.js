// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backRun } from '../../src/vision/back.js';
import { DIM, classify, packAbove, packCoarse, thin, tileVector, tileVectorAffine } from '../../src/vision/tiles.js';
import { canvas } from './canvas.js';

const PAPER = [236, 236, 226];
/** 幾種假牌：不同位置、顏色的墨跡 @type {Record<string, (c: ReturnType<typeof canvas>, x: number, y: number) => void>} */
const KINDS = {
  A: (c, x, y) => c.rect(x + 8, y + 10, 30, 12, [20, 20, 20]),
  B: (c, x, y) => { c.rect(x + 8, y + 10, 10, 50, [190, 20, 20]); c.rect(x + 30, y + 40, 10, 20, [190, 20, 20]); },
  C: (c, x, y) => { c.rect(x + 20, y + 30, 14, 40, [10, 130, 40]); c.rect(x + 6, y + 8, 10, 10, [10, 40, 150]); },
};
const face = (/** @type {string} */ k) => { const c = canvas(120, 120, [20, 90, 60]); c.rect(30, 20, 50, 80, PAPER); KINDS[k](c, 30, 20); return c; };
const BOX = /** @type {[number, number, number, number]} */ ([30, 20, 50, 80]);
const T = Object.fromEntries(Object.keys(KINDS).map((k) => [k, [-2, 0, 2].map((dy) => tileVector(face(k).im, [30, 20 + dy, 50, 80]))]));
/** 整張圖轉 180 度 @param {{width:number, height:number, data:Uint8Array}} im */
function turn(im) {
  const out = { width: im.width, height: im.height, data: new Uint8Array(im.data.length) };
  for (let i = 0; i < im.width * im.height; i++) out.data.set(im.data.subarray(4 * i, 4 * i + 4), 4 * (im.width * im.height - 1 - i));
  return out;
}

test('認牌：每種都認得，偏幾像素也認得', () => {
  for (const k of Object.keys(KINDS)) {
    const v = tileVector(face(k).im, [31, 21, 50, 80]);
    assert.equal(v.length, DIM);
    const r = classify(T, v);
    assert.equal(r.label, k);
    assert.ok(r.score > 0.7 && r.margin > 0.1, JSON.stringify(r));
  }
});

test('整體變暗、偏色（還沒輪到你）照樣認得', () => {
  const { im } = face('B');
  const dim = { ...im, data: im.data.map((v, i) => (i % 4 === 2 ? v * 0.75 + 30 : v * 0.6)) };
  assert.equal(classify(T, tileVector(dim, BOX)).label, 'B');
});

test('倒過來的牌：取樣時轉回正的，跟正放的向量一樣', () => {
  const v = tileVector(face('C').im, BOX), w = tileVector(turn(face('C').im), [120 - 30 - 50, 120 - 20 - 80, 50, 80], 180);
  for (let i = 0; i < DIM; i++) assert.ok(Math.abs(v[i] - w[i]) < 1e-6);
});

test('斜的取樣框擺正時，跟一般取樣認到同一張', () => {
  for (const k of Object.keys(KINDS)) assert.equal(classify(T, tileVectorAffine(face(k).im, [30, 20], [50, 0], [0, 80])).label, k);
});

test('兩段式、分群比對的分數跟全部比一次一樣', () => {
  const coarse = packCoarse(T), above = packAbove(T, 0.75);
  for (const k of Object.keys(KINDS)) for (const dx of [0, 1, 3]) {
    const v = tileVector(face(k).im, [30 + dx, 20, 50, 80]), full = classify(T, v), a = coarse(v), b = above(v);
    assert.equal(a.label, full.label);
    assert.ok(Math.abs(a.score - full.score) < 1e-5);
    if (full.score > 0.75) { assert.equal(b?.label, full.label); assert.ok(b && Math.abs(b.score - full.score) < 1e-5); } else assert.equal(b, null);
  }
  assert.equal(above(tileVector(canvas(120, 120, [20, 90, 60]).im, BOX)), null);
});

test('精簡樣板：每種牌都還在', () => assert.deepEqual(Object.entries(thin(T, 3)).map(([k, v]) => [k, v.length]), [['A', 1], ['B', 1], ['C', 1]]));

test('牌背：換顏色都認得；2～4 張才算，5 張（牌牆）不算，正面不算', () => {
  const W = 40, H = 60, PITCH = 44;
  const row = (/** @type {number} */ n, /** @type {number[]} */ color) => { const c = canvas(420, 140, [30, 110, 80]); for (let k = 0; k < n; k++) c.rect(60 + k * PITCH, 40, W, H, color); return c.im; };
  const run = (/** @type {any} */ im) => backRun(im, (k) => (a, c) => [60 + k * PITCH + a * W, 40 + c * H], [0.75, 1.45]);
  for (const color of [[40, 70, 190], [180, 40, 60], [90, 40, 130]]) for (const n of [1, 2, 3, 4]) assert.equal(run(row(n, color)), n);
  assert.equal(run(row(5, [40, 70, 190])), 0);
  assert.equal(run(row(3, PAPER)), 0);
});

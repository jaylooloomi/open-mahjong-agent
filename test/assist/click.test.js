// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buttonCenter, clickPlan, tileCenter, variantCenter } from '../../src/assist/click.js';
import { kindFromLabel } from '../../src/core/tiles.js';
import { ACTION_BAR } from '../../src/view/layout.js';

const EMPTY = '·';
/** @param {object} o */
const screen = (o) => /** @type {import('../../src/assist/recognize.js').ScreenState} */ ({
  hand: [], drawn: null, melds: [[], [], [], []], flowers: [[], [], [], []], rivers: [[], [], [], []], pop: null, minScore: 1,
  marks: { 'btn.chow': EMPTY, 'btn.pong': EMPTY, 'btn.kong': EMPTY, 'btn.ready': EMPTY, 'btn.win': EMPTY, cancel: EMPTY }, ...o,
});
const id = (/** @type {string} */ l) => kindFromLabel(l) * 4;

test('buttonCenter：亮著的鈕在動作列上，暗的（吃-）不算', () => {
  const s = screen({ marks: { 'btn.chow': '吃-', 'btn.pong': '碰', cancel: '取消' } });
  const p = /** @type {{x:number, y:number}} */ (buttonCenter(s, 'pong'));
  assert.ok(Math.abs(p.x - ACTION_BAR.x.pong) < 1 && Math.abs(p.y - ACTION_BAR.centerY) < 1);
  assert.equal(buttonCenter(s, 'chow'), null);
  assert.ok(buttonCenter(s, 'cancel'));
});

test('variantCenter：選項框置中排列，第二個在第一個右邊', () => {
  const a = variantCenter([3, 3], 0);
  const b = variantCenter([3, 3], 1);
  assert.ok(b.x > a.x);
  assert.ok(Math.abs((a.x + b.x) / 2 - ACTION_BAR.variants.cx) < 1);
});

test('clickPlan：打牌點那張；宣告聽牌先按聽；剛摸的那張優先', () => {
  const s = screen({ hand: ['1m', '2m', '3m'], drawn: '3m', marks: { 'btn.ready': '聽' } });
  const req = /** @type {any} */ ({ kind: 'turn', options: [] });
  const plain = clickPlan({ type: 'discard', tile: id('2m') }, req, s);
  assert.equal(plain?.length, 1);
  assert.deepEqual(clickPlan({ type: 'discard', tile: id('3m') }, req, s)?.[0], { ...tileCenter(s, kindFromLabel('3m')), what: 'tile 3m' });
  const ready = clickPlan({ type: 'discard', tile: id('1m'), ready: true }, req, s);
  assert.deepEqual(ready?.map((p) => p.what), ['ready', 'tile 1m']);
  assert.equal(clickPlan({ type: 'discard', tile: id('9p') }, req, s), null, '手上沒有那張');
});

test('clickPlan：好幾種吃法時，按吃之後再點第幾個選項', () => {
  const s = screen({ marks: { 'btn.chow': '吃' } });
  const req = /** @type {any} */ ({ kind: 'claim', options: [{ type: 'chow', base: 0 }, { type: 'chow', base: 1 }, { type: 'pass' }] });
  const plan = clickPlan({ type: 'chow', base: 1 }, req, s);
  assert.deepEqual(plan?.map((p) => p.what), ['chow', 'variant 1']);
  assert.deepEqual({ x: plan?.[1].x, y: plan?.[1].y }, variantCenter([3, 3], 1));
  const one = /** @type {any} */ ({ kind: 'claim', options: [{ type: 'chow', base: 1 }, { type: 'pass' }] });
  assert.deepEqual(clickPlan({ type: 'chow', base: 1 }, one, s)?.map((p) => p.what), ['chow']);
});

test('clickPlan：不要是按取消；自摸、胡按胡那顆', () => {
  const s = screen({ marks: { 'btn.win': '自摸', cancel: '取消' } });
  assert.deepEqual(clickPlan({ type: 'pass' }, /** @type {any} */ ({ kind: 'claim', options: [] }), s)?.map((p) => p.what), ['cancel']);
  assert.deepEqual(clickPlan({ type: 'tsumo' }, /** @type {any} */ ({ kind: 'turn', options: [] }), s)?.map((p) => p.what), ['win']);
});

test('clickPlan：搶槓的發光胡鈕認成暗的（胡-）時，要胡照樣點它', () => {
  const s = screen({ marks: { 'btn.win': '胡-', cancel: '取消' } });
  const req = /** @type {any} */ ({ kind: 'robKong', options: [{ type: 'ron' }, { type: 'pass' }] });
  assert.deepEqual(clickPlan({ type: 'ron' }, req, s)?.map((p) => p.what), ['win']);
});

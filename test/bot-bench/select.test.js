// 小樣本篩選：明顯落後才排除，分不出高下要留；沒跑完或不合法太多不能給名單。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeResults, selectBots } from '../../scripts/bot-bench/eval.mjs';

const result = (/** @type {string} */ bot, /** @type {string} */ table, /** @type {(id:number)=>number} */ value, stats = { decisions: 1000, illegal: 0, errors: 0 }) => ({
  header: { bot, table, bank: 'b' }, stats, rows: new Map(Array.from({ length: 100 }, (_, i) => [`${i}/0`, [i, 0, value(i), '-', 0]])),
});
const TABLES = ['fast', 'standard'];
const both = (/** @type {string} */ bot, /** @type {(id:number)=>number} */ value) => TABLES.map((t) => result(bot, t, value));
const noise = (/** @type {number} */ i) => (i % 2 ? 100 : -100);

test('落後超過 2 倍誤差才排除；標準與進攻一定留', () => {
  const list = selectBots([...both('standard', () => 0), ...both('aggressive', (i) => noise(i) - 90), ...both('a:bad', (i) => noise(i) - 50), ...both('a:close', (i) => noise(i) - 10), ...both('a:good', (i) => noise(i) + 50)]);
  assert.deepEqual(Object.fromEntries(list.map((x) => [x.bot, x.keep])), { standard: true, aggressive: true, 'a:bad': false, 'a:close': true, 'a:good': true });
  assert.ok(list.every((x) => x.problem === null));
});

test('少一桌、沒跑完、不合法超過 1% 都算有問題，不能拿來篩選', () => {
  const problem = (/** @type {any[]} */ extra) => selectBots([...both('standard', () => 0), ...extra]).find((x) => x.bot === 'a:x')?.problem;
  assert.ok(problem([result('a:x', 'fast', noise)]));
  assert.ok(problem([result('a:x', 'fast', noise), result('a:x', 'standard', noise, /** @type {any} */ (null))]));
  assert.ok(problem([result('a:x', 'fast', noise), result('a:x', 'standard', noise, { decisions: 1000, illegal: 11, errors: 0 })]));
});

test('分段合併：牌局相加、重複要報錯', () => {
  const part = (/** @type {number} */ from) => ({ header: { bot: 'x', table: 'fast', bank: 'b' }, rows: new Map([[`${from}/0`, [from, 0, 1, '-', 0]]]), stats: { decisions: 10, illegal: 1, errors: 0, max: from, hist: { 0: 10 } } });
  const m = mergeResults([part(0), part(1)]);
  assert.equal(m.rows.size, 2);
  assert.deepEqual([m.stats.decisions, m.stats.illegal, m.stats.p50], [20, 2, 1]);
  assert.throws(() => mergeResults([part(0), part(0)]));
});

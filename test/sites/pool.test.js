// @ts-check
/** 神來也的背景執行緒：分給好幾條一起算，結果要跟自己算完全一樣。 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { loadPng, placeAt } from '../../platform/png.js';
import { FRAME } from '../../sites/godcome/layout.js';
import { openPool } from '../../sites/godcome/pool.js';
import { SLOW, makeContext, readHandWith } from '../../sites/godcome/readers/index.js';

const SITE = new URL('../../sites/godcome/', import.meta.url);
/** @type {any[]} */
const cases = JSON.parse(readFileSync(new URL('regress.json', SITE), 'utf8'));
const load = (/** @type {any} */ c) => placeAt(loadPng(new URL(`regress/${c.file}`, SITE)), c.at, FRAME.width, FRAME.height);
const dir = mkdtempSync(path.join(os.tmpdir(), 'maj-pool-'));
/** @type {import('../../sites/godcome/pool.js').Pool} */
let pool;
/** @type {ReturnType<typeof makeContext>} */
let context;

before(async () => {
  context = makeContext(dir);
  void context.tiles;
  pool = await openPool({ cacheDir: dir, compare: 3, fields: 2 });
});
after(async () => { await pool.close(); rmSync(dir, { recursive: true, force: true }); });

test('手牌：平行讀跟自己讀一模一樣（含每格分數）', async () => {
  const some = cases.filter((c) => c.hand);
  assert.ok(some.length >= 3);
  for (const c of some) { const im = load(c); assert.deepEqual(await readHandWith(pool.compare, im), SLOW.hand(context, im), c.name); }
});

test('副露：好幾家同時讀，跟自己讀一模一樣', async () => {
  const some = cases.filter((c) => c.melds || c.leftMelds || c.rightMelds || c.topMelds).filter((_, i) => i % 12 === 0);
  const fields = /** @type {const} */ (['melds0', 'melds1', 'melds2', 'melds3']);
  for (const c of some) { const im = load(c); assert.deepEqual(await Promise.all(fields.map((f) => pool.field(f, im))), fields.map((f) => SLOW[f](context, im)), c.name); }
});

test('讀取出錯只影響那一件工作，後面照常', async () => {
  const im = load(cases.find((c) => c.melds));
  await assert.rejects(pool.field(/** @type {any} */ ('沒有這個欄位'), im));
  assert.deepEqual(await pool.field('melds0', im), SLOW.melds0(context, im));
});

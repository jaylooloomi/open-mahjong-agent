// @ts-check
/** 神來也的背景執行緒：分給好幾條一起算，結果要跟自己算完全一樣。 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { casesOf, imageOf } from '../../scripts/site-regress.js';
import { FRAME } from '../../sites/godcome/layout.js';
import { openPool } from '../../sites/godcome/pool.js';
import { SLOW, makeContext, readHandWith } from '../../sites/godcome/readers/index.js';

const cases = casesOf('godcome'), load = (/** @type {import('../../scripts/site-regress.js').Case} */ c) => imageOf('godcome', c, FRAME);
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
  const some = cases.filter((c) => c.expect.hand);
  assert.ok(some.length >= 3);
  for (const c of some) { const im = load(c); assert.deepEqual(await readHandWith(pool.compare, im), SLOW.hand(context, im), c.name); }
});

test('副露：好幾家同時讀，跟自己讀一模一樣', async () => {
  const some = cases.filter((c) => c.expect.melds).filter((_, i) => i % 12 === 0);
  const fields = /** @type {const} */ (['melds0', 'melds1', 'melds2', 'melds3']);
  for (const c of some) { const im = load(c); assert.deepEqual(await Promise.all(fields.map((f) => pool.field(f, im))), fields.map((f) => SLOW[f](context, im)), c.name); }
});

test('讀取出錯只影響那一件工作，後面照常', async () => {
  const im = load(/** @type {any} */ (cases.find((c) => c.expect.melds?.[0])));
  await assert.rejects(pool.field(/** @type {any} */ ('沒有這個欄位'), im));
  assert.deepEqual(await pool.field('melds0', im), SLOW.melds0(context, im));
});

test('一直讀新的截圖：共用的記憶體重複使用，不會越開越多', async () => {
  const Real = globalThis.SharedArrayBuffer;
  let made = 0;
  globalThis.SharedArrayBuffer = /** @type {any} */ (class extends Real { constructor(/** @type {number} */ n) { super(n); made++; } });
  try {
    const im = load(/** @type {any} */ (cases.find((c) => c.expect.melds?.[1]))), want = SLOW.melds1(context, im);
    for (let i = 0; i < 6; i++) {
      const copy = { ...im, data: new Uint8Array(im.data) };
      assert.deepEqual((await Promise.all([pool.field('melds1', copy), pool.field('melds1', copy)]))[1], want);
    }
    assert.ok(made <= 1, `開了 ${made} 塊`);
    // 兩張截圖同時在讀：不能共用同一塊
    const other = load(/** @type {any} */ (cases.filter((c) => c.expect.melds?.[1]).at(-1)));
    assert.deepEqual(await Promise.all([pool.field('melds1', im), pool.field('melds1', other)]), [want, SLOW.melds1(context, other)]);
  } finally { globalThis.SharedArrayBuffer = Real; }
});

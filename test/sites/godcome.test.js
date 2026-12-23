// @ts-check
/** 神來也：真實截圖（已裁掉瀏覽器外框、遮掉帳號與頭像）的辨識回歸。速度另外用 `node scripts/real/regress.mjs` 量。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { cases, check } from '../../scripts/real/regress.mjs';

const DIR = new URL('../../sites/godcome/regress/', import.meta.url);

test('每一筆案例的截圖都在 repo 裡、沒有多餘的圖', () => {
  const missing = cases.filter((/** @type {any} */ c) => !existsSync(new URL(c.file, DIR))).map((/** @type {any} */ c) => c.name);
  assert.deepEqual(missing, [], `缺截圖 ${missing.length} 筆`);
  const used = new Set(cases.map((/** @type {any} */ c) => c.file));
  assert.deepEqual(readdirSync(DIR).filter((f) => !used.has(f)), []);
  assert.ok(cases.length >= 117, `案例只剩 ${cases.length} 筆`);
});

for (const c of cases) test(`神來也辨識：${c.name}`, () => assert.deepEqual(check(c), []));

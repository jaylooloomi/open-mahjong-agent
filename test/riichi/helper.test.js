// @ts-check
/** 進張、危險度、聽牌率、和牌率：跟 mahjong-helper 原版算出來的答案一樣（資料怎麼來見 scripts/riichi-lab/helper-cases.js） */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkCase } from '../../scripts/riichi-lab/helper-cases.js';
import { discards, ukeire } from '../../src/ai/riichi/efficiency.js';

const hand = (/** @type {number[]} */ ...kinds) => { const c = new Uint8Array(34); for (const k of kinds) c[k]++; return c; };

test('500 組局面：跟原版答案一樣', () => {
  const rows = readFileSync(new URL('./helper.jsonl', import.meta.url), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(rows.length, 500);
  for (const { q, a } of rows) assert.deepEqual(checkCase(q, a), [], JSON.stringify(q));
});

test('單騎的牌四張都在自己手上：不算聽牌', () => {
  const u = ukeire(hand(11, 11, 11, 11), 1);
  assert.equal(u.shanten, 1);
  assert.equal(u.kinds.length, 33);
});

test('國士、七對子也算進張', () => {
  assert.deepEqual(ukeire(hand(0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 32), 4).kinds, [33]);
  assert.deepEqual(ukeire(hand(0, 0, 4, 4, 8, 8, 12, 12, 16, 16, 20, 20, 27), 4).kinds, [27]);
});

test('切牌排序：向聽少的在前，再看進張張數', () => {
  // 123456m 234p 55s 78s + 北：切北聽 69s
  const [best] = discards(hand(0, 1, 2, 3, 4, 5, 10, 11, 12, 22, 22, 24, 25, 30), 4, null);
  assert.deepEqual([best.discard, best.shanten, best.kinds, best.count], [30, 0, [23, 26], 8]);
});

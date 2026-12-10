// @ts-check
/** 沒有逐格量過的打牌（第九局起）：打出前 0.318 秒從手牌拿起，不早於上一個動作的下一格。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PICK_LEAD, defaultPick } from '../../src/runtime/replay.js';

test('預設拿起時間：打出前 0.318 秒；上一個動作太近時從它的下一格起', () => {
  assert.equal(DEFAULT_PICK_LEAD, 0.318);
  assert.ok(Math.abs(defaultPick(100, 98) - 99.682) < 1e-9);
  assert.ok(Math.abs(defaultPick(100, 99.9) - (99.9 + 1 / 59.711)) < 1e-9);
  assert.equal(defaultPick(100, undefined), 100 - 0.318);
  assert.equal(defaultPick(100, 100), 100);
});

test('沒有量過的打牌：拿起後往上拖到 y = 390.5（第一到八局放開位置的中位數）', async () => {
  const { DEFAULT_DROP_Y } = await import('../../src/runtime/replay.js');
  assert.equal(DEFAULT_DROP_Y, 390.5);
});

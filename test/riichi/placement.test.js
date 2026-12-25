// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placementWorth, winWorth } from '../../src/ai/riichi/placement.js';

const table = (/** @type {number[]} */ all, handsLeft = 0) => placementWorth({ all, seat: 0, handsLeft }, 10000);

test('最後一局差 3000 點：能過的那一手比多贏但名次不變划算得多', () => {
  const w = table([24000, 27000, 45000, 4000]);
  assert.ok(winWorth(w, 0, 3900, false) > 3 * winWorth(w, 0, 1000, false));
});

test('最後一局穩拿第一：放槍丟掉第一比一般的失點傷', () => {
  const lead = table([31000, 28000, 21000, 20000]), even = table([25000, 25000, 25000, 25000], 7);
  assert.ok(lead([-5200, 5200, 0, 0]) / lead([1000, -1000, 0, 0]) < 0);
  assert.ok(Math.abs(lead([-5200, 5200, 0, 0])) > Math.abs(even([-5200, 5200, 0, 0])));
});

test('剛開局：幾乎就是點數本身', () => {
  const w = table([25000, 25000, 25000, 25000], 7);
  for (const v of [2000, 8000, 12000]) assert.ok(Math.abs(winWorth(w, 0, v, true) / v - 1) < 0.1, `${v}: ${winWorth(w, 0, v, true)}`);
});

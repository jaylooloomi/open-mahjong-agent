// @ts-check
/** env-trace 是給 RiichiEnv 對照用的牌局：這裡只確認每一種排好的局面都打得完、而且真的有排到少見的情況 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENES, trace } from '../../scripts/riichi/env-trace.js';

test('對照用的牌局：每種局面都打得完，包牌、三家同時胡、國士都有出現', () => {
  /** @type {any[]} */
  const hands = [];
  trace({ seed: 'test', seconds: 60, hands: 600, emit: (h) => hands.push(h) });
  assert.equal(hands.length, 600);
  assert.deepEqual([...new Set(hands.map((h) => h.scene))].sort(), [...new Set(SCENES)].sort());
  assert.ok(hands.every((h) => new Set(h.wall).size === 136 && h.next.points.length === 4));
  assert.ok(hands.some((h) => h.result.liable), '包牌');
  assert.ok(hands.some((h) => h.result.wins.length === 3), '三家同時胡');
  assert.ok(hands.some((h) => h.result.wins.some((/** @type {any} */ w) => w.items.includes('國士無雙'))), '國士');
});

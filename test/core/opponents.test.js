// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { OPPONENT_TABLES, opponentsOf } from '../../src/core/opponents.js';

test('配桌後的對手：一開始那桌沒有，之後輪流換，每桌三家名字不重複', () => {
  assert.equal(opponentsOf(0), null);
  assert.equal(opponentsOf(1), OPPONENT_TABLES[0]);
  assert.equal(opponentsOf(OPPONENT_TABLES.length + 1), OPPONENT_TABLES[0]);
  for (const table of OPPONENT_TABLES) {
    assert.equal(table.length, 3);
    assert.equal(new Set(table.map((o) => o.name)).size, 3);
  }
});

// @ts-check
/** 戰力規則（影片 31 局讀到的）：胡 +30、付錢 −9（最低 0）、流局不變。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ratingsAfter, START_RATING } from '../../src/runtime/session.js';
import { SCRIPTS } from '../../src/core/taiwan/scripts/index.js';

test('胡的人 +30、有付錢的人 −9、沒付錢的不變、最低 0；流局不變', () => {
  assert.deepEqual(ratingsAfter([500, 500, 500, 500], { type: 'win', winner: 1, deltas: [-1100, 1100, 0, 0] }), [491, 530, 500, 500]);
  assert.deepEqual(ratingsAfter([5, 500, 0, 500], { type: 'win', winner: 3, deltas: [-700, -700, -700, 2100] }), [0, 491, 0, 530]);
  assert.deepEqual(ratingsAfter([500, 1, 2, 3], { type: 'draw', winner: null, deltas: [0, 0, 0, 0] }), [500, 1, 2, 3]);
  assert.equal(START_RATING, 500);
});

test('影片第十一局起有逐家讀到戰力的局都符合這個規則', () => {
  const checked = ['video-hand11', 'video-hand12', 'video-hand13', 'video-hand20', 'video-hand21', 'video-hand23', 'video-hand24', 'video-hand25', 'video-hand26', 'video-hand27', 'video-hand28', 'video-hand29', 'video-hand30'];
  for (const id of checked) {
    const s = /** @type {any} */ (SCRIPTS[id]);
    const before = s.players.map((/** @type {any} */ p) => p.rating);
    const winner = s.expect.deltas.findIndex((/** @type {number} */ d) => d > 0);
    assert.deepEqual(ratingsAfter(before, { type: 'win', winner, deltas: s.expect.deltas }), s.expect.ratingAfter, id);
  }
});

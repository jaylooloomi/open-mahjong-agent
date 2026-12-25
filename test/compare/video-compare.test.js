// @ts-check
/**
 * 影片比對的取樣流程（src/browser/video-compare.js 的 VideoComparer，不用真的影片）：
 * 牌桌整個被蓋住的時段（戰況面板）不比，摘要裡記下跳過的時間。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VideoComparer, summarize } from '../../src/browser/video-compare.js';
import { coveredSpans } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { VIDEO_HAND5 } from '../../src/core/taiwan/scripts/video-hand5.js';

const W = 8;
const H = 6;
const flat = () => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(128) });

test('比對：skip 時段裡的取樣不比、記在 skipped；摘要照抄跳過的時間', async () => {
  /** @type {number[]} */
  const asked = [];
  const comparer = new VideoComparer({
    frames: { imageAt: async (t) => { asked.push(t); return /** @type {any} */ (flat()); } },
    render: () => /** @type {any} */ (flat()),
    specs: [],
    fps: null,
  });
  const result = await comparer.run({ from: 0, to: 2, step: 0.5, skip: [[0.9, 1.6]] });
  assert.deepEqual(asked, [0, 0.5, 2]);
  assert.deepEqual(comparer.last.map((s) => s.t), [0, 0.5, 2]);
  assert.deepEqual(comparer.skipped, [1, 1.5]);
  assert.equal(result.samples, 3);
  assert.deepEqual(result.skipped, [1, 1.5]);
  assert.deepEqual(summarize(comparer.last).skipped, []);
});

test('牌桌整個被蓋住的時段：第五局的戰況面板從開始淡入（416.291）到消失（419.662）；沒有面板的局沒有', () => {
  assert.deepEqual(coveredSpans(VIDEO_HAND5), [[416.291, 419.662]]);
  assert.deepEqual(coveredSpans(VIDEO_HAND1), []);
});

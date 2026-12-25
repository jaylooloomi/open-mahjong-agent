// @ts-check
/**
 * 手牌變灰（量自參考影片第一局，逐格看手牌牌面亮度）：
 *   - 別家的回合整排蓋一層灰（牌面 245 → 200）；配牌、理牌、你的回合不蓋。
 *   - 可以吃碰時，不能用的牌蓋 41% 黑（245 → 144），能用的那兩張維持亮的。
 *   - 你點了要打的牌，出牌前約 0.1 秒就先變灰（29.2 秒）；放棄吃碰之後到摸牌前維持亮的（96.5 秒）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReplayModel } from '../../src/runtime/taiwan/replay.js';
import { VIDEO_HAND1 } from '../../src/core/taiwan/scripts/video-hand1.js';
import { buildScene } from '../../src/view/scene.js';
import { buildFixture } from '../../src/view/fixtures.js';

const model = new ReplayModel(VIDEO_HAND1);

/** 第 t 秒你手牌每一張的蓋色：false、'idle' 或 true @param {number} t */
function shadesAt(t) {
  const scene = buildScene(model.frameAt(t));
  return scene.items
    .filter((it) => it.type === 'tile' && it.gt && (it.gt.area === 'hand' || it.gt.area === 'drawn'))
    .map((it) => /** @type {{dim?: boolean|'idle'}} */ (it).dim ?? false);
}
/** @param {Array<boolean|'idle'>} list */
const uniq = (list) => [...new Set(list)];

test('配牌、理牌時手牌是亮的；20.5 秒莊家摸牌起別家的回合整排變灰', () => {
  assert.deepEqual(uniq(shadesAt(19.6)), [false]);
  assert.deepEqual(uniq(shadesAt(20.45)), [false]);
  assert.deepEqual(uniq(shadesAt(20.6)), ['idle']);
  assert.deepEqual(uniq(shadesAt(26.4)), ['idle'], '摸牌前一刻還是灰的');
});

test('你的回合（26.5 摸牌起）是亮的，點了要打的牌出牌前 0.1 秒先變灰', () => {
  assert.deepEqual(uniq(shadesAt(26.6)), [false]);
  assert.deepEqual(uniq(shadesAt(29.15)), [false]);
  assert.deepEqual(uniq(shadesAt(29.25)), ['idle']);
  assert.deepEqual(uniq(shadesAt(29.4)), ['idle']);
});

test('可以碰時只有兩張白板是亮的，其他蓋黑；碰了之後整排亮', () => {
  const shades = shadesAt(44.0);
  assert.equal(shades.filter((s) => s === false).length, 2);
  assert.equal(shades.filter((s) => s === true).length, shades.length - 2);
  assert.deepEqual(uniq(shadesAt(45.0)), [false]);
  assert.deepEqual(uniq(shadesAt(47.0)), ['idle']);
});

test('放棄吃之後到摸牌前維持亮的（96.5–96.6），摸牌後也是亮的', () => {
  assert.equal(shadesAt(95.5).filter((s) => s === false).length, 2, '可以吃的兩張');
  assert.deepEqual(uniq(shadesAt(96.55)), [false]);
  assert.deepEqual(uniq(shadesAt(96.65)), [false]);
});

test('一般牌局：不是你的回合時手牌也蓋灰，輪到你時是亮的；旁觀不蓋', () => {
  const shade = (/** @type {Parameters<typeof buildFixture>[0]} */ name) => uniq(buildScene(buildFixture(name)).items
    .filter((it) => it.type === 'tile' && it.gt?.area === 'hand').map((it) => /** @type {any} */ (it).dim ?? false));
  assert.deepEqual(shade('turn'), [false], '你的回合');
  assert.deepEqual(shade('longRivers'), ['idle'], '別家的回合');
  assert.ok(!shade('spectator').includes('idle'), '旁觀');
  assert.ok(!shade('settlement').includes('idle'), '結算');
});

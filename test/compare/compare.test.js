// @ts-check
/**
 * 逐元素比對的判斷規則（src/compare/）：用小張的合成畫面檢查顏色判斷、有沒有出現、像不像、偏移與明暗，
 * 以及參考影片元素清單本身的資料是否完整。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COLOR_TESTS, compareElement, compareFrames, isPresent, prepareFrame } from '../../src/compare/compare.js';
import { REFERENCE_ELEMENTS } from '../../src/compare/reference.js';

const W = 80;
const H = 50;
const FELT = /** @type {const} */ ([20, 110, 100]);
const FACE = /** @type {const} */ ([245, 245, 240]);
const DIM_FACE = /** @type {const} */ ([142, 142, 139]);
const INK = /** @type {const} */ ([20, 20, 20]);

/** @param {readonly number[]} rgb */
function blank(rgb = FELT) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) data.set([rgb[0], rgb[1], rgb[2], 255], i);
  return { width: W, height: H, data };
}

/** @param {ReturnType<typeof blank>} img @param {(x: number, y: number) => boolean} inside @param {readonly number[]} rgb */
function paint(img, inside, rgb) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x, y)) img.data.set([rgb[0], rgb[1], rgb[2]], (y * W + x) * 4);
}

/**
 * 一張牌：白色牌面（左上 (12+dx, 6)、26×28），上面兩顆深色圓點。
 * diagonal：左上、右下各一顆；否則右上、左下各一顆（不同的牌）。
 * @param {{dx?: number, face?: readonly number[], diagonal?: boolean}} [o]
 */
function tile({ dx = 0, face = FACE, diagonal = true } = {}) {
  const img = blank();
  paint(img, (x, y) => x >= 12 + dx && x < 38 + dx && y >= 6 && y < 34, face);
  const dots = diagonal ? [[18, 12], [32, 28]] : [[32, 12], [18, 28]];
  for (const [cx, cy] of dots) paint(img, (x, y) => (x - cx - dx) ** 2 + (y - cy) ** 2 <= 16, INK);
  return prepareFrame(img);
}

const empty = () => prepareFrame(blank());

/** @type {import('../../src/compare/compare.js').ElementSpec} */
const SPEC = { id: 'hand.test', kind: 'hand', box: [10, 5, 40, 35], present: [{ color: 'face', box: [10, 5, 40, 35], min: 0.3 }], level: true };

test('顏色判斷：牌面（亮的與變灰的）、倒數的純紅、金字、聽牌圓章', () => {
  const { face, timer, gold, teal } = COLOR_TESTS;
  assert.ok(face(...FACE) && face(...DIM_FACE), '亮的牌與變灰的牌都算牌面');
  assert.ok(!face(...FELT), '桌布不算牌面');
  assert.ok(timer(230, 0, 3), '倒數圓的純紅');
  assert.ok(!timer(241, 97, 30), '吃碰槓大字的橘紅邊不算倒數');
  assert.ok(gold(255, 223, 140) && !gold(...FACE), '奶油金算金字，白的不算');
  assert.ok(teal(40, 160, 150) && !teal(...FACE) && !teal(230, 120, 40), '聽牌圓章的青綠；白的、橘的不算');
});

test('有沒有出現：顏色比例要在 min、max 之間', () => {
  const img = tile().img;
  assert.equal(isPresent(img, SPEC), true);
  assert.equal(isPresent(blank(), SPEC), false);
  assert.equal(isPresent(img, { ...SPEC, present: [{ color: 'face', box: SPEC.box, max: 0.2 }] }), false, '超過 max 不算');
});

test('兩邊都沒有不計分；只有一邊有記少了或多了', () => {
  assert.deepEqual(compareElement(empty(), empty(), SPEC), { id: 'hand.test', kind: 'hand', video: false, replay: false, counted: false, ok: true });
  assert.equal(compareElement(tile(), empty(), SPEC).reason, 'missing');
  assert.equal(compareElement(empty(), tile(), SPEC).reason, 'extra');
});

test('同一張牌偏 1 px 算對上，偏 4 px 記偏了，不同的牌記不像', () => {
  const same = compareElement(tile(), tile({ dx: 1 }), SPEC);
  assert.equal(same.ok, true);
  assert.equal(same.dx, 1, '重播往右 1 px');
  assert.ok(/** @type {number} */ (same.ncc) > 0.95);
  const far = compareElement(tile(), tile({ dx: 4 }), SPEC);
  assert.equal(far.reason, 'shift');
  assert.equal(far.dx, 4);
  const other = compareElement(tile(), tile({ diagonal: false }), SPEC);
  assert.equal(other.reason, 'unlike');
});

test('手牌另外比明暗：一邊亮、一邊變灰記 level；不比明暗的元素算對上', () => {
  const dim = compareElement(tile(), tile({ face: DIM_FACE }), SPEC);
  assert.equal(dim.reason, 'level');
  assert.ok(/** @type {number} */ (dim.levelVideo) >= 200 && /** @type {number} */ (dim.levelReplay) < 200);
  assert.equal(compareElement(tile(), tile({ face: DIM_FACE }), { ...SPEC, level: false }).ok, true, '形狀一樣');
});

test('一整格的分數只算計分的元素', () => {
  const absent = { ...SPEC, id: 'hand.absent', box: /** @type {[number, number, number, number]} */ ([60, 5, 75, 35]), present: [{ color: /** @type {const} */ ('face'), box: /** @type {[number, number, number, number]} */ ([60, 5, 75, 35]), min: 0.3 }] };
  const ok = compareFrames(tile(), tile(), [SPEC, absent]);
  assert.deepEqual([ok.counted, ok.passed, ok.score], [1, 1, 1]);
  const bad = compareFrames(tile(), empty(), [SPEC, absent]);
  assert.deepEqual([bad.counted, bad.passed, bad.score, bad.failures[0].reason], [1, 0, 0, 'missing']);
  assert.equal(compareFrames(empty(), empty(), [SPEC]).score, 1, '沒有元素時算 1');
});

test('參考影片的元素清單：編號不重複、框在 1150×720 內、顏色名稱都有判斷', () => {
  const ids = REFERENCE_ELEMENTS.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, '編號不重複');
  const inside = (/** @type {number[]} */ [x0, y0, x1, y1]) => x0 >= 0 && y0 >= 0 && x1 <= 1150 && y1 <= 720 && x0 < x1 && y0 < y1;
  for (const e of REFERENCE_ELEMENTS) {
    assert.ok(inside(e.box), `${e.id} 的框`);
    assert.ok(e.present.length > 0, `${e.id} 要有出現的條件`);
    for (const c of e.present) {
      assert.ok(c.color in COLOR_TESTS, `${e.id} 的顏色 ${c.color}`);
      assert.ok(inside(c.box), `${e.id} 條件的框`);
    }
  }
  // 手牌 17 格、牌河下 12 + 右 14 + 上 16 + 左 14 格（左右一排 7 張：第二局下家第 7 張還在同一排；第三局你第 10 張還在同一排；
  // 對家一排比 8 格：第六局對家第 8 張還在同一排）
  assert.equal(ids.filter((id) => id.startsWith('hand.')).length, 17);
  assert.equal(ids.filter((id) => id.startsWith('river.')).length, 56);
});

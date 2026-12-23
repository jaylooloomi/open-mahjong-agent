// @ts-check
/** 神來也的按鈕：顏色失效時改認鈕上的字（docs/refactor.md 的 A3）。整張灰階、換色相的案例在 regress.json，這裡測位置、只換一部分顏色、還有不能誤認。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { casesOf, imageOf } from '../../scripts/site-regress.js';
import { createAdapter } from '../../sites/godcome/index.js';
import { layout } from '../../sites/godcome/layout.js';
import { findCancel, findCancelAuto, readBar } from '../../sites/godcome/readers/index.js';
import { createController } from '../../src/live/controller.js';

/** @typedef {import('../../src/vision/color.js').Image} Image */
/** @typedef {import('../../sites/godcome/readers/buttons.js').Action} Action */
/** @typedef {{shift?:[number, number], gray?:boolean, hue?:number}} Change */

const SITE = 'godcome', L = layout.bar, NAMES = /** @type {Action[]} */ (L.names);
/** @param {string} file @param {Change} [change] @param {[number, number]} [at] @returns {Image} */
const shot = (file, change = {}, at = [0, 490]) => imageOf(SITE, { name: '', file, at, expect: {}, ...change }, layout.frame);
/** 每顆鈕的狀態：亮的、按下去的、其他 @param {Image} im */
const states = (im) => { const b = readBar(im); return b && `${b.lit.join()}/${b.held.join()}`; };
/** 改一塊畫面 @param {Image} im @param {[number, number, number, number]} box 左、上、右、下 @param {(rgb:[number, number, number]) => number[]} paint */
function repaint(im, [x0, y0, x1, y1], paint) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = 4 * (y * im.width + x), [r, g, b] = paint([im.data[i], im.data[i + 1], im.data[i + 2]]); im.data[i] = r; im.data[i + 1] = g; im.data[i + 2] = b; }
  return im;
}
/** 五種樣子的動作列，正確答案（亮的／按下去的） @type {[string, string][]} */
const BARS = [['bar-chow-pong.png', 'chow,pong/'], ['bar-pong-kong.png', 'pong,kong/'], ['bar-win-pong.png', 'pong,win/'], ['bar-ready-win.png', 'ready,win/'], ['bar-late-kong.png', 'kong/'], ['bar-late-ready.png', 'ready/'], ['bar-chow-held.png', '/chow'], ['bar-pong-held.png', '/pong'], ['bar-win-held.png', '/win']];

test('顏色全部失效（灰階、各種色相）：亮的、按下去的、不能按的都跟原色一樣', () => {
  for (const [file, want] of BARS) {
    assert.equal(states(shot(file)), want, file);
    for (const change of [{ gray: true }, ...[60, 120, 180, 240, 300].map((hue) => ({ hue }))]) assert.equal(states(shot(file, change)), want, `${file} ${JSON.stringify(change)}`);
  }
});

test('按鈕移動幾個像素：位置跟著移，差不到 2 像素', () => {
  for (const [dx, dy] of /** @type {[number, number][]} */ ([[0, 0], [3, -2], [-7, 5], [14, 10], [-14, -10]])) {
    const im = shot('bar-win-pong.png', { shift: [dx, dy], gray: true }), bar = readBar(im), cancel = findCancel(im), at = `往右 ${dx}、往下 ${dy}`;
    assert.deepEqual(bar?.lit, ['pong', 'win'], at);
    for (const n of NAMES) {
      const w = bar?.words?.[n], home = L.xs.claim[L.names.indexOf(n)];
      assert.ok(w && Math.abs(w.x - home - dx) < 2 && Math.abs(w.y - L.y - dy) < 2, `${at}：${n} 在 ${w?.x},${w?.y}`);
    }
    assert.ok(cancel && Math.abs(cancel.x - L.cancel.x - dx) < 2 && Math.abs(cancel.y - L.cancel.y - dy) < 2, `${at}：取消`);
    const stop = findCancelAuto(shot('cancel-auto.png', { shift: [dx, dy], gray: true }, [400, 565])), [x, y] = layout.cancelAuto.click;
    assert.ok(stop?.lit && Math.abs(stop.x - x - dx) < 2 && Math.abs(stop.y - y - dy) < 2, `${at}：取消代打`);
  }
});

test('取消鈕還是紅的、只有動作鈕換顏色：認不出顏色的那幾顆改認字', () => {
  // 橘色（亮的）換成紫色、壓暗的紫色；白字與灰鈕不變
  const purple = (/** @type {[number, number, number]} */ [r, g, b]) => (r > b + 60 ? [Math.round(r * 0.6), Math.round((g + b) / 2), Math.round(r * 0.8)] : [r, g, b]);
  const box = /** @type {[number, number, number, number]} */ ([60, 500, 880, 600]);
  for (const [file, want] of BARS) if (/chow|kong/.test(file)) {
    const im = repaint(shot(file), box, purple), cancel = findCancel(im);
    assert.ok(cancel && !cancel.byText, `${file}：取消鈕的顏色沒變`);
    assert.equal(states(im), want, file);
  }
});

test('不能按的鈕也變成白字（五顆都像亮的）：亮度分不出來，一顆都不能當成可以按', () => {
  const im = repaint(shot('bar-chow-pong.png', { gray: true }), [60, 500, 880, 600], ([r, g, b]) => (Math.min(r, g, b) > 185 ? [255, 255, 255] : [r, g, b])), bar = readBar(im);
  assert.deepEqual(Object.keys(bar?.words ?? {}).sort(), [...NAMES].sort());
  assert.deepEqual(bar?.lit, []);
  assert.deepEqual(bar?.held, []);
  for (const w of Object.values(bar?.words ?? {})) assert.ok(w.score < 0.8, '要回報不確定');
});

test('字的亮度落在亮與不能按的中間：不當成可以按', () => {
  const im = repaint(shot('win1.png', { gray: true }, [0, 162]), [735, 500, 835, 600], ([r, g, b]) => (Math.min(r, g, b) > 185 ? [226, 226, 226] : [r, g, b])), bar = readBar(im);
  assert.ok(bar?.words?.win, '認得到「胡」');
  assert.deepEqual(bar?.lit, []);
  assert.equal(bar?.words?.win?.state, null);
});

test('看不出胡是不是亮的：不能自己按「取消」把胡放掉', async () => {
  // 三種都是整張灰階：看得出亮的照按胡；胡的字不夠亮、五顆都是白字就是分不出來
  const box = /** @type {[number, number, number, number]} */ ([735, 500, 835, 600]), all = /** @type {[number, number, number, number]} */ ([60, 500, 880, 600]);
  const flat = (/** @type {number} */ v) => (/** @type {[number, number, number]} */ c) => (Math.min(...c) > 185 ? [v, v, v] : c);
  const gray = () => shot('win1.png', { gray: true }, [0, 162]), home = L.xs.claim[L.names.indexOf('win')];
  for (const [what, im, wins] of /** @type {[string, Image, boolean][]} */ ([['看得出來', gray(), true], ['字不夠亮', repaint(gray(), box, flat(226)), false], ['五顆都是白字', repaint(gray(), all, flat(255)), false]])) {
    const adapter = await createAdapter({ threads: false, isTable: () => true });
    let now = 1e5;
    /** @type {number[]} */
    const clicks = [];
    const c = createController({ adapter, io: { capture: async () => ({ ...im }), click: async (/** @type {number} */ x) => { clicks.push(x); }, now: () => now, sleep: async (/** @type {number} */ ms) => { now += ms; }, enabled: () => true, record: () => {} }, options: {} });
    while (now < 103000) { await c.tick(); now += 500; }
    await adapter.close();
    if (wins) assert.ok(clicks.length && clicks.every((x) => Math.abs(x - home) < 20), `${what}：要按胡，按了 ${clicks}`);
    else assert.deepEqual(clicks, [], `${what}：什麼都不按`);
  }
});

test('鈕的位置寫著別的字，不能認成胡、槓或取消', () => {
  const swap = (/** @type {number} */ from, /** @type {number} */ to) => /** @type {[number[], number[], number[]]} */ ([[from - 45, 505], [to - 45, 505], [90, 90]]);
  const [chow, pong, kong, ready, win] = L.xs.claim, at = /** @type {[number, number]} */ ([0, 490]);
  for (const x of [chow, pong, kong, ready]) {
    const bar = readBar(imageOf(SITE, { name: '', file: 'bar-chow-pong.png', at, gray: true, swap: swap(x, win), expect: {} }, layout.frame));
    assert.ok(!bar?.words?.win, `${x} 的字搬到胡的位置`);
    assert.ok(!bar?.lit.includes('win'));
  }
  const moved = readBar(imageOf(SITE, { name: '', file: 'bar-win-pong.png', at, gray: true, swap: swap(win, kong), expect: {} }, layout.frame));
  assert.ok(!moved?.words?.kong && !moved?.words?.win, '胡搬到槓的位置：兩個都不認');
  assert.equal(findCancel(imageOf(SITE, { name: '', file: 'bar-chow-pong.png', at, gray: true, swap: [[902, 530], [80, 530], [90, 44]], expect: {} }, layout.frame)), null, '取消的位置寫著「吃」');
});

test('取消鈕按下去變暗（已經按了不要）：跟看顏色時一樣，當成沒有動作列', () => {
  const dark = /** @type {[number, number, number, number]} */ ([895, 525, 1000, 577]);
  for (const change of [{}, { gray: true }]) assert.equal(readBar(repaint(shot('bar-chow-pong.png', change), dark, (c) => c.map((v) => Math.round(v * 0.59)))), null, JSON.stringify(change));
});

test('沒有動作列的截圖，原色、灰階都不會認出動作列或取消代打', () => {
  const seen = new Set(), done = new Set();
  for (const c of casesOf(SITE)) {
    const key = `${c.file}@${c.at}`;
    if (c.gray || c.hue || c.shift || c.swap || done.has(key)) continue;
    done.add(key);
    if (findCancel(imageOf(SITE, c, layout.frame)) || c.file === 'cancel-auto.png') { seen.add(c.file); continue; }
    for (const change of [{}, { gray: true }]) {
      const im = imageOf(SITE, { ...c, ...change }, layout.frame), what = `${c.file} ${JSON.stringify(change)}`;
      assert.equal(findCancel(im), null, `${what}：取消`);
      assert.equal(findCancelAuto(im), null, `${what}：取消代打`);
    }
  }
  assert.ok(seen.size >= 15 && done.size - seen.size >= 80, `有動作列 ${seen.size} 張、沒有 ${done.size - seen.size} 張`);
});

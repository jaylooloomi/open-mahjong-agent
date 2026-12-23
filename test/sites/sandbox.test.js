// @ts-check
/** 沙盒：真實截圖走轉接層的 read()，答案是當時後端的牌局；再加上意圖換成要點哪裡（locate）。單獨跑用 `node scripts/site-regress.js --site sandbox`。 */
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { casesOf, check, imageOf, openAdapters } from '../../scripts/site-regress.js';
import { choiceBoxes, drawnTile, handTile } from '../../sites/sandbox/layout.js';
import { barOf, locate } from '../../sites/sandbox/index.js';
import { EMPTY } from '../../src/assist/recognize.js';
import { FIELDS, MISSING, litButton } from '../../src/live/table-state.js';
import { ACTION_BAR } from '../../src/view/layout.js';

/** @typedef {import('../../src/live/table-state.js').Intent} Intent */
/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../../src/live/table-state.js').Field} Field */

const SITE = 'sandbox', DIR = new URL(`../../sites/${SITE}/regress/`, import.meta.url), cases = casesOf(SITE);
/** @type {Awaited<ReturnType<typeof openAdapters>>} */
let adapters;
before(async () => { adapters = await openAdapters(SITE); });

const shot = (/** @type {string} */ file) => imageOf(SITE, { name: '', file, at: [0, 0], expect: {} }, {});
/** @param {import('../../src/vision/color.js').Image} im */
const read = (im) => adapters.adapter.read(im, /** @type {Field[]} */ (['hand', 'buttons', 'choices']));
/** 點的地方換回畫布座標 @param {Intent} intent @param {TableState} s */
const clickAt = (intent, s) => {
  const c = locate(intent, s), m = /** @type {any} */ (s.site?.map);
  return c && { x: (c[0].x - m.ox) / m.sx, y: (c[0].y - m.oy) / m.sy };
};
/** @param {{x:number, y:number}|null} got @param {{x:number, y:number, w:number, h:number}} r */
const inside = (got, r, note = '') => assert.ok(got && Math.abs(got.x - r.x - r.w / 2) < 2 && Math.abs(got.y - r.y - r.h / 2) < 2, `${note} ${JSON.stringify(got)} 不在 ${JSON.stringify(r)} 中間`);

test('每一筆案例的截圖都在 repo 裡、沒有多餘的圖', () => {
  assert.deepEqual(cases.filter((c) => !existsSync(new URL(c.file, DIR))).map((c) => c.name), []);
  assert.deepEqual(readdirSync(DIR).filter((f) => !cases.some((c) => c.file === f)), []);
});

for (const c of cases) test(`沙盒辨識：${c.name}`, async () => assert.deepEqual(await check(adapters, SITE, c), []));

test('找不到畫布：要讀的欄位都回「讀不到」，不能沒有這一格', async () => {
  const blank = { width: 800, height: 600, data: new Uint8Array(800 * 600 * 4).fill(255) }, { adapter } = await openAdapters(SITE), s = /** @type {any} */ (await adapter.read(blank, FIELDS));
  assert.equal(s.screen, 'unknown');
  const four = ['melds', 'rivers', 'flowers', 'ready'];
  for (const f of four) assert.deepEqual(s[f], Array(4).fill(MISSING), f);
  for (const f of [...FIELDS.filter((x) => !x.startsWith('melds') && !four.includes(x) && x !== 'buttons'), 'drawn']) assert.deepEqual(s[f], MISSING, f);
});

test('選槓法：要槓哪種就點那一框，沒有那種就不點', async () => {
  const s = await read(shot('two-kongs.png')), [two, three] = choiceBoxes(2, 4);
  inside(clickAt({ type: 'concealedKong', tile: '2m' }, s), two.box, '暗槓二萬');
  inside(clickAt({ type: 'addedKong', tile: '3m' }, s), three.box, '加槓三萬');
  assert.equal(locate({ type: 'concealedKong', tile: '9p' }, s), null);
});

test('選吃法：點第幾個就是第幾框；框數跟想的不一樣就不點', async () => {
  const s = await read(shot('two-chows.png')), boxes = choiceBoxes(2, 3);
  const chow = (/** @type {number} */ index, of = 2) => /** @type {Intent} */ ({ type: 'chow', tiles: ['5m', '6m', '7m'], claimed: '6m', choice: { index, of } });
  boxes.forEach(({ box }, i) => inside(clickAt(chow(i), s), box, `第 ${i + 1} 框`));
  assert.equal(locate(chow(0, 3), s), null);
});

test('吃法、槓法的框不管幾個、每框幾張，都認得出是哪一種（框大小不同但會重疊）', async () => {
  const real = shot('two-kongs.png'), first = await read(real), { sx, sy, ox, oy } = /** @type {any} */ (first.site?.map);
  const px = (/** @type {{x:number, y:number, w:number, h:number}} */ r) => ({ x0: Math.round(r.x * sx + ox), y0: Math.round(r.y * sy + oy), x1: Math.round((r.x + r.w) * sx + ox), y1: Math.round((r.y + r.h) * sy + oy) });
  const face = px(choiceBoxes(2, 4)[0].faces[0]);
  for (const tiles of [3, 4]) for (const n of [2, 3, 4]) {
    const im = { ...real, data: real.data.slice() };
    const paint = (/** @type {ReturnType<typeof px>} */ r, /** @type {(x:number, y:number) => ArrayLike<number>} */ at) => { for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) im.data.set(at(x - r.x0, y - r.y0), 4 * (y * im.width + x)); };
    const V = ACTION_BAR.variants, boxes = choiceBoxes(n, tiles);
    paint(px({ x: 270, y: V.top - 4, w: 700, h: V.h + 8 }), () => [20, 30, 28, 255]);
    for (const b of boxes) {
      paint(px(b.box), () => [225, 100, 10, 255]);
      for (const f of b.faces) paint(px(f), (x, y) => { const i = 4 * ((Math.min(face.y0 + y, face.y1 - 1)) * im.width + Math.min(face.x0 + x, face.x1 - 1)); return real.data.subarray(i, i + 4); });
    }
    const s = await read(im), kongs = /** @type {any[]|null} */ (s.site?.kongs), got = tiles === 4 ? kongs?.map((k) => k.x) : s.choices?.value?.map((c) => (c.x - ox) / sx);
    assert.equal(got?.length, n, `${n} 個 ${tiles} 張的框`);
    got?.forEach((x, i) => assert.ok(Math.abs(x - boxes[i].box.x - boxes[i].box.w / 2) < 2, `${n} 個 ${tiles} 張的框，第 ${i + 1} 個`));
  }
});

test('打牌：剛摸的那張優先，其他點手牌裡最右邊那張；手上沒有就不點', async () => {
  const s = await read(shot('ready.png'));
  inside(clickAt({ type: 'discard', tile: '7p' }, s), drawnTile(), '剛摸到的 7 筒');
  inside(clickAt({ type: 'discard', tile: '5p' }, s), handTile(7, 3), '手牌的 5 筒');
  assert.equal(locate({ type: 'discard', tile: '1s' }, s), null);
});

/** 動作列的字 → 看得懂的狀態（字後面有「-」是暗的） @param {Record<string, string>} marks @param {{position:number, label:string}|null} pop */
function bar(marks, pop = null) {
  const s = /** @type {any} */ ({ hand: ['1m'], drawn: null, pop, marks: { 'btn.chow': EMPTY, 'btn.pong': EMPTY, 'btn.kong': EMPTY, 'btn.ready': EMPTY, 'btn.win': EMPTY, cancel: EMPTY, ...marks } });
  const state = /** @type {TableState} */ ({ at: 0, screen: 'table', site: { map: { sx: 1, sy: 1, ox: 0, oy: 0 }, kongs: null }, ...barOf(s, null, (p) => p) });
  return { state, prompt: state.prompt, x: (/** @type {Intent} */ i) => { const c = locate(i, state); return c && Math.round(c[0].x); } };
}

test('動作列：亮著的鈕點它的中心，暗的（吃-）不算；不要是按「取消」', () => {
  const { x } = bar({ 'btn.chow': '吃-', 'btn.pong': '碰', cancel: '取消' }, { position: 1, label: '5p' });
  assert.equal(x({ type: 'pong' }), Math.round(ACTION_BAR.x.pong));
  assert.equal(x({ type: 'chow', tiles: ['4p', '5p', '6p'], claimed: '5p', choice: { index: 0, of: 1 } }), null);
  assert.ok(Number(x({ type: 'pass' })) > ACTION_BAR.x.win, '取消在最右邊');
});

test('搶槓的「胡」發光、會認成暗的：別家的牌亮著、又只剩「取消」能按時，要胡照樣點它', () => {
  const marks = { 'btn.win': '胡-', cancel: '取消' }, rob = bar(marks, { position: 2, label: 'N' });
  assert.equal(rob.x({ type: 'win' }), Math.round(ACTION_BAR.x.win));
  assert.equal(litButton(bar(marks).state, 'win'), null, '沒有別家的牌：暗的就是暗的');
  assert.equal(litButton(bar({ ...marks, 'btn.pong': '碰' }, { position: 2, label: 'N' }).state, 'win'), null, '還有別的鈕能按：暗的就是暗的');
});

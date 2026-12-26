// @ts-check
/** 日麻沙盒：截圖走轉接層的 read()，答案是當時頁面裡的牌局；再加上意圖換成要點哪裡（locate）。單獨跑用 `node scripts/site-regress.js --site riichisandbox`。 */
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { casesOf, check, imageOf, openAdapters } from '../../scripts/site-regress.js';
import { locate } from '../../sites/riichisandbox/index.js';
import { EDGES, SHAPES, buttonAt, handTile, meldQuads, riverTile } from '../../sites/riichisandbox/layout.js';
import { findCanvas } from '../../sites/riichisandbox/look.js';
import { RiichiTable } from '../../src/runtime/riichi/table.js';
import { buildScene } from '../../src/view/riichi/scene.js';
import { createBot } from '../../src/ai/riichi/simple.js';
import { FakeClock } from '../runtime/fake-clock.js';
import { FIELDS, MISSING, RIICHI_FIELDS } from '../../src/live/table-state.js';

/** @typedef {import('../../src/live/table-state.js').Intent} Intent */

const SITE = 'riichisandbox', DIR = new URL(`../../sites/${SITE}/regress/`, import.meta.url), cases = casesOf(SITE);
/** @type {Awaited<ReturnType<typeof openAdapters>>} */
let adapters;
before(async () => { adapters = await openAdapters(SITE); });
const read = (/** @type {string} */ file) => adapters.adapter.read(imageOf(SITE, { name: '', file, at: [0, 0], expect: {} }, {}), FIELDS);

test('每一筆案例的截圖都在 repo 裡、沒有多餘的圖', () => {
  assert.deepEqual(cases.filter((c) => !existsSync(new URL(c.file, DIR))).map((c) => c.name), []);
  assert.deepEqual(readdirSync(DIR).filter((f) => !cases.some((c) => c.file === f)), []);
});

for (const c of cases) test(`日麻沙盒辨識：${c.name}`, async () => assert.deepEqual(await check(adapters, SITE, c), []));

test('找不到畫布：要讀的欄位都回「讀不到」', async () => {
  const s = /** @type {any} */ (await adapters.adapter.read({ width: 800, height: 600, data: new Uint8Array(800 * 600 * 4).fill(255) }, [...FIELDS, ...RIICHI_FIELDS]));
  assert.equal(s.screen, 'unknown');
  for (const f of ['hand', 'drawn', 'wall', 'dora', 'points', 'honba', 'deposits', 'lastDiscard']) assert.deepEqual(s[f], MISSING, f);
});

/** 點到的地方換回畫布座標，要在 r 裡面 @param {any} s @param {Intent} intent @param {{x:number, y:number, w:number, h:number}|null} r */
function hits(s, intent, r) {
  const c = locate(intent, s), { s: k, ox, oy } = s.site.place;
  if (!r) return assert.equal(c, null, JSON.stringify(intent));
  assert.ok(c, JSON.stringify(intent));
  const x = (c[0].x - ox) / k, y = (c[0].y - oy) / k;
  assert.ok(x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h, `${JSON.stringify(intent)} 點在 ${x.toFixed(0)},${y.toFixed(0)}，不在 ${JSON.stringify(r)}`);
}

test('結算變暗時，牌桌右邊有同色的按鈕也不會認錯大小', () => {
  const im = { width: 1580, height: 780, data: new Uint8Array(1580 * 780 * 4) }, [, dark] = EDGES;
  const box = (/** @type {number[]} */ c, x0 = 0, y0 = 0, x1 = 0, y1 = 0) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) im.data.set([...c, 255], 4 * (y * im.width + x)); };
  box(dark.top, 0, 30, 1280, 390);
  box(dark.bottom, 0, 390, 1280, 750);
  box([31, 42, 48], 1280, 0, 1580, 780);
  box([15, 23, 34], 1524, 12, 1568, 56);
  assert.deepEqual(findCanvas(im), { s: 1, ox: 0, oy: 30 });
});

test('「聽」的小框不蓋住要認的東西：四家副露、牌河、手牌、按鈕', async () => {
  const clock = new FakeClock(), t = new RiichiTable({ bots: [0, 1, 2, 3].map(() => createBot('simple')), clock });
  void t.play({ seed: 'waits', startingDealer: 0 });
  for (let i = 0; i < 400 && !t.ask; i++) { await Promise.resolve(); clock.advance(50); }
  const f = t.frame(), kong = SHAPES.filter((x) => x.n === 4 && !x.added && !x.back)[0];
  t.stop();
  assert.ok(f?.ask);
  const round = (/** @type {[number, number][][]} */ quads) => quads.map((q) => { const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; });
  const fixed = [
    ...[1, 2, 3].flatMap((seat) => [1, 2, 3, 4].flatMap((n) => round(meldQuads(seat, Array(n).fill(kong)).map((m) => m.quad)))),
    ...[0, 1, 2, 3].flatMap((seat) => round(Array.from({ length: 18 }, (_, i) => riverTile(seat, i, 'after').quad))), ...Array.from({ length: 13 }, (_, i) => handTile(i, { up: true })),
  ];
  for (let buttons = 1; buttons <= 4; buttons++) for (let n = 1; n <= 13; n++) for (const furiten of [false, true]) {
    const ask = { ...f.ask, mode: 'main', buttons: Array.from({ length: buttons }, () => ({ id: 'pass', label: '跳過' })) }, { hud } = buildScene({ ...f, ask }, { waits: { furiten, waits: Array.from({ length: n }, (_, kind) => ({ kind, left: 1 })) } });
    const at = hud.findIndex((/** @type {any} */ h) => h.type === 'text' && h.text === '聽'), box = hud[at - 1];
    for (const r of [...fixed, ...Array.from({ length: buttons }, (_, i) => buttonAt(i))]) assert.ok(box.x + box.w <= r.x || r.x + r.w <= box.x || box.y + box.h <= r.y || r.y + r.h <= box.y, `${n} 張、${buttons} 個按鈕：${JSON.stringify([box, r])}`);
    for (const h of hud.slice(at, at + 2 * n + 1)) assert.ok(h.x >= box.x && h.x + (h.type === 'tile' ? h.w : 0) <= box.x + box.w, '字和牌都在框裡');
  }
});

test('打牌：點那一張；手上沒有的不點；一樣的牌優先打剛摸的', async () => {
  const s = await read('riichi.png'), discard = (/** @type {string} */ tile, fromDrawn = false) => /** @type {Intent} */ ({ type: 'discard', tile, ready: false, fromDrawn });
  hits(s, discard('7m'), handTile(0));
  hits(s, discard('9s'), handTile(12));
  hits(s, discard('6p', true), handTile(13, { gap: true }));
  hits(s, discard('E'), null);
  hits(s, { type: 'ready' }, buttonAt(1));
});

test('選吃法：照手上要用掉的兩張找框，赤五、普通五分開；種類數不對就不點', async () => {
  const s = await read('chow-choices.png'), boxes = s.site.choices;
  assert.equal(boxes.length, 2);
  for (const [i, b] of boxes.entries()) {
    const claimed = 'x', intent = /** @type {Intent} */ ({ type: 'chow', tiles: [claimed, ...b.tiles], claimed, choice: { index: i, of: 2 } }), c = locate(intent, s), at = s.choices?.value?.[i];
    assert.deepEqual([c?.[0].x, c?.[0].y], [at?.x, at?.y]);
    assert.equal(locate(/** @type {Intent} */ ({ ...intent, choice: { index: i, of: 3 } }), s), null);
  }
});

test('選槓哪一種：照牌種找框', async () => {
  const s = await read('kong-choices.png'), xs = s.site.choices.map((/** @type {any} */ b) => locate({ type: 'concealedKong', tile: b.tiles[0].replace('0', '5') }, s)?.[0].x);
  assert.equal(xs.length, 3);
  assert.ok(new Set(xs).size === new Set(s.site.choices.map((/** @type {any} */ b) => b.tiles[0].replace('0', '5'))).size && !xs.includes(undefined));
});

// @ts-check
/** 神來也：真實截圖（已裁掉瀏覽器外框、遮掉帳號與頭像）走轉接層的 read()，每一筆都要讀對。速度用 `node scripts/site-regress.js --site godcome` 看。 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { casesOf, check, imageOf, openAdapters } from '../../scripts/site-regress.js';
import { FIELDS } from '../../src/live/table-state.js';
import { tileShots } from '../../sites/godcome/assets.js';
import { locate } from '../../sites/godcome/index.js';
import { layout } from '../../sites/godcome/layout.js';
import { findPickCard } from '../../sites/godcome/readers/index.js';
import { tileVector } from '../../src/vision/tiles.js';

const SITE = 'godcome', DIR = new URL(`../../sites/${SITE}/regress/`, import.meta.url), cases = casesOf(SITE);
const cache = mkdtempSync(path.join(os.tmpdir(), 'maj-regress-'));
/** @type {Awaited<ReturnType<typeof openAdapters>>} */
let adapters;
before(async () => { adapters = await openAdapters(SITE, cache); });
after(() => rmSync(cache, { recursive: true, force: true }));

test('每一筆案例的截圖都在 repo 裡、沒有多餘的圖', () => {
  assert.deepEqual(cases.filter((c) => !existsSync(new URL(c.file, DIR))).map((c) => c.name), []);
  const used = new Set(cases.map((c) => c.file));
  assert.deepEqual(readdirSync(DIR).filter((f) => !used.has(f)), []);
  assert.ok(cases.length >= 138, `案例只剩 ${cases.length} 筆`);
  assert.equal(new Set(cases.map((c) => c.name)).size, cases.length, '案例名稱不能重複');
});

test('每個欄位都至少有一筆回歸案例', () => {
  const has = (/** @type {string} */ k, /** @type {number} */ i = -1) => cases.some((c) => { const e = c.expect[k]; return i < 0 ? e != null : e?.[i] != null; });
  /** 按鈕看 lit 與 prompt，其他欄位同名 */
  const missing = FIELDS.filter((f) => (f === 'buttons' ? !has('lit') || !has('prompt') || !has('click') : f.startsWith('melds') ? !has('melds', Number(f[5])) : !has(f)));
  assert.deepEqual(missing, []);
});

for (const c of cases) test(`神來也辨識：${c.name}`, async () => assert.deepEqual(await check(adapters, SITE, c), []));

test('手牌樣板的標籤沒有標錯：每張牌都要最像別處同名的牌（實戰：一張 7 筒標成 6 筒，等別人時的 7 筒全看成 6 筒）', () => {
  const { slots, face } = layout.hand;
  const all = tileShots().flatMap(({ im, shot }) => [...shot.hand, shot.drawn].flatMap((label, k) => (label ? [{ label, at: `${shot.file} 第 ${k + 1} 格`, v: [-3, 0, 3].map((dy) => tileVector(im, [slots[k] + face.dx, face.y + dy, face.w, face.h])) }] : [])));
  const like = (/** @type {Float32Array} */ a, /** @type {Float32Array[]} */ vs) => Math.max(...vs.map((b) => a.reduce((s, x, i) => s + x * b[i], 0)));
  const wrong = all.filter((t) => {
    const others = all.filter((o) => o !== t), same = others.filter((o) => o.label === t.label);
    const best = (/** @type {typeof all} */ list) => Math.max(...list.map((o) => like(t.v[1], o.v)));
    return same.length > 0 && best(same) <= best(others.filter((o) => o.label !== t.label));
  });
  assert.deepEqual(wrong.map((t) => `${t.at} 標 ${t.label}`), []);
});

test('大廳的「自選底台」：樣板取自別張圖，原尺寸的字也認得；換到哪一格就跟到哪一格，不會認成「馬上玩」', () => {
  const lobby = { name: '', file: 'lobby-loading.png', at: /** @type {[number, number]} */ ([110, 508]), expect: {} }, [x, y] = layout.lobby.pickTable, size = [160, 52];
  /** @param {[number[], number[], number[]]} [swap] */
  const at = (swap) => { const c = findPickCard(imageOf(SITE, { ...lobby, swap }, layout.frame)); return c && [c.x, c.y]; };
  assert.deepEqual(at(), [x, y]);
  for (const d of [201, 403, 603]) assert.deepEqual(at([[118, 508], [118 + d, 508], size]), [x + d, y], `往右 ${d}`);
  assert.equal(at([[118, 508], [118, 0], size]), null, '沒有「自選底台」：馬上玩、娛樂城、魚樂園都不算');
});

test('付費鈕的範圍不管多大都蓋不到關閉鈕（蓋到的話主控就關不掉）', () => {
  const { y, buy, pair } = layout.close;
  assert.ok(buy.y[0] - buy.margin > y[1], '用 X 關的廣告：付費鈕只在 X 的下面找');
  assert.ok(pair.width[1] / 2 < pair.width[0] + pair.right[0] - pair.leftEnd, '並排的兩顆：中心的距離比付費鈕的半寬還大');
});

// ── 意圖 → 點哪裡 ─────────────────────────────────────
const { slots, click } = layout.hand;
const read = (/** @type {string} */ hand, drawn = '', dx = 0) => /** @type {any} */ ({ at: 0, screen: 'table', hand: { value: hand.split(' '), score: 1 }, drawn: { value: drawn, score: 1 }, site: { dx } });

test('打牌：點兩下（先選起來再打出），整排偏幾像素就跟著偏', () => {
  const s = read('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p', 'E', 4), at = locate({ type: 'discard', tile: '2m', ready: false, fromDrawn: false }, s);
  assert.equal(at?.length, 2);
  assert.equal(at?.[0].x, slots[7] + 4 + click.dx, '10 張靠右：2 萬在第 8 格');
  assert.equal(at?.[1].x, at?.[0].x);
});
test('打牌：手上跟摸到的一樣就打摸到的；摸牌那格不會偏', () => {
  const s = read('1m 2m 3m E', 'E', 4), x = slots[16] + click.dx;
  assert.equal(locate({ type: 'discard', tile: 'E', ready: false, fromDrawn: false }, s)?.[0].x, x);
  assert.equal(locate({ type: 'discard', tile: 'E', ready: false, fromDrawn: true }, s)?.[0].x, x);
});
test('手上沒有那張、那顆鈕沒亮：回 null，不猜位置', () => {
  const s = read('1m 2m 3m 4m');
  assert.equal(locate({ type: 'discard', tile: '9s', ready: false, fromDrawn: false }, s), null);
  assert.equal(locate({ type: 'discard', tile: '9s', ready: false, fromDrawn: false }, { at: 0, screen: 'table' }), null);
  for (const type of /** @type {const} */ (['win', 'again', 'close', 'pickTable', 'cancelAuto'])) assert.equal(locate({ type }, { ...s, buttons: [{ action: type, lit: false, x: 1, y: 1, score: 1 }] }), null, type);
  assert.equal(locate({ type: 'wait', reason: '' }, s), null);
});
test('吃牌：有好幾種吃法時點選擇框，框數對不上就不點', () => {
  const s = { ...read('1m 2m 3m 4m'), buttons: [{ action: /** @type {const} */ ('chow'), lit: true, x: 126, y: 550, score: 1 }] }, chow = (/** @type {number} */ index, /** @type {number} */ of) => /** @type {const} */ ({ type: 'chow', tiles: ['1m', '2m', '3m'], claimed: '3m', choice: { index, of } });
  assert.equal(locate(chow(0, 1), s)?.[0].x, 126);
  assert.equal(locate(chow(1, 2), s)?.[0].x, 126, '選擇框還沒跳出來：先按吃');
  const boxes = { ...s, choices: { value: [{ x: 300, y: 550 }, { x: 600, y: 550 }], score: 1 } };
  assert.equal(locate(chow(1, 2), boxes)?.[0].x, 600);
  assert.equal(locate(chow(1, 3), boxes), null);
});

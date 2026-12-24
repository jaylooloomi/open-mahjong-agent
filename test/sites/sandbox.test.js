// @ts-check
/** 沙盒：真實截圖走轉接層的 read()，答案是當時後端的牌局；再加上意圖換成要點哪裡（locate）。單獨跑用 `node scripts/site-regress.js --site sandbox`。 */
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { casesOf, check, imageOf, openAdapters } from '../../scripts/site-regress.js';
import { choiceBoxes, drawnTile, handTile } from '../../sites/sandbox/layout.js';
import { barOf, locate } from '../../sites/sandbox/index.js';
import { COUNTER_DIGITS, EMPTY, MARKS, badgeVisible } from '../../src/assist/recognize.js';
import { FIELDS, MISSING, litButton } from '../../src/live/table-state.js';
import { ACTION_BAR, WIDTH } from '../../src/view/layout.js';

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

/** 模擬換局轉場，上緣 7 列和手牌區變成兩旁的底色。 */
async function transition() {
  const good = shot('pong-kong.png'), { adapter } = await openAdapters(SITE);
  const first = await adapter.read(good, FIELDS);
  const { map } = /** @type {any} */ (first.site);
  const dark = { ...good, data: new Uint8Array(good.data) };
  const at = 4 * (good.width * (map.oy + 200) + 20), page = good.data.subarray(at, at + 3);
  for (let y = map.oy; y < map.oy + 7; y++) {
    for (let x = 0; x < good.width; x++) dark.data.set(page, 4 * (y * good.width + x));
  }
  for (let y = Math.floor(map.oy + 550 * map.sy) + 1; y < map.oy + 660 * map.sy; y++) {
    for (let x = map.ox + 40; x < map.ox + 1110 * map.sx; x++) dark.data.set(page, 4 * (y * good.width + x));
  }
  return { adapter, first, map, good, dark };
}

test('換局的轉場把牌桌上緣壓得跟底色一樣：找到的畫布矮了一截，不能整局用錯的位置', async () => {
  const { adapter, first, map, good, dark } = await transition();
  // 連續看不到手牌觸發重找。每次要用不同的截圖物件，避免直接命中快取。
  for (let i = 0; i < 20; i++) await adapter.read({ ...dark }, FIELDS);
  const again = await adapter.read({ ...good }, FIELDS);
  assert.deepEqual(/** @type {any} */ (again.site).map, map);
  assert.deepEqual([again.wall, again.rivers, again.prompt], [first.wall, first.rivers, first.prompt]);
});

test('一開始就在轉場：先用找到的，之後看得清楚就換成對的', async () => {
  const { good, dark, map } = await transition(), { adapter } = await openAdapters(SITE);
  const partial = await adapter.read(dark, FIELDS);
  assert.notDeepEqual(/** @type {any} */ (partial.site).map, map);
  const again = await adapter.read(good, FIELDS);
  assert.deepEqual(/** @type {any} */ (again.site).map, map);
});

test('整排手牌都看不到：剛摸的牌也是「讀不到」，不能說沒有（會被當成已經打出去）', async () => {
  const im = shot('two-kongs.png'), { map } = /** @type {any} */ ((await read(shot('two-kongs.png'))).site), top = Math.round((drawnTile().y - 12) * map.sy + map.oy), hide = im.data.subarray(4 * im.width * top);
  for (let i = 0; i < hide.length; i += 4) hide.set([20, 90, 70], i);
  const s = await adapters.adapter.read(im, ['hand']);
  assert.equal(s.screen, 'table');
  assert.deepEqual([s.hand, s.drawn], [MISSING, MISSING]);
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

/**
 * 蓋掉一塊的一邊，再讀一次 @param {string} file @param {{x:number, y:number, w:number, h:number}} r 畫布座標
 * @param {'top'|'left'|'right'} side @param {number} part 蓋掉幾成 @param {number[]} color @param {Field[]} want
 */
async function covered(file, r, side, part, color, want) {
  const im = shot(file), { sx, sy, ox, oy } = /** @type {any} */ ((await read(im)).site?.map), x0 = Math.round(r.x * sx + ox), y0 = Math.round(r.y * sy + oy), w = Math.round(r.w * sx), h = Math.round(r.h * sy);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (side === 'top' ? y < part * h : side === 'left' ? x < part * w : x > (1 - part) * w) im.data.set(color, 4 * ((y0 + y) * im.width + x0 + x));
  return adapters.adapter.read({ ...im }, want);
}

test('按鈕被蓋住一半：不能認成別的亮著的鈕（碰看成胡、槓看成吃）', async () => {
  const lit = async (/** @type {string} */ file, /** @type {string} */ key, /** @type {'top'|'left'|'right'} */ side, /** @type {number} */ part, color = [14, 20, 26]) => ((await covered(file, MARKS[key].rect, side, part, color, ['buttons'])).buttons ?? []).filter((b) => b.lit).map((b) => b.action);
  assert.deepEqual(await lit('chow-pong.png', 'btn.pong', 'right', 0.6), ['chow', 'pass']);
  assert.deepEqual(await lit('pong-kong.png', 'btn.kong', 'left', 0.5), ['pong', 'pass']);
  assert.deepEqual(await lit('added-kong.png', 'btn.kong', 'top', 0.4), ['pass']);
  // 暗的「胡」左半邊變成桌面色：跟亮的「胡」一樣像，分不出亮暗就不能按
  assert.deepEqual(await lit('chow-pong.png', 'btn.win', 'left', 0.5, [24, 92, 84]), ['chow', 'pong', 'pass']);
  // 整顆被一塊牌面色蓋住：什麼字都沒有，不能當成亮著的「吃」
  assert.deepEqual(await lit('chow-pong.png', 'btn.win', 'left', 1, [238, 234, 220]), ['chow', 'pong', 'pass']);
});

test('「取消」的位置是別的東西（手牌的花紋）：有一點像，但不能當成有「取消」可以按', async () => {
  const im = shot('added-kong.png'), s = await read(im), { sx, sy, ox, oy } = /** @type {any} */ (s.site?.map), r = MARKS.cancel.rect, from = im.data.slice();
  assert.ok(litButton(s, 'pass'));
  const at = (/** @type {number} */ x, /** @type {number} */ y) => [Math.round(x * sx + ox), Math.round(y * sy + oy)], [x1, y1] = at(r.x, r.y), [x0, y0] = at(756, 616);
  for (let y = 0; y < r.h * sy; y++) { const i = 4 * ((y0 + y) * im.width + x0); im.data.set(from.subarray(i, i + 4 * Math.ceil(r.w * sx)), 4 * ((y1 + y) * im.width + x1)); }
  assert.equal(litButton(await read({ ...im }), 'pass'), null);
});

test('動作列從右邊滑進來：經過你的「聽」圓章位置的大鈕，不能當成報聽了', async () => {
  const lit = new Set();
  for (const file of new Set(cases.map((c) => c.file))) {
    const im = shot(file), s = await read(im), map = /** @type {any} */ (s.site?.map), wrong = [];
    // 整條往右移，等於圓章的位置往左看
    for (let shift = 0; shift <= WIDTH * map.sx; shift += 2) if (badgeVisible(im, { ...map, ox: map.ox - shift }, 0)) wrong.push(shift);
    s.buttons?.forEach((b) => { if (b.lit) lit.add(b.action); });
    assert.deepEqual(wrong, [], `${file}：往右移這幾格時看成報聽`);
  }
  assert.deepEqual([...lit].sort(), ['chow', 'kong', 'pass', 'pong', 'ready', 'win'], '每一種亮著的鈕都要試過');
});

test('「聽」圓章會跳動：跳到最高（9 px）那一格也要認得出來，沒報聽的位置不能認成有', async () => {
  const on = new Set();
  for (const file of new Set(cases.map((c) => c.file))) {
    const im = shot(file), map = /** @type {any} */ ((await read(im)).site?.map), real = [1, 2, 3].filter((p) => badgeVisible(im, map, p));
    real.forEach((p) => on.add(p));
    // 圓章往上跳，等於它的位置往下看
    for (let lift = 0; lift <= 9; lift++) assert.deepEqual([1, 2, 3].filter((p) => badgeVisible(im, { ...map, oy: map.oy + lift * map.sy }, p)), real, `${file}：跳起 ${lift} px`);
  }
  assert.deepEqual([...on].sort(), [1, 3], '下家、上家都要有報聽的截圖');
});

test('圈風、剩餘張數被蓋住一截：認不清就說讀不到，不能看成別的字', async () => {
  for (const part of [0.5, 0.6, 0.7]) assert.deepEqual((await covered('ready.png', MARKS['round.wind'].rect, 'top', part, [0, 0, 0], ['roundWind'])).roundWind, MISSING, `東蓋掉上面 ${part}`);
  const wall = async (/** @type {number} */ part) => (await covered('two-dealers.png', COUNTER_DIGITS, 'top', part, [14, 20, 26], ['wall'])).wall?.value;
  assert.equal(await wall(0), 40);
  for (const part of [0.45, 0.5, 0.55]) assert.equal(await wall(part), null, `40 蓋掉上面 ${part}`);
});

test('剩餘張數：兩個數字疊在一起（正在換）認不清，要說讀不到，不能變成第三個數字（5 疊 25 看成 23）', async () => {
  const im = shot('two-chows.png'), next = shot('two-kongs.png'), { sx, sy, ox, oy } = /** @type {any} */ ((await read(im)).site?.map), r = COUNTER_DIGITS;
  assert.deepEqual([(await adapters.adapter.read(im, ['wall'])).wall?.value, (await adapters.adapter.read(next, ['wall'])).wall?.value], [5, 25]);
  for (let y = Math.round(r.y * sy + oy); y < (r.y + r.h) * sy + oy; y++) for (let x = Math.round(r.x * sx + ox); x < (r.x + r.w) * sx + ox; x++) for (let k = 0; k < 3; k++) { const i = 4 * (y * im.width + x) + k; im.data[i] = im.data[i] * 0.4 + next.data[i] * 0.6; }
  assert.equal((await adapters.adapter.read({ ...im }, ['wall'])).wall?.value, null);
});

test('連莊數字：被蓋住一大半、只剩一點點，要說不知道，不能說沒連莊', async () => {
  assert.deepEqual((await covered('chow-pong.png', MARKS.streak0.rect, 'left', 0.7, [14, 20, 26], ['dealer'])).dealer?.value, { seat: 0, streak: null });
});

test('連莊數字：用沙盒的字型畫上 3、5、8，認不清要說不知道，不能看成別的（前兩個靠差距擋、後一個靠分數擋）', async () => {
  /** 微軟正黑粗體 17 級縮成 0.837 倍；0～9 是墨的濃淡 @type {[number, string[]][]} */
  const drawn = [
    [3, ['00000000000', '00000000000', '00000000000', '00000000000', '01455300000', '06767950000', '01000691000', '00000591000', '00001860000', '00789600000', '00345970000', '00000393000', '00000194000', '04000692000', '09989940000', '01333100000', '00000000000']],
    [5, ['00000000000', '00000000000', '00000000000', '00000000000', '00799997000', '00783333000', '00770000000', '00770000000', '00798750000', '00455796000', '00000069100', '00000049200', '00000069100', '01744695000', '00678730000', '00000000000', '00000000000']],
    [8, ['00000000000', '00000000000', '00000000000', '00000000000', '00026874000', '00297469400', '00591008700', '00591019500', '00188378100', '00029993000', '00396269500', '00870006900', '00960005910', '00694138700', '00169996100', '00000100000', '00000000000']],
  ];
  const im = shot('two-kongs.png'), s = await adapters.adapter.read(im, ['dealer']), { sx, sy, ox, oy } = /** @type {any} */ (s.site?.map), r = MARKS.streak3.rect;
  assert.deepEqual(s.dealer?.value, { seat: 3, streak: 2 });
  const x0 = Math.round((r.x + r.w * 0.5) * sx + ox), y0 = Math.round(r.y * sy + oy), i0 = 4 * (y0 * im.width + x0), bare = [...im.data.subarray(i0, i0 + 3)], ink = [242, 242, 90];
  for (const [d, rows] of drawn) {
    const next = { ...im, data: im.data.slice() };
    rows.forEach((line, y) => [...line].forEach((v, x) => next.data.set(bare.map((b, k) => b + ((ink[k] - b) * Number(v)) / 9), 4 * ((y0 + y) * im.width + x0 + x))));
    assert.deepEqual((await adapters.adapter.read(next, ['dealer'])).dealer?.value, { seat: 3, streak: null }, `連 ${d}`);
  }
});

test('連莊數字：沒學過的數字（連 7）要說不知道，不能看成連 2 或沒連莊', async () => {
  const seven = ['########', '########', '.....##.', '....##..', '....##..', '...##...', '...##...', '...##...', '..##....', '..##....'];
  const im = shot('chow-pong.png'), s = await adapters.adapter.read(im, ['dealer']), { sx, sy, ox, oy } = /** @type {any} */ (s.site?.map), r = MARKS.streak0.rect;
  assert.deepEqual(s.dealer?.value, { seat: 0, streak: 2 });
  // 「X2」右半邊的 2 換成 7
  const x0 = Math.round((r.x + r.w * 0.5) * sx + ox), y0 = Math.round(r.y * sy + oy), w = Math.round(r.w * 0.5 * sx), h = Math.round(r.h * sy), bare = [...im.data.subarray(4 * (y0 * im.width + x0), 4 * (y0 * im.width + x0) + 3)];
  const next = { ...im, data: im.data.slice() };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) next.data.set(seven[y - 3]?.[x - 1] === '#' ? [242, 242, 90] : bare, 4 * ((y0 + y) * im.width + x0 + x));
  assert.deepEqual((await adapters.adapter.read(next, ['dealer'])).dealer?.value, { seat: 0, streak: null });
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

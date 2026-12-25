// @ts-check
/** 神來也：真實截圖（已裁掉瀏覽器外框、遮掉帳號與頭像）走轉接層的 read()，每一筆都要讀對。速度用 `node scripts/site-regress.js --site godcome` 看。 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { casesOf, check, imageOf, openAdapters } from '../../scripts/site-regress.js';
import { createMemory, observe } from '../../src/live/memory.js';
import { FIELDS, MISSING } from '../../src/live/table-state.js';
import { glyph, picture, tileShots } from '../../sites/godcome/assets.js';
import { locate } from '../../sites/godcome/index.js';
import { layout } from '../../sites/godcome/layout.js';
import { findPickCard } from '../../sites/godcome/readers/index.js';
import { segments } from '../../src/vision/glyph.js';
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

test('進 repo 的圖看不到個人資料（頭像、名稱、跑馬燈、場次代碼）：那幾塊都塗成一種顏色', () => {
  const { width, height } = layout.frame, { x0, y0, step } = layout.lobby.thumb;
  /** 大廳上方：頭像與名稱、跑馬燈（別人的名稱）、標誌下面那一行；牌桌上方：「場次」後面的代碼 [x, y, 寬, 高] */
  const LOBBY = [[304, 170, 377, 124], [488, 298, 284, 34], [20, 246, 224, 52]], CODE = [[456, 170, 200, 22]];
  /** @param {import('../../src/vision/color.js').Image} im @param {number[]} r @param {(x:number, y:number) => number[]} at 有幾種顏色（黑的是裁掉的部分，不算） */
  const colors = (im, [x, y, w, h], at) => { const s = new Set(); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const [u, v] = at(i, j), p = 4 * (v * im.width + u); if (Number.isInteger(u) && Number.isInteger(v) && (im.data[p] || im.data[p + 1] || im.data[p + 2])) s.add(im.data.subarray(p, p + 3).join()); } return s.size; };
  const lobby = ['lobby2.png', 'lobby4.png', 'lobby5.png', 'lobby-swapped.png', 'end1.png'], bad = [];
  for (const file of [...lobby, 'win1.png']) {
    const c = /** @type {import('../../scripts/site-regress.js').Case} */ (cases.find((x) => x.file === file)), im = imageOf(SITE, { ...c, swap: undefined }, { width, height });
    for (const r of file === 'win1.png' ? CODE : LOBBY) if (colors(im, r, (x, y) => [x, y]) > 1) bad.push(`${file} ${r}`);
  }
  for (const r of LOBBY) if (colors(picture('lobby'), r, (x, y) => [(x - x0) / step, (y - y0) / step].map((v) => (v < 0 ? NaN : v))) > 1) bad.push(`樣板 lobby ${r}`);
  assert.deepEqual(bad, []);
});

test('每個欄位都至少有一筆回歸案例', () => {
  const has = (/** @type {string} */ k, /** @type {number} */ i = -1) => cases.some((c) => { const e = c.expect[k]; return i < 0 ? e != null : e?.[i] != null; });
  /** 按鈕看 lit 與 prompt，其他欄位同名 */
  const missing = FIELDS.filter((f) => (f === 'buttons' ? !has('lit') || !has('prompt') || !has('click') : f.startsWith('melds') ? !has('melds', Number(f[5])) : !has(f)));
  assert.deepEqual(missing, []);
});

for (const c of cases) test(`神來也辨識：${c.name}`, async () => assert.deepEqual(await check(adapters, SITE, c), []));

test('不在牌桌上：牌桌才有的欄位要回「讀不到」，不能是「沒有」，也不能沒有這一格', async () => {
  const c = /** @type {import('../../scripts/site-regress.js').Case} */ (cases.find((x) => x.file === 'lobby4.png' && !x.swap)), s = /** @type {any} */ (await adapters.adapter.read(imageOf(SITE, c, layout.frame), FIELDS));
  assert.equal(s.screen, 'lobby');
  const four = ['melds', 'rivers', 'flowers', 'ready'], one = FIELDS.filter((f) => !f.startsWith('melds') && !four.includes(f) && !['buttons', 'stakes', 'coins'].includes(f));
  for (const f of four) assert.deepEqual(s[f], Array(4).fill(MISSING), f);
  for (const f of [...one, 'drawn']) assert.deepEqual(s[f], MISSING, f);
});

test('整排手牌都看不到：剛摸的牌也是「讀不到」，不能說沒有（會被當成已經打出去）', async () => {
  const im = imageOf(SITE, { name: '', file: 'win1.png', at: [0, 162], expect: {} }, layout.frame), hide = im.data.subarray(4 * im.width * 600);
  for (let i = 0; i < hide.length; i += 4) hide.set([20, 90, 70], i);
  const s = await adapters.asTable.read(im, ['hand']);
  assert.deepEqual([s.hand, s.drawn], [MISSING, MISSING]);
});

test('別家的副露：手牌還沒立起來（還在發牌）、整片都是桌面色時是讀不到，不能說沒有副露', async () => {
  const c = /** @type {import('../../scripts/site-regress.js').Case} */ (cases.find((x) => x.file === 'none-start.png')), im = imageOf(SITE, c, layout.frame), want = /** @type {const} */ (['melds1', 'melds2', 'melds3']);
  assert.deepEqual((await adapters.asTable.read({ ...im }, want)).melds?.slice(1).map((m) => m?.value), [[], [], []]);
  for (const seat of /** @type {const} */ ([1, 2, 3])) {
    const { back, table: [[tx, ty]] } = layout.noMelds[seat], t = 4 * (ty * im.width + tx);
    for (const [x, y] of back) im.data.copyWithin(4 * (y * im.width + x), t, t + 4);
  }
  assert.deepEqual((await adapters.asTable.read({ ...im }, want)).melds?.slice(1), [MISSING, MISSING, MISSING]);
});

test('蓋住時記得的東西不會變：自己的花連續兩次被蓋住，還是記得剛才那幾張', async () => {
  const c = /** @type {import('../../scripts/site-regress.js').Case} */ (cases.find((x) => x.file === 'bar-chow-pong.png')), m = createMemory();
  m.flowers[0] = ['f1', 'f4'];
  m.flowers[1] = ['?', '?'];
  for (const now of [0, 1]) observe(m, await adapters.asTable.read(imageOf(SITE, c, layout.frame), ['flowers', 'ready']), now);
  assert.deepEqual([m.flowers[0], m.flowers[1]], [['f1', 'f4'], ['?', '?']]);
});

test('連莊數字：認得出才說，不能把別的數字看成 2（連 7 看成連 2）；只露出一半就說讀不到', async () => {
  const c = /** @type {import('../../scripts/site-regress.js').Case} */ (cases.find((x) => x.file === 'unknown-1797960446287.png')), [ax, ay] = layout.dealer.anchors[3];
  const yellow = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 35 && g > 0.78 * r && g < 1.05 * r && b < 0.45 * g;
  /** 把「X2」的 2 換成別的字（跟遊戲同一種字型畫的），或只留上面幾排 @param {string[]|null} rows @param {number} [keep] */
  const streak = async (rows, keep = 99) => {
    const im = imageOf(SITE, c, layout.frame), d = segments(im, { x0: ax + 20, x1: ax + 60, y0: ay - 5, y1: ay + 25 }, yellow).at(-1), bare = 4 * ((ay + 22) * im.width + ax + 45);
    assert.ok(d);
    for (let y = d.y0 - 1; y <= d.y1 + 1; y++) for (let x = d.a - 1; x <= d.b + 2; x++) if (rows || y - d.y0 >= keep) im.data.copyWithin(4 * (y * im.width + x), bare, bare + 4);
    rows?.forEach((r, y) => [...r].forEach((q, x) => { if (q === '#') im.data.set([250, 250, 40], 4 * ((d.y0 + y) * im.width + d.a + x)); }));
    return (await adapters.asTable.read(im, ['dealer'])).dealer?.value;
  };
  assert.deepEqual(await streak(null), { seat: 3, streak: 2 });
  const seven = ['#######', '#######', '.....#.', '....##.', '....#..', '...##..', '...##..', '...#...', '..##...', '..##...', '..##...', '..##...'];
  const three = ['..###...', '#######.', '.....##.', '.....##.', '.....##.', '..####..', '..#####.', '.....###', '......##', '#....###', '#######.', '..####..'];
  assert.deepEqual(await streak(seven), { seat: 3, streak: 7 }, '沒看過的字：跟寄幣的數字比，還是認得出來');
  assert.ok([3, null].includes(/** @type {any} */ (await streak(three))?.streak));
  assert.deepEqual(await streak(null, 8), { seat: 3, streak: null }, '下半截被蓋住');
});

test('連莊數字：從哪一邊被蓋掉幾像素，都只能讀對或說不知道，不能變成別的數字', async () => {
  const yellow = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 35 && g > 0.78 * r && g < 1.05 * r && b < 0.45 * g, bad = [];
  for (const file of ['unknown-1797960446287.png', '1797954071501.png', '1797954561291.png', 's0131.png']) {
    const c = /** @type {import('../../scripts/site-regress.js').Case} */ (cases.find((x) => x.file === file)), [seat, real] = c.expect.dealer, [ax, ay] = layout.dealer.anchors[seat];
    const whole = imageOf(SITE, c, layout.frame), d = segments(whole, { x0: ax + 20, x1: ax + 60, y0: ay - 5, y1: ay + 25 }, yellow).at(-1);
    assert.ok(d);
    for (const [side, on] of /** @type {[string, (x:number, y:number, n:number) => boolean][]} */ ([['左', (x, _, n) => x < d.a + n], ['右', (x, _, n) => x > d.b - n], ['上', (_, y, n) => y < d.y0 + n], ['下', (_, y, n) => y > d.y1 - n]])) for (let n = 1; n < d.w; n++) {
      const im = { ...whole, data: whole.data.slice() };
      for (let y = d.y0 - 1; y <= d.y1 + 1; y++) for (let x = d.a - 1; x <= d.b + 1; x++) if (on(x, y, n)) im.data.set([90, 60, 120], 4 * (y * im.width + x));
      const got = (await adapters.asTable.read(im, ['dealer'])).dealer?.value?.streak ?? null;
      if (got !== null && got !== real) bad.push(`連 ${real} ${side}邊蓋 ${n} 像素看成連 ${got}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('自己的花：蓋住一截、兩張疊在一起（淡入淡出）認不清，要說讀不到，不能認成別張；白色的浮層不是花、壓暗的牌面不是桌面', async () => {
  const c = /** @type {import('../../scripts/site-regress.js').Case} */ (cases.find((x) => x.file === 'flowers-five.png')), L = layout.ownFlowers, real = c.expect.flowers[0].split(' ');
  /** 改第 k 張的像素（to：[x, y] 從牌面左上角算） @param {number} k @param {(x:number, y:number, rgb:number[]) => number[]} to */
  const read = async (k, to) => {
    const im = imageOf(SITE, c, layout.frame), from = im.data.slice(), x0 = L.x0 + L.pitch * k;
    for (let y = 0; y < L.h; y++) for (let x = -L.shift; x < L.w + L.shift; x++) { const p = 4 * ((L.y0 + y) * im.width + x0 + x); im.data.set(to(x, y, [...from.subarray(p, p + 3)]), p); }
    return (await adapters.asTable.read(im, ['flowers'])).flowers?.[0]?.value ?? null;
  };
  const whole = imageOf(SITE, c, layout.frame);
  assert.deepEqual(await read(0, (_x, _y, q) => q), real);
  // 春的下半截蓋成黑的，剩下的最像梅
  assert.deepEqual(await read(2, (_x, y, q) => (y >= L.h - 18 ? [20, 20, 20] : q)), null, '蓋住下半截');
  for (let a = 0; a < real.length; a++) for (let b = 0; b < real.length; b++) if (a !== b) {
    const got = await read(a, (x, y, q) => { const p = 4 * ((L.y0 + y) * whole.width + L.x0 + L.pitch * b + x); return q.map((v, i) => (v + whole.data[p + i]) / 2); });
    assert.equal(got, null, `${real[a]} 疊 ${real[b]}`);
  }
  assert.equal(await read(1, () => [255, 255, 255]), null, '白色的浮層');
  // 後面那格是壓暗的牌面（灰裡帶一點藍，飽和度 0.13）：不是桌面，不能說花到這裡為止
  assert.equal(await read(real.length, () => [150, 158, 172]), null, '壓暗的牌面');
});

test('門風：兩個字疊在一起（換局的淡入淡出）分不出來，要說讀不到', async () => {
  const S = layout.seatWind, { width, height } = layout.frame, words = Object.entries(S.templates);
  /** @param {(string|number)[][]} list */
  const read = async (list) => {
    const im = { width, height, data: new Uint8Array(4 * width * height) };
    for (const [name, x, y] of list) {
      const g = glyph(String(name));
      for (let j = -4; j < S.h + 4; j++) for (let i = -4; i < S.w + 4; i++) for (let k = 0; k < 3; k++) {
        const to = 4 * ((S.y + j) * width + S.x + i) + k;
        im.data[to] = Math.max(im.data[to], g.data[4 * ((Number(y) + j) * g.width + Number(x) + i) + k]);
      }
    }
    return (await adapters.asTable.read(im, ['seatWind'])).seatWind?.value;
  };
  for (const [w, t] of words) assert.equal(await read([t]), '東南西北'.indexOf(w), w);
  for (const [a, s] of words) for (const [b, t] of words) if (a < b) assert.equal(await read([s, t]), null, `${a}疊${b}`);
});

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

test('捲選桌清單：平常一次一格，快速一次三格，不在選桌頁不捲', () => {
  const at = (/** @type {any} */ o, screen = 'pick') => locate({ type: 'scroll', ...o }, /** @type {any} */ ({ screen }))?.map((c) => c.wheel);
  assert.deepEqual([at({ down: true }), at({ down: false }), at({ down: true, fast: true }), at({ down: false, fast: true }), at({ down: true }, 'lobby')], [[-1], [1], [-3], [3], undefined]);
});

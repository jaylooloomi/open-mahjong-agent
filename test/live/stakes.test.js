// @ts-check
/** 選桌的兩種設定：固定底台（預設 100/50），或能打多大就打多大。假網站照寄幣開放桌子，跟真的一樣：打不起的看不到。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createController } from '../../src/live/controller.js';
import { MISSING, seen, tableFor } from '../../src/live/table-state.js';
import { X, fakeTable, lit, runFor, table } from './helpers.js';

/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** 每桌要多少寄幣才進得去 @type {[number, number, number][]} */
const ALL = [[1000, 500, 2500], [500, 200, 1500], [300, 100, 1000], [100, 50, 0], [120, 60, 0]];
/** 120/60 是 1/4 圈，其他都是 1 圈（跟真的一樣） */
const roundsOf = (/** @type {number[]} */ t) => (t[0] === 120 ? 0.25 : 1);
const HAND = '1m 4m 7m 1p 4p 7p 1s 4s 7s E S W N P F C';

/**
 * 假網站：大廳 → 選桌（清單一次看得到 size 列，可以捲；打不起的也占位置，但是暗的、讀不到）→ 打一將 → 結算。
 * @param {{coins:number[], stakes?:any, size?:number, wheel?:boolean, back?:boolean, bigger?:'works'|'dead', minCoins?:number, untilBroke?:boolean, ad?:boolean, blocked?:boolean, all?:[number, number, number][], start?:'lobby'|'pick', at?:number}} o start、at：一開始停在選桌頁、清單捲到第幾列；coins：每一將開始前的寄幣；bigger：結算頁有「玩大局」，按了有用或沒反應
 */
function site({ coins, stakes, size = 9, wheel = true, back = true, bigger, minCoins, untilBroke, ad, blocked, all = ALL, start = 'lobby', at: from = 0 }) {
  let where = /** @type {string} */ (start), top = from, match = 0, since = 0, playing = /** @type {number[]} */ ([]);
  /** @type {string[]} */
  const entered = [], pressed = [];
  const can = (/** @type {number[]} */ t) => coins[Math.min(match, coins.length - 1)] >= t[2], open = () => all.filter(can);
  const rows = () => all.slice(top, top + size).flatMap((t, i) => (can(t) ? [{ ...lit('pickTable')[0], x: 2000 + 10 * all.indexOf(t), y: 100 * i, stakes: { base: t[0], perTai: t[1] }, rounds: roundsOf(t) }] : []));
  const fake = fakeTable({
    look: (at) => {
      const now = seen(coins[Math.min(match, coins.length - 1)]);
      if (where === 'table' && at > since + 3000) { where = 'end'; match++; }
      if (where === 'table') return { ...table({ hand: HAND, wall: 40, stakes: /** @type {[number, number]} */ (playing) }), coins: now };
      if (where === 'end') return { at, screen: 'matchEnd', buttons: lit(['again', back && 'back', bigger && 'bigger'].filter(Boolean).join(' ')), prompt: MISSING };
      if (where === 'blocked') return { at, screen: 'popup', buttons: lit('close'), prompt: MISSING };
      if (where === 'ad' && at < since + 1500) return { at, screen: 'lobby', buttons: [], prompt: MISSING, coins: now };
      if (where === 'ad') return { at, screen: 'unknown', buttons: [], prompt: MISSING };
      return { at, screen: /** @type {any} */ (where), buttons: where === 'lobby' ? lit('pickTable') : rows(), prompt: MISSING, coins: now };
    },
    onClick: (x, at) => {
      if (where === 'lobby') { pressed.push('自選底台'); where = blocked ? 'blocked' : 'pick'; top = 0; return; }
      if (where === 'blocked') { if (x === X.close) where = 'lobby'; return; }
      if (where === 'pick') { const row = rows().find((r) => r.x === x); if (row) { playing = [row.stakes.base, row.stakes.perTai]; entered.push(playing.join('/')); where = 'table'; since = at; } return; }
      if (where === 'end' && x === X.back) { pressed.push('返回'); where = ad ? 'ad' : 'lobby'; since = at; }
      if (where === 'end' && x === X.bigger) { pressed.push('玩大局'); if (bigger === 'works') { const [t] = open(); playing = [t[0], t[1]]; entered.push(playing.join('/')); where = 'table'; since = at; } return; }
      if (where === 'end' && x === X.again) { pressed.push('再玩一局'); entered.push(playing.join('/')); where = 'table'; since = at; }
    },
  });
  if (wheel) fake.io.wheel = async (x, y, n) => { const next = Math.max(0, Math.min(all.length - size, top - n)); pressed.push(next === top ? '捲不動' : n < 0 ? '往下捲' : '往上捲'); top = next; };
  if (blocked) fake.adapter.defaults = { ...fake.adapter.defaults, low: 300 };
  const c = createController({ adapter: fake.adapter, io: fake.io, options: { ...(stakes ? { stakes } : {}), ...(minCoins ? { minCoins } : {}), untilBroke } });
  return { fake, c, entered, pressed, go: (/** @type {string} */ to) => { where = to; }, run: (/** @type {number} */ ms) => runFor(c, fake, ms) };
}

test('能打多大就打多大：每一將打完都回去重新挑，贏多了升、輸了降，從來不按「再玩一局」', async () => {
  const s = site({ coins: [1200, 1700, 3000, 3000, 900], stakes: 'max' });
  await s.run(70000);
  assert.deepEqual(s.entered.slice(0, 5), ['300/100', '500/200', '1000/500', '1000/500', '100/50']);
  assert.ok(!s.pressed.includes('再玩一局'));
  assert.equal(s.pressed.filter((p) => p === '返回').length, s.entered.length - (s.c.phase === 'waiting' ? 1 : 0));
});

test('固定 100/50（沒寫就是這個）：寄幣再多也只打 100/50，打完直接再玩一局', async () => {
  for (const stakes of [undefined, { base: 100, perTai: 50 }]) {
    const s = site({ coins: [5000], stakes });
    await s.run(30000);
    assert.ok(s.entered.length >= 3);
    assert.deepEqual([...new Set(s.entered)], ['100/50']);
    assert.ok(!s.pressed.includes('返回'));
  }
});

test('固定 100/50：清單太長、那一列在下面，捲下去找；捲過頭了會往回捲', async () => {
  const s = site({ coins: [5000], size: 2 });
  await s.run(20000);
  assert.deepEqual(s.pressed.slice(0, 3), ['自選底台', '往下捲', '往下捲']);
  assert.equal(s.entered[0], '100/50');
  // 清單停在最下面：要的那一列在上面
  const m = site({ coins: [5000], size: 1, stakes: { base: 1000, perTai: 500 } });
  await m.run(60000);
  assert.equal(m.entered[0], '1000/500');
});

/** 八種打不起的，後面才是打得起的 @type {[number, number, number][]} */
const DARK = [...Array.from({ length: 8 }, (_, i) => /** @type {[number, number, number]} */ ([9000 - i, 4000, 1e6])), ...ALL];

test('整頁都是打不起的（暗的，一列都讀不到）：不能當成捲到底了，繼續往下找', async () => {
  for (const [stakes, want] of /** @type {const} */ ([[undefined, '100/50'], ['max', '1000/500']])) {
    const s = site({ coins: [5000], size: 4, all: DARK, stakes });
    await s.run(90000);
    assert.equal(s.entered[0], want);
    assert.ok(!s.pressed.slice(0, s.pressed.indexOf('往下捲') + 6).includes('往上捲'), s.pressed.join());
  }
});

test('能打多大就打多大：重開程式時清單停在中間，先捲回最上面看有沒有更大的；從大廳進來的本來就在最上面，不用捲', async () => {
  const s = site({ coins: [5000], size: 2, stakes: 'max', start: 'pick', at: 2 });
  await s.run(30000);
  assert.deepEqual([s.entered[0], s.pressed.slice(0, 3)], ['1000/500', ['往上捲', '往上捲', '捲不動']]);
  const l = site({ coins: [5000], size: 2, stakes: 'max' });
  await l.run(12000);
  assert.equal(l.entered[0], '1000/500');
  assert.ok(!l.pressed.some((p) => p.includes('捲')), l.pressed.join());
});

test('清單從頭到尾都沒有要的那一桌：兩頭找過就停下來說明，不一直捲', async () => {
  for (const at of [0, 1, 3]) {
    const s = site({ coins: [5000], size: 2, stakes: { base: 200, perTai: 100 }, start: 'pick', at });
    await s.run(200000);
    assert.deepEqual(s.entered, []);
    assert.ok(s.pressed.length <= 9, s.pressed.join());
    assert.equal(s.fake.log.filter((e) => e.t === 'wait' && /從頭到尾都沒有 200底100台/.test(e.reason)).length, 1);
  }
});

test('只顯示建議：停在選桌頁、結算頁時同一句話只說一次', async () => {
  for (const o of [{ stakes: { base: 200, perTai: 100 }, start: /** @type {const} */ ('pick'), size: 2 }, { stakes: 'max', start: /** @type {const} */ ('pick'), size: 2 }]) {
    const s = site({ coins: [5000], ...o });
    s.fake.io.enabled = () => false;
    await s.run(20000);
    assert.ok(s.fake.log.filter((e) => e.t === 'decision').length <= 1);
    assert.deepEqual(s.pressed, []);
  }
});

test('剛打開選桌頁還在載入（一列都沒有）：先等一下，不急著捲；不能捲的網站就一直等', async () => {
  const s = site({ coins: [5000], size: 2, wheel: false });
  await s.run(20000);
  assert.deepEqual([s.entered, s.pressed], [[], ['自選底台']]);
  assert.ok(s.fake.log.some((e) => e.t === 'wait' && /100底50台/.test(e.reason)));
});

test('能打多大就打多大、結算頁卻找不到「返回」：停下來說明，不改按「再玩一局」', async () => {
  const s = site({ coins: [3000], stakes: 'max', back: false });
  await s.run(15000);
  assert.deepEqual([s.entered, s.pressed], [['1000/500'], ['自選底台']]);
  assert.ok(s.fake.log.some((e) => e.t === 'wait' && /返回/.test(e.reason)));
});

test('能打多大就打多大、結算頁有「玩大局」：直接按它，不用回去選桌；沒反應才按「返回」', async () => {
  const s = site({ coins: [1000, 1600, 3000], stakes: 'max', bigger: 'works' });
  await s.run(20000);
  assert.deepEqual([s.entered.slice(0, 3), s.pressed.slice(0, 3)], [['300/100', '500/200', '1000/500'], ['自選底台', '玩大局', '玩大局']]);
  const dead = site({ coins: [1000, 1600], stakes: 'max', bigger: 'dead' });
  await dead.run(25000);
  assert.deepEqual(dead.entered.slice(0, 2), ['300/100', '500/200']);
  assert.ok(dead.pressed.includes('返回') && !dead.pressed.includes('再玩一局'));
  assert.ok(dead.pressed.filter((p) => p === '玩大局').length <= 4, dead.pressed.join());
  const fixed = site({ coins: [3000], bigger: 'works' });
  await fixed.run(20000);
  assert.ok(!fixed.pressed.includes('玩大局') && fixed.pressed.includes('再玩一局'));
});

test('能打多大就打多大＋寄幣下限：低於下限就停在結算頁', async () => {
  const s = site({ coins: [3000, 400], stakes: 'max', minCoins: 1000 });
  await s.run(20000);
  assert.deepEqual(s.entered, ['1000/500']);
});

test('不到一圈的桌（120/60 是 1/4 圈）不打：只剩它打得起時停下來說明；圈數讀不出來的也不進', async () => {
  for (const stakes of ['max', { base: 120, perTai: 60 }]) {
    const s = site({ coins: [500], stakes, size: 2, all: [[300, 100, 1000], [100, 50, 600], [120, 60, 0]] });
    await s.run(200000);
    assert.deepEqual(s.entered, []);
    assert.ok(s.fake.log.some((e) => e.t === 'wait' && /不到一圈的桌不打/.test(e.reason)));
  }
  const t = (/** @type {number} */ base, /** @type {number|null|undefined} */ rounds) => ({ ...lit('pickTable')[0], stakes: { base, perTai: base / 2 }, ...(rounds === undefined ? {} : { rounds }) });
  assert.equal(tableFor([t(100, 1), t(200, 0.25), t(300, null)], 'max')?.stakes.base, 100);
  assert.equal(tableFor([t(100, 1), t(200, 4)], 'max')?.stakes.base, 200);
  assert.equal(tableFor([t(100, undefined)], 'max')?.stakes.base, 100, '不分圈數的網站');
});

test('換桌之後、還沒讀到底台之前，不能當成上一桌的', async () => {
  const s = site({ coins: [1000, 1600], stakes: 'max', bigger: 'works' });
  /** @type {any[]} */
  const known = [];
  const { click } = s.fake.io;
  s.fake.io.click = async (x, y) => { await click(x, y); await Promise.resolve(); known.push([x, s.c.memory.stakes]); };
  await s.run(9000);
  const at = (/** @type {number} */ x) => known.find((k) => k[0] === x)?.[1];
  assert.deepEqual(at(2000 + 10 * 2), { base: 300, perTai: 100 }, '剛選的那一桌');
  assert.equal(at(X.bigger), null, '玩大局：不知道會到哪一桌');
});

test('最大的桌：先比每台、再比底；一桌都沒有回 null', () => {
  const t = (/** @type {number} */ base, /** @type {number} */ perTai) => ({ ...lit('pickTable')[0], stakes: { base, perTai } });
  assert.deepEqual(tableFor([t(100, 50), t(120, 60), t(300, 100), t(500, 100)], 'max')?.stakes, { base: 500, perTai: 100 });
  assert.equal(tableFor([], 'max'), null);
  assert.equal(tableFor([t(120, 60)], { base: 100, perTai: 50 }), null);
});

test('只打最小的桌：先捲到最下面確認，再進最小的整圈桌；寄幣再多也不升，「玩大局」「再玩一局」都不按', async () => {
  for (const [size, at] of [[9, 0], [2, 0], [2, 1], [1, 3], [2, 3]]) {
    const s = site({ coins: [5000], size, stakes: 'min', bigger: 'works', start: 'pick', at });
    await s.run(90000);
    assert.ok(s.entered.length >= 2, `size ${size} at ${at}：${s.pressed.join()}`);
    assert.deepEqual([...new Set(s.entered)], ['100/50'], `size ${size} at ${at}`);
    assert.ok(!s.pressed.includes('玩大局') && !s.pressed.includes('再玩一局'));
  }
});

test('只打最小的桌：一桌都打不起時停下來說明', async () => {
  const s = site({ coins: [0], stakes: 'min', size: 2, all: [[300, 100, 1000], [100, 50, 600], [120, 60, 100]] });
  await s.run(200000);
  assert.deepEqual(s.entered, []);
  assert.ok(s.fake.log.some((e) => e.t === 'wait' && /從頭到尾都沒有 最小的桌/.test(e.reason)));
});

test('最小的桌：不到一圈的不算；結算頁找不到「返回」就停', async () => {
  const t = (/** @type {number} */ base, /** @type {number} */ perTai, rounds = 1) => ({ ...lit('pickTable')[0], stakes: { base, perTai }, rounds });
  assert.deepEqual(tableFor([t(500, 100), t(300, 100), t(100, 50), t(50, 20, 0.25)], 'min')?.stakes, { base: 100, perTai: 50 });
  assert.equal(tableFor([], 'min'), null);
  const s = site({ coins: [3000], stakes: 'min', back: false });
  await s.run(60000);
  assert.deepEqual(s.entered, ['100/50']);
});

test('只打最小的桌、清單照真的排（打得起的在最上面，下面整片打不起）：第一次看完整份，之後每將都直接進，不再捲', async () => {
  /** @type {[number, number, number][]} */
  const all = [[100, 50, 0], [120, 60, 0], ...[60000, 30000, 12000, 5000, 3000, 1000, 500, 300].map((b) => /** @type {[number, number, number]} */ ([b, b / 2, 5 * b]))];
  const s = site({ coins: [368, 700, 200], stakes: 'min', size: 5, all });
  await s.run(120000);
  assert.ok(s.entered.length >= 3, s.pressed.join());
  assert.deepEqual([...new Set(s.entered)], ['100/50']);
  const first = s.pressed.indexOf('返回');
  assert.ok(s.pressed.slice(0, first).filter((p) => p.includes('捲')).length <= 18, s.pressed.join());
  assert.ok(!s.pressed.slice(first).some((p) => p.includes('捲')), s.pressed.join());
});

test('沒有打得起的桌：要換帳號時等一下還是沒有才結束，牌桌照打完；沒說要換就留在選桌頁', async () => {
  const poor = ALL.filter((t) => t[2] > 0);
  for (const stakes of ['max', 'min']) {
    const s = site({ coins: [1200, 200], size: 2, stakes, all: poor, untilBroke: true });
    let done = false;
    const run = s.c.run(() => false).then(() => { done = true; });
    await run;
    assert.ok(done && s.c.broke, stakes);
    assert.deepEqual(s.entered, ['300/100'], '有錢的那一桌打完了');
    assert.equal(s.fake.log.filter((e) => e.t === 'broke').length, 1);
  }
  for (const [coins, broke] of /** @type {[number, boolean][]} */ ([[0, true], [900, false]])) {
    // 輸光後跳出認不得的推銷視窗，選桌頁都到不了
    const s = site({ coins: [1200, coins], stakes: 'max', untilBroke: true, ad: true });
    await s.run(200000);
    assert.equal(s.c.broke, broke, `寄幣 ${coins}`);
  }
  for (const [coins, broke] of /** @type {[number, boolean][]} */ ([[208, true], [299, true], [300, false], [900, false]])) {
    // 每次按選桌都被推銷視窗擋下來，關掉又回大廳
    const s = site({ coins: [coins], stakes: 'max', untilBroke: true, blocked: true });
    await s.run(200000);
    assert.equal(s.c.broke, broke, `繞圈，寄幣 ${coins}`);
    assert.deepEqual(s.entered, []);
  }
  const stay = site({ coins: [200], size: 2, stakes: 'max', all: poor });
  await stay.run(300000);
  assert.equal(stay.c.broke, false);
  const low = site({ coins: [1200, 200], stakes: 'max', minCoins: 300, untilBroke: true });
  await low.c.run(() => false);
  assert.ok(low.c.broke, '低於自己設的下限也算');
  const rich = site({ coins: [5000], size: 2, stakes: 'max', untilBroke: true });
  await rich.run(200000);
  assert.equal(rich.c.broke, false);
});

test('卡在看不懂的活動頁：重新整理網頁回大廳接著打；只顯示建議時不動，一直沒用就不再試', async () => {
  const s = site({ coins: [1200], stakes: 'max', ad: true });
  let n = 0;
  s.fake.io.reload = async () => { n++; s.go('lobby'); return true; };
  await s.run(200000);
  assert.ok(n >= 2 && s.entered.length > n - 1, `重新整理 ${n} 次，進桌 ${s.entered.length} 次`);
  const dead = site({ coins: [1200], stakes: 'max', ad: true });
  let m = 0;
  dead.fake.io.reload = async () => { m++; return true; };
  await dead.run(900000);
  assert.equal(m, 5);
  const watch = site({ coins: [1200], stakes: 'max', ad: true });
  watch.go('ad');
  watch.fake.io.enabled = () => false;
  watch.fake.io.reload = async () => assert.fail('只顯示建議時不能動');
  await watch.run(100000);
});

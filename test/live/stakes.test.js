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
const HAND = '1m 4m 7m 1p 4p 7p 1s 4s 7s E S W N P F C';

/**
 * 假網站：大廳 → 選桌（清單一次看得到 size 列，可以捲）→ 打一將 → 結算。
 * @param {{coins:number[], stakes?:any, size?:number, wheel?:boolean, back?:boolean, bigger?:'works'|'dead', minCoins?:number}} o coins：每一將開始前的寄幣；bigger：結算頁有「玩大局」，按了有用或沒反應
 */
function site({ coins, stakes, size = 9, wheel = true, back = true, bigger, minCoins }) {
  let where = 'lobby', top = 0, match = 0, since = 0, playing = /** @type {number[]} */ ([]);
  /** @type {string[]} */
  const entered = [], pressed = [];
  const open = () => ALL.filter((t) => coins[Math.min(match, coins.length - 1)] >= t[2]);
  const rows = () => open().slice(top, top + size).map(([base, perTai], i) => ({ ...lit('pickTable')[0], x: 2000 + 10 * ALL.findIndex((t) => t[0] === base), y: 100 * i, stakes: { base, perTai } }));
  const fake = fakeTable({
    look: (at) => {
      const now = seen(coins[Math.min(match, coins.length - 1)]);
      if (where === 'table' && at > since + 3000) { where = 'end'; match++; }
      if (where === 'table') return { ...table({ hand: HAND, wall: 40, stakes: /** @type {[number, number]} */ (playing) }), coins: now };
      if (where === 'end') return { at, screen: 'matchEnd', buttons: lit(['again', back && 'back', bigger && 'bigger'].filter(Boolean).join(' ')), prompt: MISSING };
      return { at, screen: /** @type {any} */ (where), buttons: where === 'lobby' ? lit('pickTable') : rows(), prompt: MISSING, coins: now };
    },
    onClick: (x, at) => {
      if (where === 'lobby') { pressed.push('自選底台'); where = 'pick'; top = 0; return; }
      if (where === 'pick') { const row = rows().find((r) => r.x === x); if (row) { playing = [row.stakes.base, row.stakes.perTai]; entered.push(playing.join('/')); where = 'table'; since = at; } return; }
      if (where === 'end' && x === X.back) { pressed.push('返回'); where = 'lobby'; }
      if (where === 'end' && x === X.bigger) { pressed.push('玩大局'); if (bigger === 'works') { const [t] = open(); playing = [t[0], t[1]]; entered.push(playing.join('/')); where = 'table'; since = at; } return; }
      if (where === 'end' && x === X.again) { pressed.push('再玩一局'); entered.push(playing.join('/')); where = 'table'; since = at; }
    },
  });
  if (wheel) fake.io.wheel = async (x, y, n) => { const next = Math.max(0, Math.min(open().length - size, top - n)); pressed.push(next === top ? '捲不動' : n < 0 ? '往下捲' : '往上捲'); top = next; };
  const c = createController({ adapter: fake.adapter, io: fake.io, options: { ...(stakes ? { stakes } : {}), ...(minCoins ? { minCoins } : {}) } });
  return { fake, c, entered, pressed, run: (/** @type {number} */ ms) => runFor(c, fake, ms) };
}

test('能打多大就打多大：每一將打完都回去重新挑，贏多了升、輸了降，從來不按「再玩一局」', async () => {
  const s = site({ coins: [1200, 1700, 3000, 3000, 900], stakes: 'max' });
  await s.run(70000);
  assert.deepEqual(s.entered.slice(0, 5), ['300/100', '500/200', '1000/500', '1000/500', '120/60']);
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

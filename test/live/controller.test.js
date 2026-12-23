// @ts-check
/** 主控：假牌桌會對點擊有反應，整個流程（看 → 決定 → 點 → 確認 → 改記憶）都走一遍。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createController } from '../../src/live/controller.js';
import { X, fakeTable, runFor, table, tiles } from './helpers.js';

/** 固定打某張的電腦 @param {Partial<import('../../src/live/decide.js').Brain>} o */
const brainOf = (o) => /** @type {import('../../src/live/decide.js').Brain} */ ({ turn: () => null, claim: () => ({ type: 'pass', reason: '測試' }), ...o });
const HAND = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 7p';

test('輪到自己：打出去、確認後才改記憶', async () => {
  let done = 0;
  const fake = fakeTable({
    look: (at) => (done && at >= done ? table({ hand: HAND.replace('1m ', '') + ' E', wall: 50 }) : table({ hand: HAND, drawn: 'E', wall: 50 })),
    onClick: (x, at) => { if (x === 3000) done = at + 200; },
  });
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf({ turn: () => ({ type: 'discard', tile: '1m', ready: false, fromDrawn: false }) }) });
  await c.tick();
  assert.equal(fake.clicks.length, 0, '第一張截圖還不動作，等畫面穩定');
  await c.tick();
  assert.deepEqual(fake.clicks.map((k) => k.x), [3000, 3000], '點兩下打出一萬');
  assert.equal(c.memory.tiles, null, '還沒確認，記憶不能改');
  await runFor(c, fake, 1500);
  assert.equal(fake.clicks.length, 2, '成功了就不重按');
  assert.deepEqual(c.memory.tiles, tiles(`${HAND.replace('1m ', '')} E`));
  assert.ok(fake.log.some((e) => e.t === 'confirm' && e.ok));
});

test('按了沒反應：重新找位置再按，最多三次；還是不行就記一筆、不改記憶', async () => {
  const fake = fakeTable({ look: () => table({ hand: HAND, drawn: 'E', wall: 50 }) });
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf({ turn: () => ({ type: 'discard', tile: '1m', ready: false, fromDrawn: false }) }) });
  await runFor(c, fake, 4000);
  assert.equal(fake.clicks.length, 6);
  assert.ok(fake.log.some((e) => e.t === 'confirm' && e.ok === false));
  assert.equal(c.memory.tiles, null);
  assert.equal(c.memory.pending, null);
});

test('報聽：先按聽、看到按下去了才打牌，打出去確認後才進入報聽狀態', async () => {
  let pressed = 0, out = 0;
  const fake = fakeTable({
    look: (at) => (out && at >= out ? table({ hand: `${HAND.replace('1m ', '')} E`, wall: 50, badges: at >= out + 500 ? [1, 0, 0, 0] : [0, 0, 0, 0] }) : table({ hand: HAND, drawn: 'E', wall: 50, prompt: 'turn', buttons: pressed && at >= pressed ? 'ready*' : 'ready' })),
    onClick: (x, at) => { if (x === X.ready) pressed = at + 200; if (x === 3000) out = at + 200; },
  });
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf({ turn: () => ({ type: 'discard', tile: '1m', ready: true, fromDrawn: false }) }) });
  await runFor(c, fake, 500);
  assert.equal(c.memory.ready, null, '打出去之前不算報聽');
  await runFor(c, fake, 1500);
  assert.deepEqual(fake.clicks.map((k) => k.x), [X.ready, 3000, 3000]);
  assert.deepEqual(c.memory.ready, { tiles: tiles(`${HAND.replace('1m ', '')} E`), melds: 0 });
});

test('只顯示建議：不點，同一個畫面只建議一次', async () => {
  const fake = fakeTable({ look: () => table({ hand: HAND, drawn: 'E', wall: 50 }), enabled: false });
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf({ turn: () => ({ type: 'discard', tile: '1m', ready: false, fromDrawn: false }) }) });
  await runFor(c, fake, 3000);
  assert.equal(fake.clicks.length, 0);
  assert.deepEqual(fake.shown, ['建議 打 一萬']);
  assert.equal(fake.log.filter((e) => e.t === 'decision').length, 1);
});

test('等你要不要吃碰：不重讀手牌，用記得的，看到第一張截圖就動作', async () => {
  let claim = false;
  const fake = fakeTable({ look: () => (claim ? table({ prompt: 'claim', buttons: 'pong pass', wall: 50 }) : table({ hand: HAND, wall: 50 })) });
  /** @type {any} */
  let got = null;
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf({ claim: (v) => { got = v.hand; return { type: 'pass' }; } }) });
  await runFor(c, fake, 600);
  claim = true;
  fake.asked.length = 0;
  await c.tick();
  assert.deepEqual(got, tiles(HAND));
  assert.ok(!fake.asked.some((w) => w.includes('hand')), '不能重讀手牌');
  assert.deepEqual(fake.clicks.map((k) => k.x), [X.pass]);
});

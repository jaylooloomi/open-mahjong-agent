// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveEffects } from '../../src/runtime/live-fx.js';
import { REPLAY_TIMING as T } from '../../src/runtime/replay.js';

/** @returns {any} */
const ui = () => ({});
/** @param {any} [request] @param {string} [phase] @returns {any} */
const obs = (request = null, phase = 'play') => ({ phase, request });

test('出牌放大圈：打出後停一下飛回牌河，落下後指標開始跳', () => {
  const fx = new LiveEffects();
  fx.observe([{ seq: 1, type: 'discard', seat: 2, tile: 40 }], 10, 'play');
  const a = ui();
  fx.apply(a, 10.2, { viewer: 0, observation: obs() });
  assert.equal(a.fx, true);
  assert.equal(a.discardPop.seat, 2);
  assert.equal(a.discardPop.flyIn, 1);
  assert.equal(a.discardPop.flyOut, null);
  const b = ui();
  fx.apply(b, 10 + T.popHold + 0.05, { viewer: 0, observation: obs() });
  assert.ok(b.discardPop.flyOut > 0 && b.discardPop.flyOut < 1);
  const c = ui();
  fx.apply(c, 10 + T.popHold + T.popLand + 0.5, { viewer: 0, observation: obs() });
  assert.equal(c.discardPop, undefined);
  assert.ok(c.pointerAge > 0.4);
});

test('輪到你決定吃碰時放大圈一直停著；被碰走就當場收起、沒有指標', () => {
  const fx = new LiveEffects();
  fx.observe([{ seq: 1, type: 'discard', seat: 3, tile: 40 }], 0, 'play');
  const claim = obs({ seat: 0, kind: 'claim', tile: 40 });
  const held = ui();
  fx.apply(held, 4, { viewer: 0, observation: claim });
  assert.equal(held.discardPop.flyOut, null);
  fx.observe([{ seq: 2, type: 'pong', seat: 0 }], 4.1, 'play');
  const after = ui();
  fx.apply(after, 4.2, { viewer: 0, observation: obs() });
  assert.equal(after.discardPop, undefined);
  assert.equal(after.pointerAge, undefined);
  assert.equal(after.callout.kind, 'pong');
});

test('吃碰槓聽與補花的大字：照影片的秒數收起，配牌時的補花不出字', () => {
  const fx = new LiveEffects();
  fx.observe([{ seq: 1, type: 'flower', seat: 1, tile: 140 }], 0, 'deal');
  const dealt = ui();
  fx.apply(dealt, 0.1, { viewer: 0, observation: obs() });
  assert.equal(dealt.callout, undefined);
  fx.observe([{ seq: 2, type: 'pong', seat: 1 }], 1, 'play');
  fx.observe([{ seq: 3, type: 'ready', seat: 2 }], 1.2, 'play');
  const both = ui();
  fx.apply(both, 1.3, { viewer: 0, observation: obs() });
  assert.equal(both.callout.kind, 'ready');
  assert.equal(both.otherCallouts[0].kind, 'pong');
  assert.ok(both.readyAges[2] > 0);
  const gone = ui();
  fx.apply(gone, 1 + T.calloutDelay + T.calloutSeconds + 0.01, { viewer: 0, observation: obs() });
  assert.equal(gone.otherCallouts, undefined);
});

test('別家的倒數圓盤從摸牌起算，你的回合不畫（你的是 ui.timer）', () => {
  const fx = new LiveEffects();
  fx.observe([{ seq: 1, type: 'draw', seat: 1 }], 0, 'play');
  const early = ui();
  fx.apply(early, 0.5, { viewer: 0, observation: obs() });
  assert.deepEqual(early.turnTimer, { seat: 1, seconds: 5 });
  const later = ui();
  fx.apply(later, T.firstTick + 1.5, { viewer: 0, observation: obs() });
  assert.equal(later.turnTimer.seconds, 3);
  assert.ok(fx.moving(1));
  fx.observe([{ seq: 2, type: 'draw', seat: 0 }], 2, 'play');
  const mine = ui();
  fx.apply(mine, 2.5, { viewer: 0, observation: obs() });
  assert.equal(mine.turnTimer, undefined);
});

test('你的提示列：新的一次請求從右邊滑進來，到位後不再位移', () => {
  const fx = new LiveEffects();
  /** @type {any} */
  const o = { phase: 'play', request: { seat: 0, kind: 'claim', tile: 40 }, wall: { remaining: 80 } };
  const first = /** @type {any} */ ({ promptMode: 'main' });
  fx.apply(first, 5, { viewer: 0, observation: o });
  assert.ok(first.promptOffset > 0.7);
  const mid = /** @type {any} */ ({ promptMode: 'main' });
  fx.apply(mid, 5.07, { viewer: 0, observation: o });
  assert.ok(mid.promptOffset > 0 && mid.promptOffset < first.promptOffset);
  const done = /** @type {any} */ ({ promptMode: 'main' });
  fx.apply(done, 5.5, { viewer: 0, observation: o });
  assert.equal(done.promptOffset, undefined);
});

test('聽牌之後你摸到的牌由一隻手拿著，摸到胡牌標 win', () => {
  const fx = new LiveEffects();
  fx.observe([{ seq: 1, type: 'draw', seat: 0 }], 3, 'play');
  /** @type {any} */
  const o = { phase: 'play', wall: { remaining: 50 }, request: { seat: 0, kind: 'turn', tile: null, options: [{ type: 'tsumo' }] }, seats: [{ ready: { declared: true }, drawn: 77 }] };
  const u = /** @type {any} */ ({ promptMode: 'main' });
  fx.apply(u, 3.2, { viewer: 0, observation: o });
  assert.equal(u.autoDraw.tile, 77);
  assert.equal(u.autoDraw.win, true);
  assert.ok(Math.abs(u.autoDraw.age - 0.2) < 1e-9);
  o.seats[0].ready.declared = false;
  const plain = /** @type {any} */ ({ promptMode: 'main' });
  fx.apply(plain, 3.3, { viewer: 0, observation: o });
  assert.equal(plain.autoDraw, undefined);
});

test('你打出之後手牌從打出前的樣子合攏，摸到的那張滑進去', () => {
  const fx = new LiveEffects();
  /** @type {any} */
  const before = { phase: 'play', request: null, seats: [{ hand: [1, 2, 3], drawn: 9 }] };
  fx.apply(/** @type {any} */ ({ promptMode: 'none' }), 1, { viewer: 0, observation: before });
  fx.observe([{ seq: 1, type: 'discard', seat: 0, tile: 2 }], 1.1, 'play');
  /** @type {any} */
  const after = { phase: 'play', request: null, seats: [{ hand: [1, 3, 9], drawn: null }] };
  const u = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(u, 1.1 + 4 / 59.711, { viewer: 0, observation: after });
  assert.deepEqual(u.handMotion.prevMain, [1, 2, 3]);
  assert.equal(u.handMotion.prevExtra, 9);
  assert.equal(u.handMotion.removed, 2);
  assert.ok(u.handMotion.closing > 0 && u.handMotion.closing < 1);
  const done = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(done, 1.5, { viewer: 0, observation: after });
  assert.equal(done.handMotion, undefined);
});

test('你碰之後手牌從喊之前的樣子逐格滑到新的位置', () => {
  const fx = new LiveEffects();
  /** @type {any} */
  const before = { phase: 'play', request: null, seats: [{ hand: [1, 2, 3, 4], drawn: null, melds: [] }] };
  fx.apply(/** @type {any} */ ({ promptMode: 'none' }), 1, { viewer: 0, observation: before });
  fx.observe([{ seq: 1, type: 'pong', seat: 0 }], 1.1, 'play');
  /** @type {any} */
  const after = { phase: 'play', request: null, seats: [{ hand: [3, 4], drawn: null, melds: [{}] }] };
  const u = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(u, 1.1 + 2 / 59.711, { viewer: 0, observation: after });
  assert.deepEqual(u.meldIn.prevMain, [1, 2, 3, 4]);
  assert.equal(u.meldIn.prevMelds, 0);
  assert.ok(u.meldIn.slide >= 0 && u.meldIn.slide <= 1);
  const done = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(done, 3, { viewer: 0, observation: after });
  assert.equal(done.meldIn, undefined);
});

test('你選起要打的牌：拿起到原位上方，手牌留空位、兩邊讓開', () => {
  const fx = new LiveEffects();
  /** @type {any} */
  const o = { phase: 'play', wall: { remaining: 60 }, request: { seat: 0, kind: 'turn', tile: null, options: [] }, seats: [{ hand: [1, 2, 3], drawn: 9, melds: [] }] };
  const first = /** @type {any} */ ({ promptMode: 'none', selectedTile: 2 });
  fx.apply(first, 2, { viewer: 0, observation: o });
  assert.equal(first.handMotion.lifted, 2);
  assert.equal(first.handMotion.spread, 0);
  assert.equal(first.drag.tile, 2);
  const later = /** @type {any} */ ({ promptMode: 'none', selectedTile: 2 });
  fx.apply(later, 2.05, { viewer: 0, observation: o });
  assert.ok(later.handMotion.spread > 0.4 && later.handMotion.spread < 0.6);
  const none = /** @type {any} */ ({ promptMode: 'none', selectedTile: null });
  fx.apply(none, 2.2, { viewer: 0, observation: o });
  assert.equal(none.handMotion, undefined);
});

test('貼圖：別家胡牌時傳，你想太久時上家傳「好久喔」，3 秒後收起', () => {
  const fx = new LiveEffects();
  /** @type {any} */
  const idle = { phase: 'play', request: null, seats: [] };
  fx.apply(/** @type {any} */ ({ promptMode: 'none' }), 0, { viewer: 0, observation: idle });
  fx.observe([{ seq: 7, type: 'win', seat: 2 }], 1, 'play');
  const won = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(won, 1.5, { viewer: 0, observation: idle });
  assert.equal(won.stickers.seat, 2);
  assert.equal(won.stickers.kinds.length, 3);
  const gone = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(gone, 4.5, { viewer: 0, observation: idle });
  assert.equal(gone.stickers, undefined);
  fx.observe([{ seq: 8, type: 'draw', seat: 0 }], 10, 'play');
  /** @type {any} */
  const mine = { phase: 'play', wall: { remaining: 40 }, request: { seat: 0, kind: 'turn', tile: null, options: [] }, seats: [] };
  const slow = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(slow, 19, { viewer: 0, observation: mine });
  assert.equal(slow.stickers.seat, 3);
  assert.equal(slow.stickers.kinds[0], 'long');
});

test('你從快速聊天傳的貼圖照樣三張一組顯示', () => {
  const fx = new LiveEffects();
  fx.send(0, ['play', 'come', 'tile'], 5);
  const u = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(u, 5.5, { viewer: 0, observation: /** @type {any} */ ({ phase: 'play', request: null, seats: [] }) });
  assert.deepEqual(u.stickers.kinds, ['play', 'come', 'tile']);
  assert.equal(u.stickers.seat, 0);
});

test('提示列：按下碰之後鈕一直暗著，收起時照原樣往右滑出；放棄是當格就滑、取消不算按著的鈕', () => {
  const fx = new LiveEffects();
  const claim = obs({ seat: 0, kind: 'claim', tile: 40 });
  const shown = () => ({ promptMode: 'main', buttons: { pong: true, cancel: true }, variants: [] });
  fx.apply(shown(), 1, { viewer: 0, observation: claim });
  fx.press('pong', 1.5);
  const held = /** @type {any} */ (shown());
  fx.apply(held, 1.6, { viewer: 0, observation: claim });
  assert.equal(held.pressed, 'pong');
  const start = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(start, 1.7, { viewer: 0, observation: obs() });
  assert.equal(start.promptMode, 'main');
  assert.equal(start.promptOffset ?? 0, 0);
  assert.equal(start.pressed, 'pong');
  assert.equal(start.promptLeaving, true);
  const mid = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(mid, 1.7 + T.claimBandOutDelay + T.bandOut / 2, { viewer: 0, observation: obs() });
  assert.ok(Math.abs(mid.promptOffset - 0.5) < 1e-6);
  const gone = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(gone, 1.7 + T.claimBandOutDelay + T.bandOut + 0.01, { viewer: 0, observation: obs() });
  assert.equal(gone.promptMode, 'none');
  assert.equal(fx.moving(3), false);

  // 放棄：取消鈕按下後當格起滑、不帶 promptLeaving
  fx.apply(shown(), 5, { viewer: 0, observation: obs({ seat: 0, kind: 'claim', tile: 41 }) });
  fx.press('cancel', 5.5);
  const pass = /** @type {any} */ ({ promptMode: 'none' });
  fx.apply(pass, 5.5, { viewer: 0, observation: obs() });
  assert.equal(pass.promptMode, 'main');
  assert.equal(pass.promptLeaving, undefined);
  assert.equal(pass.pressed, undefined);
});

test('別家手切：打出那一格留空格，照影片的時間合攏；摸切時沒有空格', () => {
  const fx = new LiveEffects();
  const seat = (/** @type {number} */ count, /** @type {boolean} */ drawn) => ({ seat: 1, hand: null, drawn: null, concealedCount: count, hasDrawnTile: drawn, melds: [] });
  /** @type {any} */
  const before = { phase: 'play', request: null, seats: [{ seat: 0, hand: [], drawn: null, melds: [] }, seat(17, true)] };
  fx.apply(/** @type {any} */ ({ promptMode: 'none' }), 1, { viewer: 0, observation: before });
  fx.observe([{ seq: 1, type: 'discard', seat: 1, tile: 40, data: { ready: false, fromDrawn: false, slot: 7 } }], 1.1, 'play');
  /** @type {any} */
  const after = { phase: 'play', request: null, seats: [{ seat: 0, hand: [], drawn: null, melds: [] }, seat(16, false)] };
  const at = (/** @type {number} */ t) => {
    const u = /** @type {any} */ ({ promptMode: 'none' });
    fx.apply(u, t, { viewer: 0, observation: after });
    return u.rackMotion;
  };
  const gap = at(1.1 + 10 / 59.711);
  assert.equal(gap.seat, 1);
  assert.equal(gap.slot, 7);
  assert.equal(gap.before.concealedCount, 17);
  assert.equal(gap.progress, 0, '合攏前空格留著');
  const mid = at(1.1 + 31 / 59.711);
  assert.ok(mid.progress > 0.4 && mid.progress < 0.6, `第 31 格約走一半，實際 ${mid.progress}`);
  assert.equal(at(1.1 + T.rackCloseTo + 0.01), undefined, '合攏完就沒有動畫');
});

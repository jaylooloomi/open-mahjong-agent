// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync, inflateSync } from 'node:zlib';
import * as G from '../../src/assist/geometry.js';
import { decodePng, dot, normalize } from '../../src/assist/image.js';
import { claimRequest, litButtons, turnRequest } from '../../src/assist/legal.js';
import { EMPTY, Templates } from '../../src/assist/recognize.js';
import { Tracker } from '../../src/assist/tracker.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';
import * as L from '../../src/view/layout.js';

/** 做一張 RGBA PNG（不壓縮的濾波 0） @param {number} w @param {number} h @param {(x:number, y:number) => number[]} px */
function makePng(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) px(x, y).forEach((v, c) => { raw[y * (w * 4 + 1) + 1 + x * 4 + c] = v; });
  }
  const chunk = (/** @type {string} */ type, /** @type {Buffer} */ data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('decodePng 解出 RGBA 像素', () => {
  const img = decodePng(makePng(3, 2, (x, y) => [x * 10, y * 20, 5, 255]), (b) => inflateSync(b));
  assert.equal(img.width, 3);
  assert.equal(img.height, 2);
  assert.deepEqual([...img.data.subarray((1 * 3 + 2) * 4, (1 * 3 + 2) * 4 + 4)], [20, 20, 5, 255]);
});

test('normalize 之後自己跟自己的相關係數是 1、跟亮度平移無關', () => {
  const a = normalize(Float32Array.from([0.1, 0.5, 0.9, 0.3]));
  const b = normalize(Float32Array.from([0.3, 0.7, 1.1, 0.5]));
  assert.ok(Math.abs(dot(a, a) - 1) < 1e-6);
  assert.ok(Math.abs(dot(a, b) - 1) < 1e-6);
});

test('geometry 跟畫面版面同一份公式', () => {
  const r = G.riverSlots(1, 3, 0);
  assert.equal(r.length, 3);
  assert.equal(r[0].x, L.RIVER_GRIDS[1].x);
  assert.equal(r[1].x, L.RIVER_GRIDS[1].x + L.RIVER_GRIDS[1].dx);
  const hand = G.handSlots(1, 13);
  assert.equal(hand.length, 13);
  assert.equal(hand[12].x, L.handSlotX(15));
  // 平躺的牌：牌面四角落在副露的四邊形上
  const q = L.meldQuad(3, 0, 0);
  const s = G.opponentMeldSlot(3, 0, 0);
  assert.equal(s.kind, 'affine');
  assert.deepEqual(s.kind === 'affine' && s.P0, q.farInner);
});

test('Templates 存成 JSON 再讀回來，分類結果一樣', () => {
  const v1 = normalize(Float32Array.from({ length: 420 }, (_, i) => Math.sin(i)));
  const v2 = normalize(Float32Array.from({ length: 420 }, (_, i) => Math.cos(i * 3)));
  const T = new Templates({ hand: { labels: ['1m', EMPTY], vecs: [v1, v2] } });
  const back = Templates.fromJSON(JSON.parse(JSON.stringify(T.toJSON())));
  assert.equal(back.classify('hand', v1).label, '1m');
  assert.equal(back.classify('hand', v2).label, EMPTY);
});

/** 一張辨識結果（只填會用到的） @param {Partial<import('../../src/assist/recognize.js').ScreenState>} o */
const screen = (o) => /** @type {import('../../src/assist/recognize.js').ScreenState} */ ({
  hand: [], drawn: null, melds: [[], [], [], []], flowers: [[], [], [], []], rivers: [[], [], [], []], pop: null, minScore: 1, marks: { counter: '50', dealer0: '莊' }, ...o,
});

test('Tracker：牌河變長就記下打牌，被碰走的那張標成 claimed', () => {
  const t = new Tracker();
  t.update(screen({ rivers: [['1m'], ['E'], [], []] }));
  t.update(screen({ rivers: [['1m'], ['E'], ['9p'], []] }));
  // 上家（位置 3）碰了對家打的九筒：對家牌河少一張、上家多一組
  t.update(screen({ rivers: [['1m'], ['E'], [], []], melds: [[], [], [], [['9p', '9p', '9p']]] }));
  assert.deepEqual(t.discards[2].map((d) => d.claimed), [true]);
  const obs = t.observation();
  assert.equal(obs.seats[3].melds[0].type, 'pong');
  assert.equal(obs.seats[3].melds[0].fromSeat, 2);
});

test('Tracker：聽牌圓章出現時，那家最近打的那張是宣告牌', () => {
  const t = new Tracker();
  t.update(screen({ rivers: [[], ['3s', '7m'], [], []] }));
  t.update(screen({ rivers: [[], ['3s', '7m'], [], []], marks: { counter: '49', dealer0: '莊', badge1: '聽' } }));
  assert.equal(t.ready[1], true);
  assert.deepEqual(t.discards[1].map((d) => d.readyDeclared), [false, true]);
});

test('Tracker：剩餘張數變多就換局', () => {
  const t = new Tracker();
  t.update(screen({ rivers: [['1m'], [], [], []], marks: { counter: '20', dealer0: '莊' } }));
  const before = t.handNumber;
  t.update(screen({ rivers: [['1m'], [], [], []], marks: { counter: '60', dealer0: '莊' } }));
  assert.equal(t.handNumber, before + 1);
});

test('turnRequest：手牌 17 張才算輪到你，吃了之後不能打同一張', () => {
  const t = new Tracker();
  const hand = ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '1p', '2p', '3p', '4p', '5p', '6p', '9s'];
  t.update(screen({ hand, drawn: 'E' }));
  const req = turnRequest(t.observation(), null);
  assert.ok(req);
  assert.equal(req.kind, 'turn');
  assert.ok(req.options.some((o) => o.type === 'discard'));
  const fewer = new Tracker();
  fewer.update(screen({ hand }));
  assert.equal(turnRequest(fewer.observation(), null), null, '16 張還沒摸牌');
  const after = turnRequest(t.observation(), { kind: 'chow', claimed: kindFromLabel('E'), base: kindFromLabel('E') });
  assert.ok(after && after.options.every((o) => o.type !== 'discard' || o.tile >> 2 !== kindFromLabel('E')));
});

test('claimRequest：上家打的牌才能吃，碰要有兩張', () => {
  const t = new Tracker();
  t.update(screen({ hand: ['2m', '3m', '5p', '5p', '1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', 'E'], rivers: [[], [], [], ['4m']] }));
  const obs = t.observation();
  const fromLeft = claimRequest(obs, 3, kindFromLabel('4m') * 4);
  assert.ok(fromLeft && fromLeft.options.some((o) => o.type === 'chow'));
  assert.equal(claimRequest(obs, 2, kindFromLabel('4m') * 4), null, '對家打的不能吃');
  const pong = claimRequest(obs, 1, kindFromLabel('5p') * 4);
  assert.ok(pong && pong.options.some((o) => o.type === 'pong'));
});

test('litButtons：只算亮著的鈕', () => {
  const lit = litButtons(screen({ marks: { 'btn.chow': '吃-', 'btn.pong': '碰', 'btn.win': '胡-', cancel: '取消' } }));
  assert.deepEqual([...lit].sort(), ['cancel', 'pong']);
});

test('Tracker：可以碰時，最後一張捨牌是放大圈上的牌（就算還沒記進牌河）', () => {
  const t = new Tracker();
  const hand = ['1m', '2m', '4m', '7m', '8m', '9m', '3p', '4p', '5p', '6p', '1s', '2s', '8s', '9s', 'N', 'N'];
  t.update(screen({ hand, rivers: [[], [], ['W'], []] }));
  t.update(screen({ hand, rivers: [[], [], ['W'], []], pop: { position: 2, label: 'N' } }));
  const obs = t.observation();
  assert.deepEqual(obs.lastDiscard && { seat: obs.lastDiscard.seat, kind: kindOf(obs.lastDiscard.tile) }, { seat: 2, kind: kindFromLabel('N') });
  const req = claimRequest(obs, 2, /** @type {any} */ (obs.lastDiscard).tile);
  assert.ok(req && req.options.some((o) => o.type === 'pong'));
});

test('Tracker：吃碰前那張沒進過穩定畫面的牌河，用最後看到的放大圈補進去並標成被拿走', () => {
  const t = new Tracker();
  const base = (/** @type {any} */ o) => ({ hand: [], drawn: null, melds: [[], [], [], []], flowers: [[], [], [], []], rivers: [[], ['E'], [], []], pop: null, minScore: 1, marks: { counter: '50' }, ...o });
  t.update(/** @type {any} */ (base({})));
  t.seePop(/** @type {any} */ (base({ pop: { position: 1, label: '5m' } })));
  t.update(/** @type {any} */ (base({ melds: [[], [], [['5m', '5m', '5m']], []] })));
  const obs = t.observation();
  assert.deepEqual(obs.seats[1].discards.map((d) => [kindOf(d.tile), d.claimed]), [[kindFromLabel('E'), false], [kindFromLabel('5m'), true]]);
  assert.equal(obs.seats[2].melds[0].fromSeat, 1);
});

test('Tracker：換局後莊家還是同一家就連莊加 1，換莊歸 0；圈風讀狀態列第一個字', () => {
  const t = new Tracker();
  const frame = (/** @type {number} */ dealer, /** @type {number} */ counter, /** @type {string[][]} */ rivers) => /** @type {any} */ ({
    hand: [], drawn: null, melds: [[], [], [], []], flowers: [[], [], [], []], rivers, pop: null, minScore: 1,
    marks: { counter: String(counter), 'round.wind': '南', dealer0: dealer === 0 ? '莊' : EMPTY, dealer1: dealer === 1 ? '莊' : EMPTY, dealer2: EMPTY, dealer3: EMPTY },
  });
  t.update(frame(1, 40, [['E'], ['S'], [], []]));
  assert.equal(t.observation().match.dealerStreak, 0);
  assert.equal(t.observation().match.roundWind, 1);
  t.update(frame(1, 60, [[], [], [], []])); // 換局，同一家坐莊
  assert.equal(t.observation().match.dealerStreak, 1);
  t.update(frame(1, 30, [['E'], [], [], []]));
  t.update(frame(0, 60, [[], [], [], []])); // 換局，換莊
  assert.equal(t.observation().match.dealerStreak, 0);
});

test('Tracker：花同一局只會變多，畫面上被蓋住變少時保留之前看到的', () => {
  const t = new Tracker();
  const frame = (/** @type {string[]} */ f0) => /** @type {any} */ ({
    hand: [], drawn: null, melds: [[], [], [], []], flowers: [f0, [], [], []], rivers: [['E'], [], [], []], pop: null, minScore: 1, marks: { counter: '50' },
  });
  t.update(frame(['f1', 'f6', 'f2']));
  t.update(frame(['f1']));
  assert.equal(t.observation().seats[0].flowers.length, 3);
});

test('Tracker：牌河最後一張被倒數蓋住、少讀一張時，不刪掉記住的牌；沒被蓋住才照畫面刪', () => {
  const t = new Tracker();
  t.update(screen({ rivers: [[], ['3s', '7m', 'W'], [], []] }));
  t.update(screen({ rivers: [[], ['3s', '7m'], [], []], riverCut: [0, 1, 0, 0] }));
  assert.equal(t.discards[1].length, 3);
  t.update(screen({ rivers: [[], ['3s', '7m'], [], []], riverCut: [0, 0, 0, 0] }));
  assert.equal(t.discards[1].length, 2);
});

test('turnRequest：聽牌後摸到第四張，槓完聽的牌不變就可以暗槓；會改變聽牌就不行', () => {
  const t = new Tracker();
  t.update(screen({ hand: ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '1p', '2p', '3p', 'N', 'N', 'N', '9s'], drawn: 'N' }));
  const obs = t.observation();
  obs.seats[0].ready.declared = true;
  const req = turnRequest(obs, null);
  assert.ok(req && req.options.some((o) => o.type === 'concealedKong' && o.kind === kindFromLabel('N')));
  // 3m 4m 5m 5m 5m 聽 3m6m（及 2m5m…）：槓 5m 會改變聽牌
  const u = new Tracker();
  u.update(screen({ hand: ['3m', '4m', '5m', '5m', '5m', '1p', '2p', '3p', '4p', '5p', '6p', '7s', '8s', '9s', 'E', 'E'], drawn: '5m' }));
  const o2 = u.observation();
  o2.seats[0].ready.declared = true;
  const r2 = turnRequest(o2, null);
  assert.ok(r2 && !r2.options.some((o) => o.type === 'concealedKong'));
});

test('Tracker：吃碰後自家牌河被蓋住看不到打牌，之後看到剛摸的牌就清掉「剛吃碰」', () => {
  const t = new Tracker();
  t.update(screen({ hand: ['1m'], rivers: [[], ['E'], [], ['9p']] }));
  t.update(screen({ hand: ['1m'], rivers: [[], ['E'], [], []], melds: [[['9p', '9p', '9p']], [], [], []] }));
  assert.ok(t.myClaim);
  const covered = Array(30).fill('?');
  t.update(screen({ hand: ['1m'], rivers: [covered, ['E'], [], []], melds: [[['9p', '9p', '9p']], [], [], []] }));
  assert.ok(t.myClaim, '還沒摸牌前保留');
  t.update(screen({ hand: ['1m'], drawn: '2m', rivers: [covered, ['E'], [], []], melds: [[['9p', '9p', '9p']], [], [], []] }));
  assert.equal(t.myClaim, null);
});

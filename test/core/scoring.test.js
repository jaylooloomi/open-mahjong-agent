import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitingKinds } from '../../src/core/analysis.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { computePayments, dealerTaiFor, scoreFlowerWin, scoreWin } from '../../src/core/taiwan/scoring.js';
import { countsOf, kindFromLabel, parseKinds } from '../../src/core/tiles.js';

const rules = createRules();
const k = (label) => kindFromLabel(label);

/**
 * 建立計台情境。hand 是胡牌後的暗手（含胡的那張），melds 例如 ['pong 555p', 'chow 123s', 'kong EEEE concealed']。
 */
function ctx({ hand, win, melds = [], flowers = '', seatWind = 0, roundWind = 0, winType = 'ron', ready = {}, opening = null, kongBloom = false, lastTile = false, lastDiscard = false }) {
  const meldKinds = melds.map((text) => {
    const [type, tiles, kong] = text.split(' ');
    return { type, kong: type === 'kong' ? (kong ?? 'exposed') : null, kinds: parseKinds(tiles).sort((a, b) => a - b) };
  });
  const concealed = countsOf(parseKinds(hand));
  const before = Uint8Array.from(concealed);
  before[k(win)]--;
  return {
    rules, concealed, winKind: k(win), melds: meldKinds,
    flowerKinds: flowers ? parseKinds(flowers) : [], seatWind, roundWind, winType,
    kongBloom, lastTile, lastDiscard, opening,
    ready: { declared: false, earth: false, ...ready },
    waitsBefore: waitingKinds(before, 5 - meldKinds.length),
  };
}

const names = (score) => score.items.map((i) => `${i.name}:${i.tai}`).sort();

test('門清自摸取代門清與自摸', () => {
  const s = scoreWin(ctx({ hand: '123m 456m 789m 234p 567s 99s', win: '9s', winType: 'tsumo' }));
  assert.ok(names(s).includes('門清自摸:3'));
  assert.ok(!names(s).some((n) => n.startsWith('門清:') || n.startsWith('自摸:')));
});

test('平胡：無字無花、全順子、兩面聽、非自摸', () => {
  const s = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '6s', melds: [] }));
  assert.ok(names(s).includes('平胡:2'), names(s).join());
  assert.ok(names(s).includes('門清:1'));
  // 自摸不算平胡
  assert.ok(!names(scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '6s', winType: 'tsumo' }))).includes('平胡:2'));
  // 有花不算平胡
  assert.ok(!names(scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '6s', flowers: 'f2' }))).includes('平胡:2'));
  // 邊張（12 聽 3）不算平胡，且只聽一張計邊張
  const edge = scoreWin(ctx({ hand: '123m 456m 789m 234p 123s 99p', win: '3s' }));
  assert.ok(!names(edge).includes('平胡:2'));
  assert.ok(names(edge).includes('邊張:1'), names(edge).join());
});

test('中洞與單吊', () => {
  const middle = scoreWin(ctx({ hand: '123m 456m 789m 234p 789s EE', win: '8s' }));
  assert.ok(names(middle).includes('中洞:1'), names(middle).join());
  const single = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s EE', win: 'E' }));
  assert.ok(names(single).includes('單吊:1'), names(single).join());
});

test('碰碰胡、三暗刻（胡別人打的那組不算暗刻）', () => {
  const s = scoreWin(ctx({ hand: '111m 999p 555s 77s', win: '7s', melds: ['pong 222p', 'pong 333s'] }));
  assert.ok(names(s).includes('碰碰胡:4'), names(s).join());
  assert.ok(names(s).includes('三暗刻:2'), names(s).join());
  const ron = scoreWin(ctx({ hand: '111m 999p 555s 77s', win: '5s', melds: ['pong 222p', 'pong 333s'] }));
  assert.ok(!names(ron).includes('三暗刻:2'), '放槍補成的刻子不算暗刻');
});

test('清一色、湊一色、字一色（字一色不計碰碰胡）', () => {
  assert.ok(names(scoreWin(ctx({ hand: '123m 234m 456m 678m 789m 99m', win: '9m' }))).includes('清一色:8'));
  assert.ok(names(scoreWin(ctx({ hand: '123m 234m 456m 678m EEE 99m', win: '9m' }))).includes('湊一色:4'));
  const honors = scoreWin(ctx({ hand: 'EEE SSS WWW CCC FFF PP', win: 'P' }));
  assert.ok(names(honors).includes('字一色:8'));
  assert.ok(!names(honors).includes('碰碰胡:4'));
});

test('三元、四喜與風台', () => {
  const big = scoreWin(ctx({ hand: 'CCC FFF PPP 123m 456p 99s', win: '9s' }));
  assert.ok(names(big).includes('大三元:8'));
  assert.ok(!names(big).some((n) => /^(紅中|青發|白板):/.test(n)));
  const small = scoreWin(ctx({ hand: 'CCC FFF PP 123m 456p 789s', win: '9s' }));
  assert.ok(names(small).includes('小三元:4'), names(small).join());
  assert.ok(!names(small).some((n) => /^(紅中|青發|白板):/.test(n)));
  const one = scoreWin(ctx({ hand: 'CCC PPP 123m 456p 789s 99s', win: '9s' }));
  assert.ok(names(one).includes('紅中:1') && names(one).includes('白板:1'), names(one).join());
  const winds = scoreWin(ctx({ hand: 'EEE SSS WWW NNN 123m 99s', win: '9s' }));
  assert.ok(names(winds).includes('大四喜:16'));
  assert.ok(!names(winds).some((n) => n.includes('風牌')));
  const seat = scoreWin(ctx({ hand: 'SSS 123m 456m 789p 234s 99s', win: '9s', seatWind: 1, roundWind: 1 }));
  assert.ok(names(seat).includes('南風牌:2'), names(seat).join());
  const roundOnly = scoreWin(ctx({ hand: 'EEE 123m 456m 789p 234s 99s', win: '9s', seatWind: 2, roundWind: 0 }));
  assert.ok(names(roundOnly).includes('東風牌:1'), names(roundOnly).join());
  const other = scoreWin(ctx({ hand: 'NNN 123m 456m 789p 234s 99s', win: '9s', seatWind: 2, roundWind: 0 }));
  assert.ok(!names(other).some((n) => n.includes('風牌')), '非圈風也非門風的風刻不計台');
});

test('花牌與花槓', () => {
  const s = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', flowers: 'f1 f5 f2', seatWind: 0 }));
  assert.ok(names(s).includes('花牌:2'), names(s).join());
  const set = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', flowers: 'f1 f2 f3 f4', seatWind: 2 }));
  assert.ok(names(set).includes('花槓:2'), names(set).join());
  assert.ok(!names(set).some((n) => n.startsWith('花牌')));
});

test('全求人與半求人不另計單吊', () => {
  const melds = ['chow 123m', 'pong 555p', 'chow 789s', 'pong EEE', 'chow 234p'];
  const all = scoreWin(ctx({ hand: '99s', win: '9s', melds }));
  assert.ok(names(all).includes('全求人:2'));
  assert.ok(!names(all).includes('單吊:1'));
  const half = scoreWin(ctx({ hand: '99s', win: '9s', melds, winType: 'tsumo' }));
  assert.ok(names(half).includes('半求人:1'));
  assert.ok(names(half).includes('自摸:1'));
});

test('天胡、地胡、人胡；地聽', () => {
  const heavenly = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', winType: 'tsumo', opening: 'heavenly' }));
  assert.deepEqual(names(heavenly), ['天胡:24']);
  const human = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', opening: 'human' }));
  assert.ok(names(human).includes('人胡:8'));
  const earth = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', winType: 'tsumo', ready: { declared: true, earth: true } }));
  assert.ok(names(earth).includes('地聽:4') && names(earth).includes('自摸:2'));
  assert.ok(!names(earth).some((n) => n.startsWith('門清') || n.startsWith('聽牌')));
  const plain = scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', ready: { declared: true } }));
  assert.ok(names(plain).includes('聽牌:1'));
});

test('槓上開花、海底撈月、搶槓', () => {
  assert.ok(names(scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', winType: 'tsumo', kongBloom: true }))).includes('槓上開花:1'));
  assert.ok(names(scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', winType: 'tsumo', lastTile: true }))).includes('海底撈月:1'));
  assert.ok(names(scoreWin(ctx({ hand: '123m 456m 789m 234p 678s 99s', win: '9s', winType: 'robKong' }))).includes('搶槓:1'));
});

test('八仙過海、七搶一與配牌花胡', () => {
  assert.equal(scoreFlowerWin(rules, 'eightFlowers', false).tai, 8);
  assert.equal(scoreFlowerWin(rules, 'robFlower', true).tai, 12);
});

test('付款：底 + 台 × 每台，莊家參與才加莊家台', () => {
  assert.equal(dealerTaiFor(rules, 0), 1);
  assert.equal(dealerTaiFor(rules, 2), 5);
  const ron = computePayments({ winner: 1, loser: 2, tai: 3, dealer: 0, dealerTai: 1, base: 500, perTai: 200 });
  assert.deepEqual(ron, [{ from: 2, to: 1, tai: 3, amount: 1100 }]);
  const tsumo = computePayments({ winner: 1, loser: null, tai: 3, dealer: 0, dealerTai: 3, base: 500, perTai: 200 });
  assert.deepEqual(tsumo.map((p) => [p.from, p.tai, p.amount]), [[0, 6, 1700], [2, 3, 1100], [3, 3, 1100]]);
  const dealerWin = computePayments({ winner: 0, loser: null, tai: 1, dealer: 0, dealerTai: 1, base: 100, perTai: 50 });
  assert.ok(dealerWin.every((p) => p.tai === 2 && p.amount === 200));
});

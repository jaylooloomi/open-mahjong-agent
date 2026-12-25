import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HandEngine } from '../../src/core/taiwan/engine.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';
import { autoplayUntil, checkInvariants, discardOf, has, newHand, optionsOf, randomAgent } from './helpers.js';

const K = (label) => kindFromLabel(label);
const names = (result) => result.items.map((i) => `${i.name}:${i.tai}`);

test('開局：配 16 張、補花從牌尾、莊家摸第 17 張', () => {
  const engine = newHand({ hands: ['123456789m 123456p f1'], draws: 'E', back: '7p' });
  checkInvariants(engine);
  const dealer = engine.players[0];
  assert.equal(dealer.flowers.length, 1);
  assert.equal(kindOf(dealer.flowers[0]), K('f1'));
  assert.ok(dealer.hand.some((id) => kindOf(id) === K('7p')), '補到牌尾的 7p');
  assert.equal(kindOf(dealer.drawn), K('E'));
  assert.equal(engine.phase, 'turn');
  const types = engine.drainEvents().map((e) => e.type);
  assert.deepEqual(types.slice(0, 5), ['handStart', 'deal', 'deal', 'deal', 'deal']);
  assert.deepEqual(types.slice(5), ['flower', 'draw', 'draw']);
  for (const p of engine.players.slice(1)) assert.equal(p.hand.length, 16);
});

// 情境：莊家打 5p。下家可吃（345p / 456p），對家可碰，上家單釣 5p 可胡。
const claimScenario = {
  hands: [
    '5p 11m 22m 33m 44m 55m 66m 7m 2s 3s',
    '46p 123p 99m 88m 67s FF PP N',
    '55p 789p 789s EE SS WW CC',
    '123m 456m 789m 123s 456s 5p',
  ],
  draws: '9s',
};

test('叫牌選項：吃只給下家、碰給有兩張的人、胡給聽這張的人', () => {
  const engine = newHand(claimScenario);
  engine.submit(0, discardOf(engine, 0, '5p'));
  assert.equal(engine.phase, 'claim');
  assert.deepEqual(optionsOf(engine, 1).map((o) => o.type + (o.base ?? '')).sort(), ['chow11', 'chow12', 'pass']);
  assert.ok(has(engine, 2, { type: 'pong' }) && !has(engine, 2, { type: 'kong' }));
  assert.ok(has(engine, 3, { type: 'ron' }) && !has(engine, 3, { type: 'pong' }));
  checkInvariants(engine);
});

test('碰優先於吃；放棄胡牌的人進入過水', () => {
  const engine = newHand(claimScenario);
  engine.submit(0, discardOf(engine, 0, '5p'));
  engine.submit(1, { type: 'chow', base: K('4p') });
  engine.submit(2, { type: 'pong' });
  engine.submit(3, { type: 'pass' });
  assert.equal(engine.phase, 'turn');
  assert.equal(engine.turn.seat, 2);
  assert.equal(engine.players[2].melds[0].type, 'pong');
  assert.equal(engine.players[0].discards[0].claimed, true);
  assert.equal(engine.players[3].passedWin, true);
  assert.ok(!optionsOf(engine, 2).some((o) => o.type === 'tsumo'), '碰後不能自摸');
  checkInvariants(engine);
  // 過水期間不能胡別人打的牌
  const claims = engine.computeClaimOptions(engine.players[0].discards[0].tile, 0);
  assert.ok(!(claims.get(3) ?? []).some((o) => o.type === 'ron'));
});

test('胡優先於碰；胡莊家首捨為人胡', () => {
  const engine = newHand(claimScenario);
  engine.submit(0, discardOf(engine, 0, '5p'));
  engine.submit(2, { type: 'pong' });
  engine.submit(1, { type: 'pass' });
  engine.submit(3, { type: 'ron' });
  assert.equal(engine.phase, 'end');
  const r = engine.result;
  assert.equal(r.winner, 3);
  assert.equal(r.loser, 0);
  assert.equal(r.winType, 'ron');
  assert.ok(names(r).includes('人胡:8'), names(r).join());
  assert.equal(r.deltas.reduce((a, b) => a + b, 0), 0);
  // 莊家放槍：多付莊家台
  assert.equal(r.payments[0].tai, r.tai + 1);
  checkInvariants(engine);
});

test('吃後不能打同絡（吃 5p 成 345p 時不能打 5p、2p）', () => {
  const engine = newHand(claimScenario);
  engine.submit(0, discardOf(engine, 0, '5p'));
  engine.submit(1, { type: 'chow', base: K('3p') });
  engine.submit(2, { type: 'pass' });
  engine.submit(3, { type: 'pass' });
  assert.equal(engine.turn.seat, 1);
  const req = engine.pending()[0];
  const forbiddenKinds = req.forbiddenDiscards.map(kindOf);
  assert.deepEqual(forbiddenKinds, [K('2p')]);
  assert.ok(!req.options.some((o) => o.type === 'discard' && kindOf(o.tile) === K('2p')));
  checkInvariants(engine);
});

test('一炮多響只算最靠近放槍者的一家（攔胡）', () => {
  const engine = newHand({
    hands: [
      '5p 99p 88p 66s 44s FF PP 2p 3p 4p',
      '123m 456m 789m 123s 456s 5p',
      '11s 22s 33s EE SS WW CC NN',
      '123m 456m 789m 789p 789s 5p',
    ],
    draws: '1p',
  });
  engine.submit(0, discardOf(engine, 0, '5p'));
  engine.submit(3, { type: 'ron' });
  engine.submit(1, { type: 'ron' });
  assert.equal(engine.result.winner, 1);
  assert.equal(engine.players[3].passedWin, false, '被攔胡的人不算過水');
});

test('不能明槓上家的牌，其他家可以', () => {
  const fromUpper = newHand({ hands: ['W', 'WWW'], draws: 'E' });
  fromUpper.submit(0, discardOf(fromUpper, 0, 'W'));
  assert.ok(has(fromUpper, 1, { type: 'pong' }));
  assert.ok(!has(fromUpper, 1, { type: 'kong' }));
  const fromOther = newHand({ hands: ['W', '', 'WWW'], draws: 'E' });
  fromOther.submit(0, discardOf(fromOther, 0, 'W'));
  assert.ok(has(fromOther, 2, { type: 'kong' }));
  fromOther.submit(2, { type: 'kong' });
  checkInvariants(fromOther);
  assert.equal(fromOther.reserve, 17, '每槓多留一張');
  assert.equal(fromOther.turn.seat, 2);
  assert.equal(fromOther.turn.replacement, true);
});

test('暗槓後摸槓尾自摸：槓上開花', () => {
  const engine = newHand({ hands: ['EEE 123m 456m 789m 123p 9s'], draws: 'E', back: '9s' });
  assert.ok(has(engine, 0, { type: 'concealedKong', kind: K('E') }));
  engine.submit(0, { type: 'concealedKong', kind: K('E') });
  checkInvariants(engine);
  assert.ok(has(engine, 0, { type: 'tsumo' }));
  engine.submit(0, { type: 'tsumo' });
  const r = engine.result;
  assert.deepEqual(names(r).sort(), ['門清自摸:3', '東風牌:2', '槓上開花:1', '單吊:1'].sort());
  assert.equal(r.tai, 7);
  assert.ok(r.payments.every((p) => p.amount === 100 + (7 + 1) * 50), '莊家自摸，三家各付莊家台');
  assert.equal(r.deltas[0], 3 * 500);
});

test('加槓可被搶槓；過水在自己打牌後解除', () => {
  const engine = newHand({
    hands: [
      '5s 11p 22p 33p 77p 88p 99p FF P',
      '1m 2m 3m 4m 5m 6m 7m 8m 9m 4p 5p 6p 99s 8s C',
      '55s 11s 22s 3p 4p 6p 7p C S W N P E',
      '123m 456m 789m 123p EE 46s',
    ],
    draws: 'P N W S 5s',
  });
  engine.submit(0, discardOf(engine, 0, '5s'));
  assert.ok(has(engine, 3, { type: 'ron' }));
  engine.submit(2, { type: 'pong' });
  engine.submit(3, { type: 'pass' });
  assert.equal(engine.players[3].passedWin, true);
  engine.submit(2, discardOf(engine, 2, 'C'));
  autoplayUntil(engine, (e) => e.phase === 'turn' && e.turn.seat === 2);
  assert.equal(engine.players[3].passedWin, false);
  assert.ok(has(engine, 2, { type: 'addedKong', kind: K('5s') }));
  engine.submit(2, { type: 'addedKong', kind: K('5s') });
  assert.equal(engine.phase, 'robKong');
  checkInvariants(engine);
  engine.submit(3, { type: 'ron' });
  const r = engine.result;
  assert.equal(r.winType, 'robKong');
  assert.equal(r.loser, 2);
  assert.ok(names(r).includes('搶槓:1'));
  assert.ok(names(r).includes('中洞:1'));
  assert.equal(engine.players[2].melds[0].type, 'pong', '被搶的槓退回碰');
  checkInvariants(engine);
});

test('閒家首捨宣告聽牌為地聽；聽牌後只能打摸進來的牌', () => {
  const engine = newHand({ hands: ['', '123m 456m 789m 123p 456p E'], draws: 'N W S' });
  autoplayUntil(engine, (e) => e.phase === 'turn' && e.turn.seat === 1);
  engine.submit(1, discardOf(engine, 1, 'W', true));
  assert.deepEqual(engine.players[1].ready, { declared: true, earth: true });
  autoplayUntil(engine, (e) => e.phase === 'turn' && e.turn.seat === 1);
  const discards = optionsOf(engine, 1).filter((o) => o.type === 'discard');
  assert.equal(discards.length, 1);
  assert.equal(discards[0].tile, engine.players[1].drawn);
});

test('流局：剩 16 張（每槓再多留一張）時結束', () => {
  const engine = new HandEngine({ rules: createRules(), seed: 'exhaust-1' });
  engine.start();
  autoplayUntil(engine, () => false, 2000);
  assert.equal(engine.result.type, 'draw');
  assert.equal(engine.remaining, engine.reserve);
  assert.deepEqual(engine.result.deltas, [0, 0, 0, 0]);
});

test('七搶一：開局補花時湊滿七張搶第八張（含配牌花胡）', () => {
  const engine = newHand({ hands: ['f1', 'f2 f3 f4 f5 f6 f7 f8'] });
  const r = engine.result;
  assert.equal(engine.phase, 'end');
  assert.equal(r.winner, 1);
  assert.equal(r.loser, 0);
  assert.equal(r.winType, 'robFlower');
  assert.deepEqual(names(r), ['七搶一:8', '配牌花胡:4']);
  assert.equal(engine.players[1].flowers.length, 8);
  checkInvariants(engine);
});

test('八仙過海：三家都付', () => {
  const engine = newHand({ hands: ['', '', 'f1 f2 f3 f4 f5 f6 f7 f8'] });
  const r = engine.result;
  assert.equal(r.winType, 'eightFlowers');
  assert.equal(r.payments.length, 3);
  assert.equal(r.tai, 12);
});

test('隨機合法動作 300 局：牌數守恆、張數正確、輸贏總和為零、行牌禁制', () => {
  let wins = 0;
  let draws = 0;
  for (let n = 0; n < 300; n++) {
    const dealer = n % 4;
    const engine = new HandEngine({ rules: createRules(), dealer, seed: `random-${n}`, roundWind: n % 4, dealerStreak: n % 3 });
    engine.start();
    const agents = [0, 1, 2, 3].map((s) => randomAgent(`agent-${n}-${s}`, engine));
    checkInvariants(engine);
    let steps = 0;
    while (engine.phase !== 'end') {
      if (++steps > 3000) throw new Error('牌局沒有結束');
      for (const req of engine.pending()) {
        if (req.kind === 'claim') {
          const p = engine.players[req.seat];
          for (const o of req.options) {
            if (['pong', 'kong', 'chow'].includes(o.type)) {
              assert.ok(engine.drawable > 3, '海底剩 3 張內不能吃碰槓');
              assert.ok(!p.ready.declared, '聽牌後不能吃碰槓');
            }
            if (o.type === 'kong') assert.notEqual(req.fromSeat, (req.seat + 3) % 4, '不能明槓上家');
            if (o.type === 'chow') assert.equal(req.seat, (req.fromSeat + 1) % 4, '只能吃上家');
          }
        }
        if (engine.phase === 'end') break;
        engine.submit(req.seat, agents[req.seat](req));
        checkInvariants(engine);
        if (engine.phase === 'end') break;
      }
    }
    const r = engine.result;
    assert.equal(r.deltas.reduce((a, b) => a + b, 0), 0);
    if (r.type === 'win') wins++;
    else draws++;
  }
  assert.ok(wins > 30 && draws > 10, `胡 ${wins} 局、流局 ${draws} 局`);
});

test('同一個種子與相同決策會得到完全相同的事件', () => {
  const run = () => {
    const engine = new HandEngine({ rules: createRules(), seed: 'replay' });
    engine.start();
    const agents = [0, 1, 2, 3].map((s) => randomAgent(`same-${s}`));
    while (engine.phase !== 'end') {
      const req = engine.pending()[0];
      engine.submit(req.seat, agents[req.seat](req));
    }
    return JSON.stringify(engine.drainEvents());
  };
  assert.equal(run(), run());
});

test('配牌事件帶著配到的順序（還沒理牌），內容跟理好的那份一樣', () => {
  const hand = new HandEngine({ rules: createRules(), seed: 'deal-order' }).start();
  const deals = hand.drainEvents().filter((e) => e.type === 'deal');
  assert.equal(deals.length, 4);
  for (const e of deals) {
    assert.equal(e.data.order.length, 16);
    assert.deepEqual(e.data.order.slice().sort((a, b) => a - b), e.data.tiles.slice().sort((a, b) => a - b));
  }
});

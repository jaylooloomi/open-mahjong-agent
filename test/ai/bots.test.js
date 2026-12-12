import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeuristicBot, RandomBot, createBot, unseenCounts } from '../../src/ai/bots.js';
import { HandEngine } from '../../src/core/engine.js';
import { createRules } from '../../src/core/rules.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';
import { checkInvariants, newHand } from '../core/helpers.js';

const k = (label) => kindFromLabel(label);

/** 用四個 Agent 打完一局；引擎 submit 會驗證合法性 */
function playHand(agents, seed) {
  const engine = new HandEngine({ rules: createRules(), dealer: 0, seed }).start();
  for (let step = 0; engine.phase !== 'end'; step++) {
    if (step > 2000) throw new Error('步數過多');
    const requests = engine.pending();
    const actions = requests.map((req) => agents[req.seat].decide({ ...engine.observe(req.seat), match: { roundWind: 0 } }, req));
    requests.forEach((req, i) => engine.submit(req.seat, actions[i]));
    checkInvariants(engine);
  }
  return engine.result;
}

test('電腦玩家永遠回傳合法動作（標準、基本、隨機各打 30 局）', () => {
  for (const kind of ['standard', 'basic', 'random']) {
    const agents = [0, 1, 2, 3].map((seat) => createBot(kind, { seed: `${kind}-${seat}` }));
    for (let n = 0; n < 30; n++) playHand(agents, `bots-${kind}-${n}`);
  }
});

test('標準電腦胡牌率明顯高於隨機出牌', () => {
  const count = (kind) => {
    const agents = [0, 1, 2, 3].map((seat) => createBot(kind, { seed: `${kind}-${seat}` }));
    let wins = 0;
    for (let n = 0; n < 40; n++) if (playHand(agents, `rate-${n}`).type === 'win') wins++;
    return wins;
  };
  const standard = count('standard');
  const random = count('random');
  assert.ok(standard > random + 10, `標準 ${standard} 局胡、隨機 ${random} 局胡`);
});

test('能胡就胡', () => {
  const engine = newHand({ dealer: 0, hands: ['1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 5p 6p 9s'], draws: '9s' });
  const bot = new HeuristicBot();
  const req = engine.pending()[0];
  assert.deepEqual(bot.decide({ ...engine.observe(0), match: { roundWind: 0 } }, req), { type: 'tsumo' });
});

test('先丟孤張字牌，不拆搭子', () => {
  const engine = newHand({ dealer: 0, hands: ['1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4p 6p 9s 9s'], draws: 'N' });
  const bot = new HeuristicBot();
  const action = bot.decide({ ...engine.observe(0), match: { roundWind: 0 } }, engine.pending()[0]);
  assert.equal(action.type, 'discard');
  assert.equal(kindOf(action.tile), k('N'));
});

test('看得到的牌會從剩餘張數扣掉', () => {
  const engine = newHand({ dealer: 0, hands: ['1m 1m 1m 2m 5m 6m 7m 8m 9m 1p 2p 3p 4p 6p 9s 9s'], draws: '1m' });
  const unseen = unseenCounts({ ...engine.observe(0), match: { roundWind: 0 } }, 0);
  assert.equal(unseen[k('1m')], 0);
  assert.equal(unseen[k('9s')], 2);
  assert.equal(unseen[k('E')], 4);
});

test('隨機電腦在吃碰回合大多放棄', () => {
  const bot = new RandomBot({ seed: 'r' });
  const req = { kind: 'claim', seat: 1, options: [{ type: 'pong' }, { type: 'pass' }], tile: 0, fromSeat: 0, forbiddenDiscards: [] };
  let passes = 0;
  for (let i = 0; i < 300; i++) if (bot.decide(null, req).type === 'pass') passes++;
  assert.ok(passes > 150);
  assert.throws(() => createBot('genius'), /未知的電腦等級/);
});

test('看得到別家暗手時，不打會讓別家胡的牌', () => {
  const id = (/** @type {number} */ kind, copy = 0) => kind * 4 + copy;
  // 你（西家）：一到九萬、一二三筒、四筒、七筒、東、南，摸一條。東是圈風，平常會先丟南
  const mine = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 27, 28].map((k) => id(k));
  const drawn = id(18);
  // 下家：二三四條、五六七條、七八九條、二三四條、白白白，單吊南
  const theirs = [19, 20, 21, 22, 23, 24].map((k) => id(k, 1)).concat([24, 25, 26].map((k) => id(k, 2)), [19, 20, 21].map((k) => id(k, 3)), [33, 33, 33].map((k, j) => id(k, j)), [id(28, 1)]);
  const seatOf = (/** @type {number} */ seat, /** @type {number[]|null} */ hand, /** @type {number|null} */ d) => ({
    seat, wind: (seat + 2) % 4, melds: [], discards: [], flowers: [], ready: { declared: false }, hand, drawn: d,
    concealedCount: 16, hasDrawnTile: d !== null,
  });
  const req = { kind: 'turn', seat: 0, options: [...mine, drawn].map((tile) => ({ type: 'discard', tile })) };
  const obsWith = (/** @type {number[]|null} */ other) => ({
    seats: [seatOf(0, mine, drawn), seatOf(1, other, null), seatOf(2, null, null), seatOf(3, null, null)],
    match: { roundWind: 0 },
  });
  const bot = new HeuristicBot({ seed: 'peek' });
  assert.equal(kindOf(/** @type {any} */ (bot.decide(/** @type {any} */ (obsWith(null)), /** @type {any} */ (req))).tile), 28, '看不到時丟南');
  assert.notEqual(kindOf(/** @type {any} */ (bot.decide(/** @type {any} */ (obsWith(theirs)), /** @type {any} */ (req))).tile), 28, '看得到下家單吊南就不丟南');
});

test('要丟的那種牌手上和剛摸的都有：打剛摸的那張（摸切），畫面不會變成手切', () => {
  const id = (/** @type {number} */ kind, copy = 0) => kind * 4 + copy;
  // 同上一個測試的手牌，但摸到的是第二張南：要丟南時打剛摸的那張
  const mine = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 15, 27, 28].map((k) => id(k));
  const drawn = id(28, 1);
  const seat = (/** @type {number} */ s) => ({
    seat: s, wind: (s + 2) % 4, melds: [], discards: [], flowers: [], ready: { declared: false },
    hand: s === 0 ? mine : null, drawn: s === 0 ? drawn : null, concealedCount: 16, hasDrawnTile: s === 0,
  });
  // 只給兩個選項：手上的南、剛摸的南
  const req = { kind: 'turn', seat: 0, options: [id(28), drawn].map((tile) => ({ type: 'discard', tile })) };
  const obs = { seats: [0, 1, 2, 3].map(seat), match: { roundWind: 0 } };
  const choice = /** @type {any} */ (new HeuristicBot({ seed: 'drawn' }).decide(/** @type {any} */ (obs), /** @type {any} */ (req)));
  assert.equal(choice.tile, drawn);
});

test('別家打出第四張：能槓就槓，不只碰', () => {
  const id = (/** @type {number} */ kind, copy = 0) => kind * 4 + copy;
  // 一到九萬、一二三筒、七條、中中中（16 張）；別家打出第四張中
  const mine = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 24].map((k) => id(k)).concat([id(33, 0), id(33, 1), id(33, 2)]);
  const seat = (/** @type {number} */ s) => ({
    seat: s, wind: (s + 2) % 4, melds: [], discards: [], flowers: [], ready: { declared: false },
    hand: s === 0 ? mine : null, drawn: null, concealedCount: 16, hasDrawnTile: false,
  });
  const tile = id(33, 3);
  const req = { kind: 'claim', seat: 0, tile, options: [{ type: 'pong', tile }, { type: 'kong', tile }, { type: 'pass' }] };
  const obs = { seats: [0, 1, 2, 3].map(seat), match: { roundWind: 0 } };
  const choice = /** @type {any} */ (new HeuristicBot({ seed: 'kong' }).decide(/** @type {any} */ (obs), /** @type {any} */ (req)));
  assert.equal(choice.type, 'kong');
});

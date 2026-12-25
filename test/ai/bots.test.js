import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HeuristicBot, RandomBot, blindDanger, blindKindDanger, blindThreats, DiscardMemory, createBot, BOT_STYLES, waitInfo, waitProb, waitQuality, twoStepAcceptance } from '../../src/ai/taiwan/bots.js';
import { unseenCounts } from '../../src/core/unseen.js';
import { HandEngine } from '../../src/core/taiwan/engine.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { countsOfIds, kindFromLabel, kindOf } from '../../src/core/tiles.js';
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

test('電腦玩家永遠回傳合法動作（各種打法、基本、隨機各打 30 局）', () => {
  for (const kind of ['standard', 'fast', 'aggressive', 'cautious', 'basic', 'random']) {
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

/** 手工組 Observation 用 */
const tid = (/** @type {number} */ kind, copy = 0) => kind * 4 + copy;
const seatView = (/** @type {number} */ seat, /** @type {number[]|null} */ hand, /** @type {number|null} */ d, extra = {}) => ({
  seat, wind: (seat + 2) % 4, melds: [], discards: [], flowers: [], ready: { declared: false }, hand, drawn: d,
  concealedCount: 16, hasDrawnTile: d !== null, ...extra,
});
/** 一到九萬、一二三筒、四五筒、七七筒，摸北：打北就聽三六筒 */
const tenpaiMine = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((k) => tid(k)).concat([tid(15), tid(15, 1)]);
const turnReq = (/** @type {number[]} */ hand, /** @type {number} */ drawn, readyKinds = /** @type {number[]} */ ([])) => ({
  kind: 'turn', seat: 0, tile: null, fromSeat: null, forbiddenDiscards: [],
  options: [...hand, drawn].flatMap((tile) => [{ type: 'discard', tile }, ...(readyKinds.includes(kindOf(tile)) ? [{ type: 'discard', tile, ready: true }] : [])]),
});
/** 一二三四五六七八九條、白發中東南西北：離聽牌很遠 */
const farHand = [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33].map((k) => tid(k, 1));
/** 二三四條、五六七條、七八九條、二三四條、白白白，單吊南：聽牌 */
const tenpaiTheirs = [19, 20, 21, 22, 23, 24].map((k) => tid(k, 1)).concat([24, 25, 26].map((k) => tid(k, 2)), [19, 20, 21].map((k) => tid(k, 3)), [33, 33, 33].map((k, j) => tid(k, j)), [tid(28, 1)]);

test('看四家手牌：別家都離聽牌很遠才宣告聽牌，有人已經聽牌就默聽（照樣打聽牌的那張）', () => {
  const drawn = tid(30); // 北
  const req = turnReq(tenpaiMine, drawn, [30]);
  const obsWith = (/** @type {number[]} */ other) => ({
    seats: [seatView(0, tenpaiMine, drawn), seatView(1, other, null), seatView(2, farHand.map((id) => id + 1), null), seatView(3, farHand.map((id) => id + 2), null)],
    match: { roundWind: 0 },
  });
  const bot = new HeuristicBot({ seed: 'ready' });
  const calm = /** @type {any} */ (bot.decide(/** @type {any} */ (obsWith(farHand.map((id) => id + 1))), /** @type {any} */ (req)));
  assert.equal(kindOf(calm.tile), 30);
  assert.equal(calm.ready, true, '別家都還遠：宣告聽牌');
  const tense = /** @type {any} */ (bot.decide(/** @type {any} */ (obsWith(tenpaiTheirs)), /** @type {any} */ (req)));
  assert.equal(kindOf(tense.tile), 30);
  assert.ok(!tense.ready, '下家已經聽牌：默聽，免得手牌鎖住後被迫放槍');
  // 看不到別家手牌時照舊宣告
  const blind = { seats: [seatView(0, tenpaiMine, drawn), seatView(1, null, null), seatView(2, null, null), seatView(3, null, null)], match: { roundWind: 0 } };
  assert.equal(/** @type {any} */ (bot.decide(/** @type {any} */ (blind), /** @type {any} */ (req))).ready, true);
});

test('只看得到下家：下家宣告聽牌就用他真正聽的牌防守，看不到的別家照推測；吃碰走看不到的打法', () => {
  const id = (/** @type {number} */ kind, copy = 0) => kind * 4 + copy;
  // 你：一、四、五、七萬，二五八筒，三六九條，東南西北中發，摸白（離聽牌很遠）
  const mine = [0, 3, 4, 6, 10, 13, 16, 20, 23, 26, 27, 28, 29, 30, 31, 32].map((k) => id(k));
  const drawn = id(33);
  const req = { kind: 'turn', seat: 0, options: [...mine, drawn].map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  // 下家宣告聽牌、暗手翻開：單吊東
  const theirs = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].map((k) => id(k, 1)).concat([id(27, 1)]);
  const obs = {
    seats: [
      seatView(0, mine, drawn),
      seatView(1, theirs, null, { ready: { declared: true }, discards: [{ tile: id(8, 1), claimed: false, readyDeclared: true, fromDrawn: false }] }),
      seatView(2, null, null), seatView(3, null, null),
    ],
    match: { roundWind: 0, seed: 'next', handNumber: 1 }, wall: { drawable: 40 },
  };
  const bot = new HeuristicBot({ seed: 'next' });
  const pick = kindOf(/** @type {any} */ (bot.decide(/** @type {any} */ (obs), /** @type {any} */ (req))).tile);
  assert.notEqual(pick, k('E'), '東是下家真正聽的牌');
  // 真實聽張的危險度：聽的牌 1/0.11，其他 0
  const t = { seat: 1, threat: 1, safe: new Set(), discarded: new Set(), trueWaits: new Set([k('E')]) };
  const unseen = new Uint8Array(34).fill(4);
  assert.ok(Math.abs(blindDanger(k('E'), [t], unseen) - 1 / 0.11) < 1e-9);
  assert.equal(blindDanger(k('5m'), [t], unseen), 0);
  // 吃碰：只看得到一家時走看不到的打法（不會因為看得到下家就改用看牌的吃碰規則）
  const claimReq = { kind: 'claim', seat: 0, tile: id(33, 1), fromSeat: 3, options: [{ type: 'pong', tile: id(33, 1) }, { type: 'pass' }] };
  const claimObs = { ...obs, seats: obs.seats.map((s, i) => (i === 0 ? seatView(0, [...mine.slice(0, 15), id(33, 2)], null) : s)) };
  const claim = /** @type {any} */ (bot.decide(/** @type {any} */ (claimObs), /** @type {any} */ (claimReq)));
  assert.equal(claim.type, 'pong', '白板是役牌：碰');
});

test('看四家手牌：別家正好聽這張就不加槓（免得被搶槓）', () => {
  // 手上碰了五萬，又摸到五萬；下家四六萬嵌張聽五萬
  const mine = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 26].map((k) => tid(k));
  const drawn = tid(4, 3);
  const pong = { type: 'pong', kong: null, tiles: [tid(4), tid(4, 1), tid(4, 2)], claimedTile: tid(4, 2), fromSeat: 2 };
  const plainReq = turnReq(mine, drawn);
  const req = { ...plainReq, options: [{ type: 'addedKong', kind: 4 }, ...plainReq.options] };
  const theirs = [3, 5, 9, 10, 11, 12, 13, 14, 15, 16, 17].map((k) => tid(k, 1)).concat([33, 33, 33].map((k, j) => tid(k, j)), [tid(27), tid(27, 1)]);
  const obsWith = (/** @type {number[]|null} */ other) => ({
    seats: [seatView(0, mine, drawn, { melds: [pong], concealedCount: 13 }), seatView(1, other, null), seatView(2, null, null), seatView(3, null, null)],
    match: { roundWind: 0 },
  });
  const bot = new HeuristicBot({ seed: 'kong' });
  assert.equal(/** @type {any} */ (bot.decide(/** @type {any} */ (obsWith(null)), /** @type {any} */ (req))).type, 'addedKong', '看不到時照樣加槓');
  assert.notEqual(/** @type {any} */ (bot.decide(/** @type {any} */ (obsWith(theirs)), /** @type {any} */ (req))).type, 'addedKong', '看得到下家聽五萬就不加槓');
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

/** 手動組一個看不到別家暗手的 Observation：座位 1 已宣告聽牌，牌河給定 */
function blindObs({ mine, drawn, opponentDiscards, declared = true }) {
  const seatOf = (seat, hand, d, discards = [], ready = false) => ({
    seat, wind: (seat + 2) % 4, melds: [], discards, flowers: [], ready: { declared: ready, earth: false }, hand, drawn: d,
    concealedCount: 16, hasDrawnTile: d !== null,
  });
  return {
    seats: [seatOf(0, mine, drawn), seatOf(1, null, null, opponentDiscards, declared), seatOf(2, null, null), seatOf(3, null, null)],
    match: { roundWind: 0, seed: 'blind', handNumber: 1 },
    wall: { drawable: 40 },
  };
}

test('看不到別家暗手：有人宣告聽牌而自己還差很遠時，只打現物或低危險的字牌', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  // 你：一、四、五、七萬，二五八筒，三六九條，東南西北中發，摸白。字牌全是孤張，平常先丟字牌
  const mine = [0, 3, 4, 6, 10, 13, 16, 20, 23, 26, 27, 28, 29, 30, 31, 32].map((k) => id(k));
  const drawn = id(33);
  const req = { kind: 'turn', seat: 0, options: [...mine, drawn].map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  // 下家打三萬宣告聽牌，之後摸切五萬
  const discards = [{ tile: id(2, 1), claimed: false, readyDeclared: true }, { tile: id(4, 1), claimed: false, readyDeclared: false }];
  const pick = (declared) => kindOf(new HeuristicBot({ seed: 'blind' }).decide(blindObs({ mine, drawn, opponentDiscards: discards, declared }), req).tile);
  const p = pick(true);
  // 四萬：他打過兩邊的三萬、五萬（聽張模型認為跟字牌一樣低危險）
  assert.ok(p === k('5m') || p === k('4m') || p >= 27, '只打現物五萬、兩邊都被他打過的四萬或孤張字牌，不打其他數牌');
  assert.ok(pick(false) >= 27, '沒人聽牌時照樣先丟字牌');
});

test('看不到別家暗手：危險度推測（現物、他打過的牌、字牌見張、壁、筋、一九二八中張）', () => {
  const unseen = new Uint8Array(34).fill(4);
  const threat = (safe = [], discarded = []) => ({ seat: 1, threat: 1, safe: new Set(safe), discarded: new Set(discarded) });
  assert.equal(blindKindDanger(k('5m'), threat([k('5m')]), unseen), 0, '現物');
  unseen[k('E')] = 0;
  assert.equal(blindKindDanger(k('E'), threat(), unseen), 0, '東全見');
  unseen[k('E')] = 1;
  assert.ok(blindKindDanger(k('E'), threat(), unseen) < blindKindDanger(k('S'), threat(), unseen), '只剩一張的字牌只可能單吊');
  assert.ok(blindKindDanger(k('5m'), threat([], [k('2m'), k('8m')]), unseen) < blindKindDanger(k('5m'), threat(), unseen), '筋比較安全');
  const wall = Uint8Array.from(unseen);
  wall[k('4m')] = 0;
  wall[k('6m')] = 0;
  assert.ok(blindKindDanger(k('5m'), threat(), wall) < blindKindDanger(k('5m'), threat(), unseen), '四萬六萬都見光（壁）');
  assert.ok(blindKindDanger(k('5m'), threat([], [k('5m')]), unseen) < 0.05, '他自己打過的牌幾乎不會是他聽的');
  assert.ok(blindKindDanger(k('1m'), threat(), unseen) < blindKindDanger(k('2m'), threat(), unseen), '一九比二八安全');
  assert.ok(blindKindDanger(k('2m'), threat(), unseen) < blindKindDanger(k('5m'), threat(), unseen), '二八比中張安全');
  unseen[k('S')] = 2;
  assert.ok(blindKindDanger(k('S'), threat(), unseen) < blindKindDanger(k('1m'), threat(), unseen) / 2, '剩兩張的字牌比一九安全很多');
});

test('聽牌模型 waitProb：現物 0、他打過的、筋、字牌見張、他打很多的花色、宣告越久越危險', () => {
  const unseen = new Uint8Array(34).fill(4);
  // 宣告者：打了八張，第六張手切九萬宣告聽牌，之後摸切兩張；萬子打得多、筒條沒打
  const river = ['E', '1m', '9m', '2m', 'N', '9m', '8m', '1m'].map((l, i) => ({ tile: k(l) * 4 + (i % 4), claimed: false, readyDeclared: i === 5, fromDrawn: i > 5 }));
  const seat = (discards) => ({ seat: 1, wind: 1, isDealer: false, melds: [], discards, ready: { declared: true }, flowers: [] });
  const t = (discards = river, safe = []) => ({ seat: 1, threat: 1, safe: new Set(safe), discarded: new Set(discards.map((d) => kindOf(d.tile))), info: waitInfo(seat(discards)) });
  assert.equal(waitProb(k('5p'), t(river, [k('5p')]), unseen), 0, '現物');
  assert.ok(waitProb(k('2m'), t(), unseen) < waitProb(k('2p'), t(), unseen) / 5, '他打過的牌幾乎不會是他聽的');
  assert.ok(waitProb(k('5m'), t(), unseen) < waitProb(k('5p'), t(), unseen), '筋（他打過二萬、八萬）又是他打很多的花色，比較安全');
  const wall = Uint8Array.from(unseen);
  wall[k('W')] = 1;
  assert.ok(waitProb(k('W'), t(), wall) < waitProb(k('S'), t(), unseen) / 3, '只剩一張的字牌只可能單吊');
  const longer = [...river, ...['7m', '3m', 'S', 'C'].map((l) => ({ tile: k(l) * 4, claimed: false, readyDeclared: false, fromDrawn: true }))];
  assert.ok(waitProb(k('5p'), t(longer), unseen) > waitProb(k('5p'), t(), unseen), '宣告越久，還沒人打出的牌越危險');
  for (let kind = 0; kind < 34; kind++) {
    const p = waitProb(kind, t(), unseen);
    assert.ok(p >= 0 && p < 0.5, `機率合理 ${kind} ${p}`);
  }
});

test('看不到別家暗手：差一張時依宣告家數與剩餘牌數估算勝率決定衝或收', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  // 你：一二三、四五六萬，二三四、五六七筒，三四、七八條（差一張），摸八筒（中張，危險）
  const mine = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 20, 21, 24, 25].map((k) => id(k));
  const drawn = id(16);
  const req = { kind: 'turn', seat: 0, options: [...mine, drawn].map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  // 下家打九筒宣告聽牌，之後摸切一萬；對家（第二家）打一條宣告聽牌，之後也打一萬
  const discards = [{ tile: id(17, 1), claimed: false, readyDeclared: true }, { tile: id(0, 1), claimed: false, readyDeclared: false }];
  const pick = (two, drawable = 60) => {
    const obs = blindObs({ mine, drawn, opponentDiscards: discards });
    obs.wall.drawable = drawable;
    if (two) {
      obs.seats[2].ready.declared = true;
      obs.seats[2].discards = [{ tile: id(18, 1), claimed: false, readyDeclared: true }, { tile: id(0, 2), claimed: false, readyDeclared: false }];
    }
    return kindOf(new HeuristicBot({ seed: 'late' }).decide(obs, req).tile);
  };
  assert.notEqual(pick(false, 16), k('1m'), '一家宣告、牌牆剩 16 張：還來得及胡，保持差一張');
  assert.equal(pick(true, 16), k('1m'), '兩家宣告、牌牆剩 16 張：來得及胡的機會減半，一萬是兩家的現物，拆順子也打它');
  assert.notEqual(pick(true, 60), k('1m'), '兩家宣告但牌牆還很多：差一張照衝');
});

test('看不到別家暗手：聽牌時挑聽張多的打法', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  // 一二三、四五六萬，二三四、五六七筒，五五條、六條、七條，摸九條：
  // 打九條聽四七條＋五條對碰；打六或七條只剩單吊或對碰
  const mine = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15].map((k) => id(k)).concat([id(22, 0), id(22, 1), id(23), id(24)]);
  const drawn = id(26);
  const req = { kind: 'turn', seat: 0, options: [...mine, drawn].map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  const choice = new HeuristicBot({ seed: 'wait' }).decide(blindObs({ mine, drawn, opponentDiscards: [], declared: false }), req);
  assert.equal(kindOf(choice.tile), k('9s'));
});

test('差兩張以上：進張數一樣時往下看兩步（twoStepAcceptance），挑進了之後還好進的打法', () => {
  const labels = '1m 2m 4m 6m 7m 7m 9m 7p 9p 9p 3s 5s 6s 8s 9s E E'.split(' ');
  const copies = new Map();
  const ids = labels.map((l) => { const kd = k(l); const n = copies.get(kd) ?? 0; copies.set(kd, n + 1); return kd * 4 + n; });
  const mine = ids.slice(0, 16);
  const drawn = ids[16];
  const req = { kind: 'turn', seat: 0, options: ids.map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  const pick = (twoFar) => kindOf(createBot('fast', { seed: 'two', style: { defend: false, twoFar } }).decide(blindObs({ mine, drawn, opponentDiscards: [], declared: false }), req).tile);
  const c = countsOfIds(ids);
  const unseen = new Uint8Array(34).map((_, kd) => 4 - c[kd]);
  const after = (kd) => { c[kd]--; const q = twoStepAcceptance(c, 5, unseen); c[kd]++; return q; };
  assert.ok(after(k('1m')) > after(k('9m')), '打一萬之後，進張進來還能再進的比打九萬多');
  assert.equal(pick(0), k('9m'), '只比進張數（一樣多）時同分打九萬');
  assert.equal(pick(50), k('1m'), '看兩步打一萬');
});

test('waitQuality：差一張的手，摸進來後能聽越多張分數越高', () => {
  const counts = (kinds) => { const c = new Uint8Array(34); for (const x of kinds) c[x]++; return c; };
  const unseen = new Uint8Array(34).fill(4);
  // 四組 + 二三萬（兩面）+ 南南 vs 四組 + 一二萬（邊張）+ 南南：前者聽牌後聽張多
  const base = [9, 10, 11, 12, 13, 14, 18, 19, 20, 21, 22, 23, 28];
  const ryanmen = waitQuality(counts([...base, 1, 2, 30]), 5, unseen);
  const penchan = waitQuality(counts([...base, 0, 1, 30]), 5, unseen);
  assert.ok(ryanmen > penchan, `${ryanmen} > ${penchan}`);
});

test('看不到別家暗手：真人座位沒宣告但三副露又連續摸切，當成可能默聽；電腦座位不防', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  const meld = { type: 'pong', tiles: [id(30), id(30, 1), id(30, 2)], fromSeat: 2 };
  const river = (fromDrawn) => Array.from({ length: 10 }, (_, i) => ({ tile: id(i % 9 + 9, i < 9 ? 0 : 1), claimed: false, readyDeclared: false, fromDrawn: i >= 7 && fromDrawn }));
  const seatOf = (seat, discards, melds = []) => ({
    seat, wind: seat, melds, discards, flowers: [], ready: { declared: false, earth: false }, hand: seat === 0 ? [] : null, drawn: null, concealedCount: 7, hasDrawnTile: false,
  });
  const obs = (fromDrawn) => /** @type {any} */ ({
    seats: [seatOf(0, []), seatOf(1, river(fromDrawn), [meld, meld, meld]), seatOf(2, river(false)), seatOf(3, river(false))],
    match: { roundWind: 0, seed: 'dama', handNumber: 1 }, wall: { drawable: 30 },
  });
  const human = new Set([1]);
  assert.equal(blindThreats(obs(true), 0, new DiscardMemory()).length, 0, '電腦對手聽牌幾乎都會宣告，不防');
  const threat = blindThreats(obs(true), 0, new DiscardMemory(), human);
  assert.equal(threat.length, 1);
  assert.equal(threat[0].seat, 1);
  assert.ok(threat[0].threat > 0.25 && threat[0].threat < 0.4, `默聽機率 ${threat[0].threat}`);
  assert.equal(blindThreats(obs(false), 0, new DiscardMemory(), human).length, 1, '手切的三副露也有一點威脅（5.8%）');
  assert.ok(blindThreats(obs(false), 0, new DiscardMemory(), human)[0].threat < threat[0].threat, '連續摸切比手切更可能已聽牌');
});

test('看不到別家暗手：勝率估算挑牌——一家宣告照衝聽牌，三家宣告來不及胡就打安全牌', () => {
  const bot = new HeuristicBot({ seed: 'winev' });
  const unseen = new Uint8Array(34).fill(3);
  const tenpai = { s: 0, live: 2, eff: 0, quality: 0, danger: 1, option: { type: 'discard', tile: 1 } };
  const fold = { s: 2, live: 0, eff: 0, quality: 0, danger: 0, option: { type: 'discard', tile: 2 } };
  const st = { mine: 8.16, theirs: 6.1 };
  assert.equal(bot.pickByWinEv([fold, tenpai], unseen, 40, 1, st).tile, 1, '一家宣告：聽牌還有機會胡，衝');
  assert.equal(bot.pickByWinEv([tenpai, fold], unseen, 40, 3, st).tile, 2, '三家宣告：來得及胡的機會小，打安全牌');
  assert.equal(bot.pickByWinEv([tenpai, fold], unseen, 40, 1, { mine: 8.16, theirs: 40 }).tile, 2, '放槍要付很多時也收');
});

test('看不到別家暗手：聽張一樣多時，挑別家看起來安全的聽張（自己打過的牌，這套規則沒有振聽）', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  // 一二三、四五六萬，二三四、五六七筒，東東，二四條，摸六條；之前打過一張三條。
  // 打六條聽三條（剩 3 張，但別家看三條是你打過的牌，常會打出來）；打二條聽五條（剩 4 張）
  const mine = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 27, 27, 19, 21].map((kind, i) => id(kind, kind === 27 ? i - 12 : 0));
  const drawn = id(23);
  const req = { kind: 'turn', seat: 0, options: [...mine, drawn].map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  const obs = blindObs({ mine, drawn, opponentDiscards: [], declared: false });
  obs.seats[0].discards = [{ tile: id(20, 1), claimed: false, readyDeclared: false, fromDrawn: true }];
  assert.equal(kindOf(new HeuristicBot({ seed: 'trap' }).decide(obs, req).tile), k('6s'));
});

test('看不到別家暗手：聽張只剩 3 張時默聽，4 張以上才宣告', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  // 一二三、四五六萬，二三四、五六七筒，五五條，七九條，摸東：打東聽八條
  const mine = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 22, 22, 24, 26].map((kind, i) => id(kind, i === 13 ? 1 : 0));
  const drawn = id(27);
  const options = [...mine, drawn].map((tile) => ({ type: 'discard', tile }));
  options.push({ type: 'discard', tile: drawn, ready: true });
  const req = { kind: 'turn', seat: 0, options, tile: null, fromSeat: null, forbiddenDiscards: [] };
  const choose = (seenEight) => {
    const obs = blindObs({ mine, drawn, opponentDiscards: seenEight ? [{ tile: id(25, 1), claimed: false, readyDeclared: false }] : [], declared: false });
    return /** @type {any} */ (new HeuristicBot({ seed: 'dama' }).decide(obs, req));
  };
  assert.deepEqual(choose(false), { type: 'discard', tile: drawn, ready: true }, '八條還剩 4 張：宣告');
  assert.deepEqual(choose(true), { type: 'discard', tile: drawn }, '八條只剩 3 張：默聽，照樣打東');
});

test('電腦打法：只求聽牌（fast）完全不防守；標準在兩家宣告、牌少時收手；打法可隨時換、可細調參數', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  // 同「差一張時依宣告家數…」：差一張，摸八筒；兩家宣告、牌牆剩 16 張時標準打法打現物一萬
  const mine = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 20, 21, 24, 25].map((k) => id(k));
  const drawn = id(16);
  const req = { kind: 'turn', seat: 0, options: [...mine, drawn].map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  const discards = [{ tile: id(17, 1), claimed: false, readyDeclared: true }, { tile: id(0, 1), claimed: false, readyDeclared: false }];
  const obsOf = (declared) => {
    const obs = blindObs({ mine, drawn, opponentDiscards: discards, declared });
    obs.wall.drawable = 16;
    if (declared) {
      obs.seats[2].ready.declared = true;
      obs.seats[2].discards = [{ tile: id(18, 1), claimed: false, readyDeclared: true }, { tile: id(0, 2), claimed: false, readyDeclared: false }];
    }
    return obs;
  };
  const pick = (bot, declared = true) => kindOf(bot.decide(obsOf(declared), req).tile);
  assert.equal(pick(createBot('standard', { seed: 's' })), k('1m'), '標準：收手打現物');
  const fast = createBot('fast', { seed: 's' });
  assert.equal(fast.style, 'fast');
  assert.equal(pick(fast), pick(createBot('standard', { seed: 's' }), false), '只求聽牌：跟沒人宣告時打得一樣');
  fast.setStyle('standard');
  assert.equal(pick(fast), k('1m'), '換回標準就收手');
  assert.equal(pick(createBot('standard', { seed: 's', style: { defend: false } })), pick(createBot('fast', { seed: 's' })), '可直接給參數');
  assert.throws(() => createBot('standard', { style: 'nope' }), RangeError);
  for (const kind of Object.keys(BOT_STYLES)) assert.equal(createBot(kind).style, kind);
});

test('摸不到聽牌了（剩餘 ÷ 4 < 還差幾張才聽）：不吃不碰不槓，只打最安全的牌', () => {
  const id = (kind, copy = 0) => kind * 4 + copy;
  // 一二三、四五六、七八九萬，二三筒，五五八八條，一條四條東：差兩張聽牌
  const mine = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 22, 22, 25, 25, 18].map((kind, i) => id(kind, i === 12 || i === 14 ? 1 : 0));
  const on = createBot('standard', { seed: 'late', style: { foldDraws: 1 } }), off = createBot('standard', { seed: 'late', style: { foldDraws: 0 } });
  const claim = (bot, drawable, kind, type) => {
    const obs = blindObs({ mine, drawn: null, opponentDiscards: [], declared: false });
    obs.wall.drawable = drawable;
    const tile = id(kind, 2), option = type === 'chow' ? { type, base: kind } : { type, tile };
    return bot.decide(obs, { kind: 'claim', seat: 0, fromSeat: 3, tile, options: [option, { type: 'pass' }] }).type;
  };
  for (const [kind, type] of [[22, 'pong'], [9, 'chow']]) {
    assert.equal(claim(off, 3, kind, type), type, '不看牌牆：照吃碰');
    assert.equal(claim(on, 40, kind, type), type, '牌還多：照吃碰');
    assert.equal(claim(on, 3, kind, type), 'pass', '摸不到了：不吃碰');
  }
  // 輪到自己、差很遠：有人宣告就打現物；沒人宣告也打別家河裡有的，不打生張
  const far = [0, 3, 4, 6, 10, 13, 16, 20, 23, 26, 27, 28, 29, 30, 31, 32].map((x) => id(x)), drawn = id(33);
  const req = { kind: 'turn', seat: 0, options: [...far, drawn].map((tile) => ({ type: 'discard', tile })), tile: null, fromSeat: null, forbiddenDiscards: [] };
  const discards = [{ tile: id(2, 1), claimed: false, readyDeclared: true }, { tile: id(13, 1), claimed: false, readyDeclared: false }];
  const drop = (bot, declared) => { const obs = blindObs({ mine: far, drawn, opponentDiscards: discards, declared }); obs.wall.drawable = 8; return kindOf(bot.decide(obs, req).tile); };
  assert.equal(drop(on, true), 13, '宣告之後打過的五筒：現物');
  assert.equal(drop(createBot('fast', { seed: 'late', style: { defend: false, foldDraws: 1 } }), true), drop(createBot('fast', { seed: 'late' }), true), '只求聽牌的打法不收手');
});

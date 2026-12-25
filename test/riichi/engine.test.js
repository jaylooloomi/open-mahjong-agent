// @ts-check
/** 日麻牌局引擎：特定局面。逐步對照測不到的（majiang-core 沒有的規則、很少出現的情況）都在這裡 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HandEngine } from '../../src/core/riichi/engine.js';
import { Match } from '../../src/core/riichi/match.js';
import { createRules } from '../../src/core/riichi/rules.js';
import { waits } from '../../src/core/riichi/shape.js';
import { buildWall } from '../../src/core/riichi/wall.js';
import { allocateIds, countsOfIds, kindFromLabel, kindOf, parseKinds } from '../../src/core/tiles.js';

/** @param {any} script @param {any} [o] */
function deal(script, { rules = {}, ...o } = {}) {
  const e = new HandEngine({ rules: createRules(rules), dealer: 0, wallOrder: buildWall({ dora: 'N', ...script }), ...o });
  return e.start();
}
/** 打出某種牌 @param {HandEngine} e @param {number} seat @param {string} label @param {boolean} [ready] */
function drop(e, seat, label, ready = false) {
  const p = e.players[seat], kind = kindFromLabel(label), tile = [...(p.drawn === null ? [] : [p.drawn]), ...p.hand].find((id) => kindOf(id) === kind);
  assert.notEqual(tile, undefined, `座位 ${seat} 沒有 ${label}`);
  e.submit(seat, { type: 'discard', tile, ready });
}
/** 能吃碰胡的人：指定的照做，其他人跳過 @param {HandEngine} e @param {Record<number, any>} [acts] */
function answer(e, acts = {}) {
  while (e.phase === 'claim' || e.phase === 'robKong') for (const r of e.pending()) e.submit(r.seat, acts[r.seat] ?? { type: 'pass' });
}
const can = (/** @type {HandEngine} */ e, /** @type {number} */ seat, /** @type {string} */ type) => !!e.requestFor(seat)?.options.some((/** @type {any} */ o) => o.type === type);

// 四家都聽 5p 之類的共用配牌：座位 1、2、3 都是斷么、聽 5p
const WAIT_5P = ['234m 678m 234s 46p 88p', '234m 678m 678s 46p 22p', '345m 567m 345s 46p 66s'];

test('一炮三響：三家都算，本場與立直棒只給放槍者最近的下家', () => {
  const run = (/** @type {any} */ o) => {
    const x = deal({ hands: ['19m 1234s EESSWW 5p', ...WAIT_5P], draws: '9s' }, o);
    drop(x, 0, '5p');
    assert.deepEqual([1, 2, 3].map((s) => can(x, s, 'ron')), [true, true, true]);
    answer(x, { 1: { type: 'ron' }, 2: { type: 'ron' }, 3: { type: 'ron' } });
    return x;
  };
  const e = run({ honba: 2, deposits: 1 }), base = /** @type {any} */ (run({}).result).wins.map((/** @type {any} */ w) => w.points);
  const r = /** @type {any} */ (e.result);
  assert.deepEqual(r.wins.map((/** @type {any} */ w) => w.seat), [1, 2, 3]);
  const plain = r.wins.map((/** @type {any} */ w) => w.points);
  assert.equal(r.deltas[1], plain[0] + 1000);
  assert.equal(r.deltas[2], plain[1]);
  assert.equal(r.deltas.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0), 1000); // 多出來的是場上那根立直棒
  assert.deepEqual(plain, [base[0] + 600, base[1], base[2]]);
});

test('一炮三響可以設成流局，或只有最近的下家胡', () => {
  const script = { hands: ['19m 1234s EESSWW 5p', ...WAIT_5P], draws: '9s' }, all = { 1: { type: 'ron' }, 2: { type: 'ron' }, 3: { type: 'ron' } };
  const a = deal(script, { rules: { multipleRon: 2 } }); drop(a, 0, '5p'); answer(a, all);
  assert.equal(a.result?.reason, '三家和');
  const b = deal(script, { rules: { multipleRon: 1 } }); drop(b, 0, '5p'); answer(b, all);
  assert.deepEqual(b.result?.wins.map((w) => w.seat), [1]);
});

test('四風連打：第一巡四家打同一種風牌，中間沒有人吃碰', () => {
  const hands = ['147m 258p 369s ESWN', '147m 258p 369s ESWC', '258m 369p 147s ESWF', '369m 147p 258s ESWP'];
  const e = deal({ hands, draws: '9m 9m 9m 9p' });
  for (const s of [0, 1, 2, 3]) { drop(e, s, 'E'); answer(e); }
  assert.equal(e.result?.reason, '四風連打');
  const off = deal({ hands, draws: '9m 9m 9m 9p' }, { rules: { abortiveDraws: false } });
  for (const s of [0, 1, 2, 3]) { drop(off, s, 'E'); answer(off); }
  assert.equal(off.result, null);
});

test('國士無雙可以搶暗槓，別的牌型不行；規則可以關掉', () => {
  const script = { hands: ['EEE 234m 567p 234s 8s', '19m 19p 19s SWNCFPP', '234m 678m 678s 46p 22p'], draws: 'E' };
  const e = deal(script);
  e.submit(0, { type: 'concealedKong', kind: kindFromLabel('E') });
  assert.equal(e.phase, 'robKong');
  assert.deepEqual(e.pending().map((r) => /** @type {any} */ (r).seat), [1]);
  answer(e, { 1: { type: 'ron' } });
  assert.equal(e.result?.wins[0].score.yakuman, 1);
  assert.equal(e.result?.loser, 0);
  const off = deal(script, { rules: { robConcealedKong: false } });
  off.submit(0, { type: 'concealedKong', kind: kindFromLabel('E') });
  assert.equal(off.phase, 'turn');
});

/** 座位 2 碰中、碰發，再碰座位 0 打的白（包牌），單騎 @param {number} honba */
function dragons(honba) {
  const e = deal({ hands: ['147m 258p 369s C F P 9s', '147m 258p 369s 5s EES', 'CC FF PP 234m 5m 1p 9p W', '258m 369p 147s 5s NNW'], draws: '1m 6m 6p 7s 8s' }, { honba });
  for (const label of ['C', 'F', 'P']) {
    drop(e, 0, label);
    answer(e, { 2: { type: 'pong' } });
    drop(e, 2, label === 'C' ? 'W' : label === 'F' ? '1p' : '9p');
    answer(e);
    if (label === 'P') break;
    e.submit(3, { type: 'discard', tile: e.players[3].drawn }); answer(e);
  }
  return e;
}

test('包牌：碰出第三組三元牌的人負責；自摸全付、榮和跟放槍的人各付一半、本場由包牌的人付', () => {
  const e = dragons(1);
  assert.deepEqual(e.players[2].liable, { seat: 0, yaku: '大三元' });
  // 座位 2 手上 234m 5m，聽 2m、5m。直接指定誰放槍
  const five = [...Array(136).keys()].filter((id) => kindOf(id) === kindFromLabel('5m') && !e.players.some((p) => p.hand.includes(id) || p.drawn === id));
  assert.ok(five.length);
  /** @param {(e: HandEngine) => void} end */
  const deltas = (end) => { const x = dragons(1); end(x); return x.result?.deltas; };
  const X = /** @type {any} */ (HandEngine.prototype);
  assert.deepEqual(deltas((x) => { x.players[2].drawn = five[0]; X.finish.call(x, [2], null, 'tsumo', five[0]); }), [-32300, 0, 32300, 0]);
  assert.deepEqual(deltas((x) => { x.players[3].discards.push({ tile: five[0], claimed: false, readyDeclared: false, fromDrawn: false }); X.finish.call(x, [2], 3, 'ron', five[0]); }), [-16300, 0, 32300, -16000]);
  assert.deepEqual(deltas((x) => { x.players[0].discards.push({ tile: five[0], claimed: false, readyDeclared: false, fromDrawn: false }); X.finish.call(x, [2], 0, 'ron', five[0]); }), [-32300, 0, 32300, 0]);
});

test('天和拿最高分的那張當作胡的牌', () => {
  const script = { hands: ['111m 333p 555s 777s S'], draws: 'S' }, name = (/** @type {HandEngine} */ e) => { e.submit(0, { type: 'tsumo' }); return e.result?.items.map((i) => i.name); };
  assert.deepEqual(name(deal(script)), ['天和', '四暗刻單騎']);
  const other = { hands: ['11m 333p 555s 777s SS'], draws: '1m' }; // 最後摸的是刻子，照規則仍可當單騎
  assert.deepEqual(name(deal(other)), ['天和', '四暗刻單騎']);
  assert.deepEqual(name(deal(other, { rules: { heavenlyBest: false } })), ['天和', '四暗刻']);
});

test('聽牌：四張都在暗手的單騎不算；副露用掉的算', () => {
  const counts = (/** @type {string} */ text) => countsOfIds(allocateIds(parseKinds(text), new Set()));
  assert.deepEqual(waits(counts('1111m'), 1), []);
  assert.deepEqual(waits(counts('1m'), 0), [0]);
});

test('立直後暗槓：聽的牌種不變才行', () => {
  const kong = (/** @type {string} */ hand, /** @type {string} */ draw, /** @type {string} */ first) => {
    const e = deal({ hands: [hand, '247m 258p 369s ESWN'], draws: `${first} 9p 9p 9p ${draw}` });
    drop(e, 0, first, true); answer(e);
    for (const s of [1, 2, 3]) { drop(e, s, '9p'); answer(e); }
    return can(e, 0, 'concealedKong');
  };
  assert.equal(kong('111m 456p 456s 78s CC', '1m', 'W'), true);
  assert.equal(kong('3334m 456p 456s 777s', '3m', 'W'), false); // 槓了就不聽 2m、5m
});

/** @param {any} resume @param {Partial<{type:string, winners:number[], deltas:number[], tenpai:boolean[]}>} hand */
function endOf(resume, hand) {
  const m = new Match({ startingDealer: 0, seed: 'end', resume });
  m.dealer = resume.roundHand;
  m.startHand();
  /** @type {any} */ (m).hand.result = { type: hand.type ?? 'win', reason: hand.type === 'draw' ? '荒牌流局' : null, winner: hand.winners?.[0] ?? null, winType: 'ron', loser: null, tai: 1, wins: (hand.winners ?? []).map((seat) => ({ seat })), deltas: hand.deltas ?? [0, 0, 0, 0], tenpai: hand.tenpai ?? [false, false, false, false] };
  m.finishHand();
  return m;
}

test('整場何時結束：延長、莊家連莊、一炮多響、零點', () => {
  const last = { roundWind: 1, roundHand: 3 }, extra = { roundWind: 2, roundHand: 0 };
  assert.equal(endOf({ ...last, scores: [4000, 0, 0, -4000] }, { winners: [1] }).over, false, '沒有人到 30000 就延長');
  assert.equal(endOf({ ...last, scores: [5000, 0, 0, -5000] }, { winners: [1] }).over, true);
  assert.equal(endOf({ ...last, scores: [0, 0, -6000, 6000] }, { winners: [3] }).over, true, '莊家第一名又胡：結束');
  assert.equal(endOf({ ...last, scores: [7000, 0, -13000, 6000] }, { winners: [3] }).over, false, '莊家不是第一名：連莊');
  assert.equal(endOf({ ...extra, scores: [4000, 6000, -5000, -5000] }, { winners: [0] }).over, true, '延長時有人到就結束');
  assert.equal(endOf({ ...extra, scores: [4000, 6000, -5000, -5000] }, { winners: [0, 2] }).over, false, '一炮多響、莊家也胡：連莊優先');
  assert.equal(endOf({ roundWind: 2, roundHand: 3, scores: [0, 0, 0, 0] }, { winners: [1] }).over, true, '西四局結束就不再延長');
  assert.equal(endOf({ roundWind: 0, roundHand: 0, scores: [-25000, 25000, 0, 0] }, { winners: [1] }).over, false, '剛好零點繼續');
  assert.equal(endOf({ roundWind: 0, roundHand: 0, scores: [-25100, 25100, 0, 0] }, { winners: [1] }).over, true);
});

test('最後總分：25000 返、順位點 15／5，場上的立直棒給第一名', () => {
  const m = endOf({ roundWind: 1, roundHand: 3, deposits: 1, scores: [9000, 0, -4000, -6000] }, { winners: [1] });
  // 胡牌的人會先收走立直棒，這裡直接指定結果，所以棒子還在場上
  assert.deepEqual(m.placement?.map((p) => [p.seat, p.points, p.total]), [[0, 35000, 25], [1, 25000, 5], [2, 21000, -9], [3, 19000, -21]]);
});

test('四槓散了：第四次槓之後打出去的牌只能胡，不會再問要不要吃碰', () => {
  const e = deal({ hands: ['', '55m 123p 456p 789p 9s 9s', '46m 123s 456s 789s EE'] });
  const tile = allocateIds(parseKinds('5m'), new Set(e.players.flatMap((p) => p.hand)))[0];
  const types = () => [1, 2].map((s) => (e.claimOptions(tile, 0).get(s) ?? []).map((o) => o.type));
  assert.deepEqual(types(), [['ron', 'pong', 'pass'], ['ron', 'pass']]);
  e.kongs = [1, 1, 2, 0];
  assert.deepEqual(types(), [['ron', 'pass'], ['ron', 'pass']], '不同家開的四次槓');
  e.kongs = [4, 0, 0, 0];
  assert.deepEqual(types()[0], ['ron', 'pong', 'pass'], '同一家開四次照常');
});

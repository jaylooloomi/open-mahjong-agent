// @ts-nocheck
/** mahjong-helper 的轉接。沒有先跑 setup/mahjong-helper.sh 的電腦會跳過 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createBot } from '../../src/ai/riichi/bots.js';
import { EXT, createAgent, entrant } from '../../scripts/riichi-lab/bench/entrants.js';
import { Feed, possibleActions } from '../../scripts/riichi-lab/bench/mjai.js';
import { playMatch } from '../../scripts/riichi-lab/bench/play.js';

const BIN = join(EXT, 'mahjong-helper', `mahjong-helper-mjai${process.platform === 'win32' ? '.exe' : ''}`);
const skip = existsSync(BIN) ? false : '沒有安裝 mahjong-helper';

/** 整串事件交給一個新的程序，回傳每個 request_action 的回答 */
function ask(lines) {
  const r = spawnSync(BIN, [], { input: lines.map((e) => `${JSON.stringify(e)}\n`).join(''), encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
/** '123m55pr1sEE' → 牌名 */
const tiles = (s) => [...s.matchAll(/([1-9r]+)([mps])|([ESWNPFC])/g)].flatMap(([, d, k, h]) => (h ? [h] : [...d.matchAll(/([1-9])(r?)/g)].map(([, n, r]) => `${n}${k}${r}`)));
const start = (hand, o = {}) => [{ type: 'start_game', id: 0, names: [] }, { type: 'start_kyoku', bakaze: 'E', dora_marker: '1s', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, scores: [25000, 25000, 25000, 25000], tehais: [tiles(hand), ...[1, 2, 3].map(() => new Array(13).fill('?'))], ...o }];
const cuts = (hand, drawn) => [...[...new Set(tiles(hand))].map((pai) => ({ type: 'dahai', actor: 0, pai, tsumogiri: false })), { type: 'dahai', actor: 0, pai: drawn, tsumogiri: true }];
const request = (possible_actions, seq = 1) => ({ type: 'request_action', seq, possible_actions });
const draw = (hand, pai, more = [], o = {}) => [...start(hand, o), { type: 'tsumo', actor: 0, pai }, request([...cuts(hand, pai), ...more])];
const NONE = { type: 'none' };
const others = (...list) => list.flatMap(([actor, pai]) => [{ type: 'tsumo', actor, pai: '?' }, { type: 'dahai', actor, pai, tsumogiri: false }]);

test('牌名：白發中的編號、赤五', { skip }, () => {
  // 發、中都是孤張；寶牌是哪一張，就留哪一張
  const hand = '234m456p3367s1sFC';
  assert.equal(ask(draw(hand, '9m', [], { dora_marker: 'P' }))[0].info.attack === 'F', false);
  const [p] = ask(draw('24m46p3367s19sFFC', '9m', [], { dora_marker: 'P' })), [f] = ask(draw('24m46p3367s19sFCC', '9m', [], { dora_marker: 'F' }));
  assert.notEqual(p.pai, 'F'); assert.notEqual(f.pai, 'C');
  const honor = (marker) => ask(draw('234m456p3367sPFC', '9s', [], { dora_marker: marker }))[0];
  assert.ok(['P', 'C'].includes(honor('P').pai), '指示牌白 → 寶牌發，發留著');
  assert.ok(['P', 'F'].includes(honor('F').pai), '指示牌發 → 寶牌中，中留著');
  assert.ok(['F', 'C'].includes(honor('C').pai), '指示牌中 → 寶牌白，白留著');
  // 要切五筒：有普通的就切普通的，只剩赤的才切赤的
  const red = ask([...draw('123m456m789m99s5rp', '9s')]);
  assert.deepEqual([red[0].pai, red[0].tsumogiri], ['5pr', false]);
  const plain = ask([...draw('123m456m789m99s5p', '9s')]);
  assert.deepEqual([plain[0].pai, plain[0].tsumogiri], ['5p', false]);
});

test('立直分兩段；宣言牌是它的第一推薦', { skip }, () => {
  const hand = '234m567p345s6788s', reach = { type: 'reach', actor: 0, candidates: [{ pai: 'E', tsumogiri: true }, { pai: '8s', tsumogiri: false }] };
  const [first] = ask(draw(hand, 'E', [reach]));
  assert.equal(first.type, 'reach'); assert.match(first.fill, /^立直/); assert.equal(first.info.attack, 'E');
  const [, second] = ask([...draw(hand, 'E', [reach]), { type: 'reach', actor: 0 }, request([{ type: 'dahai', actor: 0, pai: 'E', tsumogiri: true }, { type: 'dahai', actor: 0, pai: '8s', tsumogiri: false }], 2)]);
  assert.deepEqual([second.type, second.pai, second.tsumogiri, second.seq, second.fill], ['dahai', 'E', true, 2, undefined]);
  // 介面沒有讓它立直（點數不夠等）就照樣切
  assert.deepEqual(ask(draw(hand, 'E'))[0].pai, 'E');
});

test('和牌：自摸、榮和、立直後；都是它自己認得的', { skip }, () => {
  const hand = '234m567p345s6788s', win = (o) => ({ type: 'hora', actor: 0, ...o });
  const tsumo = ask(draw(hand.replace('6788s', '678s8s'), '8s', [win({ target: 0, pai: '8s' })]))[0];
  assert.deepEqual([tsumo.type, tsumo.fill], ['hora', undefined]);
  const reach = { type: 'reach', actor: 0, candidates: [{ pai: 'E', tsumogiri: true }] };
  const lines = [...draw(hand, 'E', [reach]), { type: 'reach', actor: 0 }, request([{ type: 'dahai', actor: 0, pai: 'E', tsumogiri: true }, { type: 'dahai', actor: 0, pai: '6s', tsumogiri: false }], 2), { type: 'dahai', actor: 0, pai: 'E', tsumogiri: true }, { type: 'reach_accepted', actor: 0 },
    ...others([1, '9s'], [2, '1m'], [3, '8s']), request([win({ target: 3, pai: '8s' }), NONE], 3)];
  const ron = ask(lines)[2];
  assert.deepEqual([ron.type, ron.target, ron.fill], ['hora', 3, undefined]);
});

test('碰：碰完切它一起推薦的那張；大明槓不叫', { skip }, () => {
  const hand = '234m567p34s88sCC9p', before = [...start(hand, { dora_marker: 'F', oya: 3, kyoku: 4 }), { type: 'tsumo', actor: 3, pai: '?' }, { type: 'dahai', actor: 3, pai: 'C', tsumogiri: true }];
  const pon = { type: 'pon', actor: 0, target: 3, pai: 'C', consumed: ['C', 'C'] };
  const after = [...before, request([pon, NONE]), pon, request([...new Set(tiles(hand))].filter((x) => x !== 'C').map((pai) => ({ type: 'dahai', actor: 0, pai, tsumogiri: false })), 2)];
  const [a, b] = ask(after);
  assert.equal(a.type, 'pon'); assert.match(a.fill, /^吃碰/);
  assert.equal(a.info.call, `CC>${b.pai}`); assert.equal(b.pai, '9p'); assert.equal(b.fill, undefined);
  const three = '234m567p34s8sCCC9p', kan = { type: 'daiminkan', actor: 0, target: 3, pai: 'C', consumed: ['C', 'C', 'C'] };
  const [k] = ask([...start(three, { dora_marker: 'F', oya: 3, kyoku: 4 }), { type: 'tsumo', actor: 3, pai: '?' }, { type: 'dahai', actor: 3, pai: 'C', tsumogiri: true }, request([{ ...pon }, kan, NONE])]);
  assert.match(k.fill, /不槓/); assert.notEqual(k.type, 'daiminkan');
});

test('暗槓不槓；九種九牌流局；國士照樣和：都標成自己補的', { skip }, () => {
  const k = ask(draw('111m234567p34s99s', '1m', [{ type: 'ankan', actor: 0, consumed: ['1m', '1m', '1m', '1m'] }]))[0];
  assert.equal(k.type, 'dahai'); assert.match(k.fill, /不槓/);
  const nine = ask(draw('19m19p19sESWNPFC', '5m', [{ type: 'ryukyoku', actor: 0, reason: 'kyushukyuhai' }]))[0];
  assert.deepEqual([nine.type, nine.fill], ['ryukyoku', '九種九牌：流局']);
  const orphans = ask(draw('19m19p19sESWNPFC', '1m', [{ type: 'hora', actor: 0, target: 0, pai: '1m' }]))[0];
  assert.deepEqual([orphans.type, orphans.fill], ['hora', '和牌：它不認得國士']);
});

test('有人立直、自己沒聽：切它的防守推薦（現物）', { skip }, () => {
  const hand = '2468m3579p2468sW', one = [...draw(hand, 'E'), { type: 'dahai', actor: 0, pai: 'E', tsumogiri: true }, { type: 'tsumo', actor: 1, pai: '?' }, { type: 'reach', actor: 1 }, { type: 'dahai', actor: 1, pai: '6m', tsumogiri: false }, { type: 'reach_accepted', actor: 1 }, ...others([2, 'N'], [3, 'N']), { type: 'tsumo', actor: 0, pai: '9m' }, request(cuts(hand, '9m'), 2)];
  const r = ask(one)[1];
  assert.equal(r.info.danger, true); assert.equal(r.info.defence, '6m'); assert.equal(r.pai, '6m');
  // 現物是五筒，手上有赤的和普通的：切普通的
  const five = one.map((e) => (e.type === 'start_kyoku' ? { ...e, tehais: [tiles('2468m35r59p2468sW'), ...e.tehais.slice(1)] } : e.actor === 1 && e.type === 'dahai' ? { ...e, pai: '5p' } : e.seq === 2 ? request(cuts('2468m35r59p2468sW', '9m'), 2) : e));
  const r5 = ask(five)[1];
  assert.deepEqual([r5.info.defence, r5.pai], ['5p', '5p']);
});

test('場面對不起來就回報 error，不會自己換打法；下一局恢復', { skip }, () => {
  const lines = [...start('1111m234p567s999s'), ...others([1, '1m']), { type: 'tsumo', actor: 0, pai: 'E' }, request(cuts('1111m234p567s999s', 'E')), ...draw('234m567p345s6788s', 'E').slice(1)];
  const [bad, good] = ask(lines);
  assert.equal(bad.type, 'error'); assert.equal(good.pai, 'E');
});

test('實際對打：碰槓立直和牌流局都走過，沒有出錯；看不到的牌換掉、重跑一次，回答都一樣', { skip }, async () => {
  const bot = createAgent(entrant('mahjong-helper')), basic = createBot('basic'), LIMIT = 45;
  let asked = 0, feed = null, sent = [];
  const real = [], fake = [], kinds = new Set();
  const mine = { reset() { bot.reset(); feed = new Feed(0); }, decide(obs, req, match) {
    if (asked >= LIMIT) { return basic.decide(obs, req); }
    asked++;
    const { hand } = match, fresh = feed.take(match);
    for (const e of fresh) kinds.add(e.type);
    if (fresh.some((e) => e.type === 'start_kyoku')) sent = fresh.slice(fresh.findLastIndex((e) => e.type === 'start_kyoku')); else sent.push(...fresh);
    const swapped = hide(hand, 0), again = new Feed(0).take({ ...match, hand: swapped, current: match.current });
    fake.push(...again, request(possibleActions(swapped, req), asked));
    const action = bot.decide(obs, req, match);
    real.push(...[{ type: 'start_game', id: 0, names: [] }, ...sent], request(possibleActions(hand, req), asked));
    return action;
  } };
  playMatch({ agents: [mine, createBot('random', { seed: '換牌' }), createBot('standard'), basic], seed: '換牌' });
  await bot.close();
  const { illegal, timeout, crash, error } = bot.faults;
  assert.deepEqual([illegal, timeout, crash, error], [0, 0, 0, 0]);
  assert.equal(asked, LIMIT);
  for (const type of ['tsumo', 'dahai', 'pon', 'chi']) assert.ok(kinds.has(type), type);
  const a = ask(real), b = ask(fake);
  assert.equal(a.length, LIMIT); assert.ok(a.every((r) => r.type !== 'error'), JSON.stringify(a.find((r) => r.type === 'error')));
  assert.deepEqual(a, b);
});

/** 把這一家看不到的牌互相對調 */
function hide(hand, seat) {
  const shown = new Set(hand.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards.map((d) => d.tile), ...(p.seat === seat ? [...p.hand, p.drawn] : [])]).concat(hand.doraIndicators));
  const hidden = Array.from({ length: 136 }, (_, i) => i).filter((id) => !shown.has(id)), swap = new Map(hidden.map((id, i) => [id, hidden[(i + 7) % hidden.length]])), to = (id) => swap.get(id) ?? id;
  return Object.assign(Object.create(Object.getPrototypeOf(hand)), hand, {
    seed: '別的種子', wall: { ...hand.wall, tiles: hand.wall.tiles.map(to) },
    players: hand.players.map((p) => (p.seat === seat ? p : { ...p, hand: p.hand.map(to), drawn: p.drawn === null ? null : to(p.drawn) })),
    events: hand.events.map((e) => (e.seat === seat || e.type === 'handStart' ? e : e.type === 'deal' ? { ...e, data: { tiles: e.data.tiles.map(to), order: e.data.order.map(to) } } : e.type === 'draw' ? { ...e, tile: to(e.tile) } : e)).filter((e) => e.type !== 'pass'),
  });
}

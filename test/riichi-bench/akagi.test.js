// @ts-nocheck
/** Akagi 內建打法的轉接。沒裝（沒跑過 setup/akagi.sh）就跳過 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { createBot } from '../../src/ai/riichi/bots.js';
import { EXT, createAgent, entrant } from '../../scripts/riichi-lab/bench/entrants.js';
import { Feed, possibleActions } from '../../scripts/riichi-lab/bench/mjai.js';
import { playMatch } from '../../scripts/riichi-lab/bench/play.js';

const PROGRAM = entrant('akagi').command.replace('{ext}', EXT).replace('{exe}', process.platform === 'win32' ? '.exe' : '');
const skip = existsSync(PROGRAM) ? false : '沒裝 Akagi：先跑 setup/akagi.sh', open = [];
const start = () => { const bot = createAgent(entrant('akagi')); open.push(bot); return bot; };
after(() => Promise.all(open.map((b) => b.close())));

const HIDDEN = new Array(13).fill('?'), CLEAN = { illegal: 0, timeout: 0, crash: 0, error: 0 };
const clean = (bot) => { const { fill, ...bad } = bot.faults; assert.deepEqual(bad, CLEAN); return fill; };
const list = (text) => text.split(' ');
/** 一局的開頭，自己是座位 0（莊家） */
const deal = (hand, o = {}) => [{ type: 'start_game', id: 0, names: ['0', '1', '2', '3'] }, { type: 'start_kyoku', bakaze: 'E', dora_marker: '1s', kyoku: 1, honba: 0, kyotaku: 0, oya: 0, scores: [25000, 25000, 25000, 25000], tehais: [list(hand), HIDDEN, HIDDEN, HIDDEN], ...o }];
const cut = (actor, pai, tsumogiri = true) => ({ type: 'dahai', actor, pai, tsumogiri });
const draw = (actor, pai = '?') => ({ type: 'tsumo', actor, pai });
const cuts = (hand, drawn) => [...[...new Set(list(hand))].map((p) => cut(0, p, false)), cut(0, drawn)];
/** 直接送一串事件再問一次 */
function ask(bot, events, possible) {
  const seq = ++bot.seq;
  bot.pipe.write([...events, { type: 'request_action', seq, possible_actions: possible }].map((e) => `${JSON.stringify(e)}\n`).join(''));
  const { seq: got, ...reply } = JSON.parse(bot.pipe.read(20000).line);
  assert.equal(got, seq);
  return reply;
}
/** 莊家先打一張，下家打 pai，問要不要叫 */
const called = (hand, drawn, first, from, pai) => [...deal(hand), draw(0, drawn), cut(0, first, first === drawn), draw(from), cut(from, pai)];
const ron = (from, pai) => ({ type: 'hora', actor: 0, target: from, pai }), NONE = { type: 'none' };

test('字牌編號：白發中不會弄混', { skip }, () => {
  const bot = start();
  // 聽白、中雙碰：和這兩種才有牌、有役
  const hand = '1m 2m 3m 4p 5p 6p 7s 8s 9s P P C C', ask1 = (pai) => ask(bot, called(hand, '9m', '9m', 3, pai), [ron(3, pai), NONE]);
  assert.deepEqual(['P', 'C', 'F'].map((p) => ask1(p).type), ['hora', 'hora', 'none']);
  // 國士聽發
  const orphans = '1m 9m 1p 9p 1s 9s E S W N P C C';
  assert.deepEqual(['F', 'P'].map((p) => ask(bot, called(orphans, '5m', '5m', 3, p), [ron(3, p), NONE]).type), ['hora', 'none']);
});

test('赤五：不是非打不可就先打普通的五；只有赤的時候照樣能打', { skip }, () => {
  const bot = start();
  // 其他都成形，多一組 5s 5sr：兩張都能打時打普通的
  const hand = '1m 2m 3m 4m 5m 6m 7p 8p 9p E E 5s 5sr', all = cuts(hand, 'E');
  const only = all.filter((a) => a.pai.startsWith('5s'));
  const reply = ask(bot, [...deal(hand), draw(0, 'E')], only);
  assert.equal(reply.pai, '5s');
  const red = ask(bot, [...deal(hand), draw(0, 'E')], only.filter((a) => a.pai === '5sr'));
  assert.deepEqual([red.type, red.pai], ['dahai', '5sr']);
});

test('立直分兩段：先喊，再從能當宣言牌的裡面挑', { skip }, () => {
  const bot = start(), hand = '2m 3m 4m 5p 6p 7p 3s 4s 5s 6s 7s 9p W', candidates = [{ pai: 'W', tsumogiri: false }]; // 聽 2、5、8 索
  assert.deepEqual(ask(bot, [...deal(hand), draw(0, '9p')], [...cuts(hand, '9p'), { type: 'reach', actor: 0, candidates }]), { type: 'reach', actor: 0, candidates });
  assert.deepEqual(ask(bot, [{ type: 'reach', actor: 0 }], candidates.map((c) => cut(0, c.pai, c.tsumogiri))), cut(0, 'W', false));
});

test('吃碰槓、自摸、九種九牌：回答都是裁判給的動作', { skip }, () => {
  const bot = start(), has = (reply, possible) => { const { fill, ...a } = reply; assert.ok(possible.some((p) => isDeepStrictEqual(p, a)), JSON.stringify(reply)); return a.type; };
  const claim = (type, from, pai, consumed) => ({ type, actor: 0, target: from, pai, consumed: list(consumed) });
  // 碰白：已經有寶牌和順子，模型會碰
  const pon = [claim('pon', 1, 'P', 'P P'), NONE];
  assert.equal(has(ask(bot, called('2s 2s 3m 4m 5mr 6p 7p 8p 4s 6s P P 9m', 'N', 'N', 1, 'P'), pon), pon), 'pon');
  // 碰了以後打牌沒有摸牌，只能手切
  const after = [...new Set(list('2s 3m 4m 5mr 6p 7p 8p 4s 6s 9m'))].map((p) => cut(0, p, false));
  const next = ask(bot, [{ type: 'pon', actor: 0, target: 1, pai: 'P', consumed: ['P', 'P'] }], after);
  assert.equal(has(next, after), 'dahai');
  const chi = [claim('chi', 3, '5s', '4s 6s'), NONE];
  has(ask(bot, called('2s 2s 3m 4m 5mr 6p 7p 8p 4s 6s P P P', 'N', 'N', 3, '5s'), chi), chi);
  const kong = [claim('pon', 1, '5m', '5mr 5m'), claim('daiminkan', 1, '5m', '5mr 5m 5m'), NONE];
  has(ask(bot, called('5mr 5m 5m 3m 4m 6p 7p 8p 4s 6s P P P', 'N', 'N', 1, '5m'), kong), kong);
  const four = '1m 1m 1m 3p 4p 5p 6p 7p 8p 2s 3s E E', own = [...cuts(four, '1m'), { type: 'ankan', actor: 0, consumed: ['1m', '1m', '1m', '1m'] }];
  has(ask(bot, [...deal(four), draw(0, '1m')], own), own);
  const win = '1m 2m 3m 3p 4p 5p 6p 7p 8p 2s 3s E E', tsumo = [{ type: 'hora', actor: 0, target: 0, pai: '4s' }, ...cuts(win, '4s')];
  assert.equal(has(ask(bot, [...deal(win), draw(0, '4s')], tsumo), tsumo), 'hora');
  const nine = '1m 9m 1p 9p 1s 9s E S W 3m 4p 5s 6s', abort = [...cuts(nine, 'N'), { type: 'ryukyoku', actor: 0, reason: 'kyushukyuhai' }];
  has(ask(bot, [...deal(nine), draw(0, 'N')], abort), abort);
  // 同巡振聽：原版的規則引擎不記得放過的牌，仍然要和；裁判不給，就改選分數次高的並標 fill
  const missed = [claim('pon', 3, 'P', 'P P'), NONE];
  const reply = ask(bot, called('1m 2m 3m 4p 5p 6p 7s 8s 9s P P C C', '9m', '9m', 3, 'P'), missed);
  has(reply, missed);
  assert.match(reply.fill, /裁判不允許模型選的和牌/);
});

test('一局沒打完就換下一局、事件有問題：狀態不會留到下一局', { skip }, () => {
  const bot = start(), hand = '1m 4m 7m 2p 5p 8p 3s 6s 9s E S W N', q = [draw(0, '9m')], first = ask(bot, [...deal(hand), ...q], cuts(hand, '9m'));
  // 壞事件：這一局都回報錯誤，不默默換打法
  assert.equal(ask(bot, [...deal(hand), { type: 'tsumo' }], cuts(hand, '9m')).type, 'error');
  assert.deepEqual(ask(bot, [...deal('1m 1m 1m 2m 3m 4m 5m 6m 7m 8m 9m 9m 9m'), draw(0, '5m'), { type: 'reach', actor: 0 }, ...deal(hand).slice(1), ...q], cuts(hand, '9m')), first);
});

test('整場：沒有出錯；同一個種子重跑、換一個新程序，每一步都一樣', { skip }, () => {
  const run = (bot) => { const steps = []; playMatch({ agents: [bot, createBot('basic'), createBot('standard'), createBot('basic')], seed: 'akagi-重現', onAction: (h, seat, r, a) => { if (!seat) steps.push(JSON.stringify(a)); } }); return steps; };
  const a = start(), one = run(a), two = run(a), three = run(start());
  assert.ok(one.length > 100);
  assert.deepEqual(two, one);
  assert.deepEqual(three, one);
  for (const bot of open) clean(bot);
});

test('看不到的牌全部換掉，決定不變', { skip }, () => {
  const bot = start(), other = start(), basic = createBot('basic');
  let checked = 0;
  const me = {
    reset: () => bot.reset(),
    decide(obs, req, match) {
      const { hand } = match, { seat } = req, action = bot.decide(obs, req, match);
      const shown = new Set(hand.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards.map((d) => d.tile), ...(p.seat === seat ? [...p.hand, p.drawn] : [])]).concat(hand.doraIndicators));
      const hidden = Array.from({ length: 136 }, (_, i) => i).filter((id) => !shown.has(id)), swap = new Map(hidden.map((id, i) => [id, hidden[(i + 7) % hidden.length]])), to = (id) => swap.get(id) ?? id;
      const fake = Object.assign(Object.create(Object.getPrototypeOf(hand)), hand, {
        seed: '別的種子', wall: { ...hand.wall, tiles: hand.wall.tiles.map(to) },
        players: hand.players.map((p) => (p.seat === seat ? p : { ...p, hand: p.hand.map(to), drawn: p.drawn === null ? null : to(p.drawn) })),
        events: hand.events.map((e) => (e.seat === seat ? e : e.type === 'deal' ? { ...e, data: { tiles: e.data.tiles.map(to), order: e.data.order.map(to) } } : e.type === 'draw' ? { ...e, tile: to(e.tile) } : e)),
      });
      const again = ask(other, new Feed(seat).take({ ...match, hand: fake, current: match.current }), possibleActions(fake, req));
      const mine = bot.lastReply;
      assert.deepEqual(again, mine);
      checked++;
      return action;
    },
  };
  // 記下每次決定的第一個回答（立直的第二段另外問）
  const real = bot.ask.bind(bot);
  bot.ask = (hand, req, possible) => { const reply = real(hand, req, possible); if (!(bot.feed.reached)) { const { seq, ...rest } = reply; bot.lastReply = rest; } return reply; };
  playMatch({ agents: [me, basic, createBot('basic'), createBot('basic')], seed: 'akagi-看不到' });
  assert.ok(checked > 80, String(checked));
  clean(bot);
});

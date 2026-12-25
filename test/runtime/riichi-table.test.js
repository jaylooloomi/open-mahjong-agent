// @ts-check
/** 日麻沙盒的牌局流程：用假時鐘走，檢查輪到你時能按什麼、按了會怎樣、時間到、結算、重開 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBot } from '../../src/ai/riichi/simple.js';
import { RiichiAuditor } from '../../src/core/riichi/auditor.js';
import { Match } from '../../src/core/riichi/match.js';
import { createRules } from '../../src/core/riichi/rules.js';
import { waits } from '../../src/core/riichi/shape.js';
import { isRedFive } from '../../src/core/riichi/tiles.js';
import { buildWall } from '../../src/core/riichi/wall.js';
import { Rng } from '../../src/core/rng.js';
import { countsOfIds, kindFromLabel, kindOf } from '../../src/core/tiles.js';
import { BANK_MS, RiichiTable, TURN_MS } from '../../src/runtime/riichi/table.js';
import { FakeClock } from './fake-clock.js';

/** 摸什麼打什麼、什麼都不要：局面照牌山走 */
const quiet = { decide: (/** @type {any} */ obs, /** @type {any} */ req) => (req.kind === 'turn' ? req.options.find((/** @type {any} */ o) => o.type === 'discard' && o.tile === obs.seats[req.seat].drawn && !o.ready) ?? req.options.find((/** @type {any} */ o) => o.type === 'discard') : { type: 'pass' }) };

/** 開一場，排好第一局的牌山 @param {any} script @param {any} [o] */
function open(script, { options = {}, bots = [quiet, quiet, quiet, quiet], ...o } = {}) {
  const clock = new FakeClock(), events = /** @type {any[]} */ ([]), errors = /** @type {any[]} */ ([]);
  const table = new RiichiTable({ clock, bots, options: { timer: false, ...options }, onEvents: (list) => events.push(...list), onError: (e) => errors.push(e) });
  table.play({ seed: 't', startingDealer: 0, ...(script ? { wallOrders: [buildWall({ dora: 'N', ...script })] } : {}), ...o });
  /** 時間往前走到條件成立 @param {() => any} ok @param {number} [ms] */
  const until = async (ok, ms = 60000) => {
    for (let t = 0; t <= ms; t += 50) {
      for (let i = 0; i < 6; i++) await Promise.resolve();
      if (errors.length) throw errors[0];
      if (ok()) return;
      clock.advance(50);
    }
    assert.fail(`等不到：${ok}（ask ${JSON.stringify(table.ask?.buttons)}，screen ${table.screen?.type}）`);
  };
  const mine = () => until(() => table.ask);
  const me = () => /** @type {any} */ (table.match?.hand?.players[0]);
  const tile = (/** @type {string} */ label) => [...me().hand, me().drawn].find((id) => id !== null && kindOf(id) === kindFromLabel(label));
  const ids = () => table.ask?.buttons.map((b) => b.id);
  return { table, clock, events, until, mine, me, tile, ids };
}
const JUNK = '147m 258p 369s ESWN';

test('輪到你：能打的牌都可以點、不能打別人的牌；打完換下家', async () => {
  const g = open({ hands: ['147m 258p 3691123s'], draws: '9m' });
  await g.mine();
  assert.deepEqual(g.ids(), []);
  assert.equal(g.table.ask?.selectable.size, 14);
  assert.equal(g.table.discard(g.table.match?.hand?.players[1].hand[0] ?? -1), false);
  assert.equal(g.table.discard(g.tile('9m')), true);
  assert.equal(g.table.discard(g.tile('1m')), false, '送出去之後不能再打一張');
  await g.until(() => g.me().discards.length === 1);
  assert.equal(g.table.flying?.seat, 0);
  await g.until(() => g.table.match?.hand?.players[1].discards.length === 1);
});

test('立直：按立直只能點打掉會聽牌的，可以取消；宣告後自動摸切；自摸要自己按', async () => {
  const g = open({ hands: ['234m 678m 234s 46p 88p'], draws: 'E S S S W N F F 5p', ura: '7p' });
  await g.mine();
  assert.deepEqual(g.ids(), ['ready', 'pass']);
  assert.ok(g.table.press('ready'));
  assert.deepEqual([...g.table.ask?.selectable ?? []].map(kindOf), [kindFromLabel('E')]);
  g.table.press('back');
  assert.equal(g.table.ask?.selectable.size, 14);
  g.table.press('ready');
  assert.deepEqual(g.table.waitsAfter(g.tile('E'))?.waits, [{ kind: kindFromLabel('5p'), left: 4 }]);
  g.table.discard(g.tile('E'));
  await g.until(() => g.me().ready.declared);
  assert.ok(g.table.calls.some((c) => c.seat === 0 && c.text === '立直'));
  await g.mine();
  assert.equal(g.me().discards.length, 2, '摸到西自動打出去');
  assert.deepEqual(g.ids(), ['tsumo', 'pass']);
  g.table.press('tsumo');
  await g.until(() => g.table.screen);
  const s = g.table.screen;
  assert.equal(s.type, 'win');
  assert.equal(s.winType, 'tsumo');
  assert.equal(s.ura.length, 1, '立直胡牌才看得到裏寶牌');
  assert.ok(s.win.score.items.some((/** @type {any} */ i) => i.name === '兩立直'), JSON.stringify(s.win.score.items));
  g.table.next();
  await g.until(() => g.table.screen?.type === 'scores');
  const { before, after, deltas } = g.table.screen;
  assert.deepEqual(before, [25000, 25000, 25000, 25000]);
  assert.equal(deltas[0], after[0] - 25000);
  assert.ok(deltas[0] > 0 && deltas.slice(1).every((/** @type {number} */ d) => d < 0));
  g.table.next();
  await g.until(() => g.table.match?.handNumber === 2);
  assert.equal(g.table.screen, null);
});

test('立直後放著不胡：把那張打掉，之後算振聽', async () => {
  const g = open({ hands: ['234m 678m 234s 46p 88p'], draws: 'E S S S 5p' });
  await g.mine();
  g.table.press('ready'); g.table.discard(g.tile('E'));
  await g.until(() => g.ids()?.includes('tsumo'));
  g.table.press('pass');
  await g.until(() => g.me().discards.length === 2);
  assert.equal(g.table.waitsAfter(null)?.furiten, true);
});

test('榮和：別人打出來可以和；不和就跳過', async () => {
  const script = { hands: ['234m 678m 234s 46p 88p'], draws: 'E 5p' };
  for (const id of ['ron', 'pass']) {
    const g = open(script);
    await g.mine();
    g.table.discard(g.tile('E'));
    await g.until(() => g.ids()?.includes('ron'));
    assert.equal(g.table.ask?.selectable.size, 0, '不是輪到你，不能打牌');
    g.table.press(id);
    if (id === 'ron') { await g.until(() => g.table.screen?.type === 'win'); assert.deepEqual([g.table.screen.winType, g.table.screen.loser], ['ron', 1]); assert.deepEqual(g.table.screen.ura, [], '沒立直就沒有裏寶牌'); }
    else await g.until(() => g.table.match?.hand?.players[2].discards.length === 1);
  }
});

test('吃：好幾種吃法讓你選，手上的赤五和普通五分開列；食替的牌不能打', async () => {
  // 上家（座位 3）打 4s，你有 3s 5s 赤5s 6s
  const g = open({ hands: ['3556s 147m 258p EES'], draws: 'W W C 4s' });
  await g.mine();
  g.table.discard(g.tile('W'));
  await g.until(() => g.ids()?.includes('chow'));
  g.table.press('chow');
  assert.equal(g.table.ask?.mode, 'variants');
  const list = g.table.ask?.variants ?? [];
  assert.equal(new Set(list.map((v) => v.tiles.join())).size, list.length, '沒有重複');
  assert.ok(list.some((v) => v.tiles.some(isRedFive)) && list.some((v) => v.tiles.every((t) => !isRedFive(t))));
  const n = list.findIndex((v) => v.tiles.map(kindOf).join() === [20, 22].join() && v.tiles.every((t) => !isRedFive(t)));
  assert.ok(n >= 0);
  const want = list[n].tiles;
  g.table.choose(n);
  await g.until(() => g.me().melds.length === 1);
  assert.ok(want.every((t) => g.me().melds[0].tiles.includes(t)), '用的就是選的那兩張');
  await g.mine();
  assert.equal(g.table.ask?.req.kind, 'turn');
});

test('碰、大明槓、暗槓：按了就成立，槓完摸嶺上牌', async () => {
  const hands = ['CCC FFF 147m 258p E'];
  const pong = open({ hands, draws: '9m C' });
  await pong.mine(); pong.table.discard(pong.tile('9m'));
  await pong.until(() => pong.table.ask);
  assert.deepEqual(pong.ids(), ['pong', 'kong', 'pass']);
  pong.table.press('pong');
  await pong.until(() => pong.me().melds[0]?.type === 'pong');
  assert.ok(pong.table.calls.some((c) => c.text === '碰'));

  const kong = open({ hands, draws: '9m C', rinshan: '9p' });
  await kong.mine(); kong.table.discard(kong.tile('9m'));
  await kong.until(() => kong.table.ask);
  kong.table.press('kong');
  await kong.until(() => kong.me().melds[0]?.type === 'kong' && kong.table.ask);
  assert.equal(kindOf(kong.me().drawn), kindFromLabel('9p'));

  const both = open({ hands: ['CCCC FFF 147m 258p'], draws: 'F' });
  await both.mine();
  both.table.press('kong');
  assert.deepEqual(both.table.ask?.variants.map((v) => kindOf(v.tiles[0])).sort(), [31, 32], '兩種槓讓你選');
  assert.equal(both.table.discard(both.tile('1m')), false, '選槓的時候不能打牌');
  both.table.choose(0);
  await both.until(() => both.me().melds.length === 1);
});

test('自動：自動和牌、不吃碰槓、自動摸切、代打', async () => {
  const win = open({ hands: ['234m 678m 234s 46p 88p'], draws: 'E 5p' }, { options: { autoWin: true } });
  await win.mine(); win.table.discard(win.tile('E'));
  await win.until(() => win.table.screen?.type === 'win');

  const skip = open({ hands: ['CCC FFF 147m 258p E'], draws: '9m C' }, { options: { noCall: true } });
  await skip.mine(); skip.table.discard(skip.tile('9m'));
  await skip.until(() => skip.table.match?.hand?.players[1].discards.length === 1 && skip.table.match.hand.phase !== 'claim');
  assert.equal(skip.me().melds.length, 0);

  const drop = open({ hands: ['147m 258p 369s ESWN'], draws: '9m 9m 9m 9m' });
  await drop.mine();
  drop.table.set({ autoDrop: true });
  await drop.until(() => drop.me().discards.length === 2);
  assert.equal(kindOf(drop.me().discards[0].tile), kindFromLabel('9m'));

  const auto = open(null, { bots: [0, 1, 2, 3].map(() => createBot('simple')) });
  await auto.mine();
  auto.table.set({ autoPlay: true });
  await auto.until(() => (auto.table.match?.handNumber ?? 0) >= 2, 900000);
});

test('倒數：先用這一手的 5 秒，再用這一局的 20 秒，用完自動摸切；別人打的牌逾時就跳過', async () => {
  const g = open({ hands: ['CCC FFF 147m 258p E'], draws: '9m C' }, { options: { timer: true } });
  await g.mine();
  g.clock.advance(3000);
  assert.ok(Math.abs((g.table.ask?.base ?? 0) - 2000) <= 200);
  assert.equal(g.table.bank, BANK_MS);
  g.clock.advance(4000);
  assert.ok(Math.abs(g.table.bank - (BANK_MS + TURN_MS - 7000)) <= 200);
  g.clock.advance(BANK_MS);
  await g.until(() => g.me().discards.length === 1);
  assert.equal(kindOf(g.me().discards[0].tile), kindFromLabel('9m'));
  await g.until(() => g.table.ask);
  assert.equal(g.table.bank, 0);
  g.clock.advance(TURN_MS + 400);
  await g.until(() => !g.table.ask);
  await g.until(() => g.table.match?.hand?.players[2].discards.length === 1);
  assert.equal(g.me().melds.length, 0);
});

test('重開：舊的那場不會再動；停掉後時鐘上不留東西', async () => {
  const g = open({ hands: [JUNK], draws: '9m' });
  await g.mine();
  const old = g.table.match;
  g.table.play({ seed: 'again', startingDealer: 1 });
  await g.until(() => g.table.match !== old && g.table.match?.hand);
  const at = old?.hand?.seq;
  await g.until(() => g.table.ask);
  assert.equal(old?.hand?.seq, at);
  g.table.stop();
  g.clock.advance(1000);
  assert.equal(g.clock.pending, 0);
  assert.equal(g.table.discard(0), false);
  assert.equal(g.table.next(), false);
});

test('給畫面的資料不含別家的手牌；局末先蓋著再亮；開了看牌才看得到', async () => {
  const g = open({ hands: ['234m 678m 234s 46p 88p'], draws: 'E 5p' });
  await g.mine();
  const seen = () => g.table.frame().obs.seats.map((/** @type {any} */ s) => !!s.hand);
  assert.deepEqual(seen(), [true, false, false, false]);
  g.table.set({ peek: true });
  assert.deepEqual(seen(), [true, true, true, true]);
  g.table.set({ peek: false });
  assert.deepEqual(seen(), [true, false, false, false]);
});

test('聽牌提示：剩幾張扣掉看得到的牌，寶牌指示牌也算', async () => {
  const g = open({ hands: ['234m 678m 234s 46p 88p'], draws: 'E', dora: '5p' });
  await g.mine();
  assert.deepEqual(g.table.waitsAfter(g.tile('E')), { waits: [{ kind: kindFromLabel('5p'), left: 3 }], furiten: false });
  assert.equal(g.table.waitsAfter(g.tile('2m')), null);
  assert.deepEqual(waits(countsOfIds(g.me().hand), 4), [kindFromLabel('5p')]);
});

test('代打可以打完整場：名次、點數合計正確，再按一下開新的一場', async () => {
  const g = open(null, { bots: [0, 1, 2, 3].map(() => createBot('simple')), options: { autoPlay: true, speed: 50 }, rules: { rounds: 1 } });
  await g.until(() => g.table.screen?.type === 'final', 3600000);
  const p = g.table.screen.placement;
  assert.deepEqual(p.map((/** @type {any} */ x) => x.rank), [1, 2, 3, 4]);
  assert.equal(p.reduce((/** @type {number} */ a, /** @type {any} */ x) => a + x.points, 0), 100000);
  const old = g.table.match;
  g.table.next();
  await g.until(() => g.table.match !== old && g.table.match?.hand);
  g.table.stop();
});

test('有畫面和無畫面打出來一模一樣：同一個種子、同樣的電腦', async () => {
  const g = open(null, { seed: 'same', startingDealer: null, bots: [0, 1, 2, 3].map(() => createBot('simple')), options: { autoPlay: true, speed: 50 }, rules: { rounds: 1 } });
  await g.until(() => g.table.screen?.type === 'final', 3600000);
  const match = new Match({ seed: 'same', rules: createRules({ rounds: 1 }) }), bots = [0, 1, 2, 3].map(() => createBot('simple'));
  while (!match.over) {
    const hand = match.startHand();
    while (!hand.result) for (const { seat, act } of hand.pending().map((req) => ({ seat: req.seat, act: bots[req.seat].decide(match.observe(req.seat), req) }))) hand.submit(seat, act);
    match.finishHand();
  }
  assert.deepEqual(g.table.match?.history, match.history);
  assert.deepEqual(g.table.screen.placement, match.placement);
  g.table.stop();
});

test('亂按：按鈕、手牌、吃法、開關、重開隨便點，牌數和點數一直都對，不會卡住', async () => {
  const seen = new Set();
  for (let n = 0; n < 6; n++) {
    const rng = new Rng(`monkey-${n}`), pick = (/** @type {any[]} */ list) => list[rng.int(list.length)], auditor = new RiichiAuditor();
    const g = open(null, { seed: `m${n}`, startingDealer: null, bots: [0, 1, 2, 3].map((s) => createBot(rng.int(2) ? 'simple' : 'random', { seed: `${n}/${s}` })), options: { speed: 50, timer: n % 2 === 0 }, rules: { rounds: 1 } });
    const { table } = g;
    table.onEvents = () => { if (table.match?.hand) auditor.afterStep(table.match.hand); };
    for (let i = 0; i < 4000 && table.screen?.type !== 'final'; i++) {
      await g.until(() => table.ask || table.screen);
      if (table.screen?.type === 'scores') auditor.afterHand(table.match, table.match?.hand?.result);
      if (table.screen) { seen.add(table.screen.reason ?? table.screen.type); if (table.screen.type !== 'final') table.next(); await g.until(() => true); continue; }
      const ask = /** @type {any} */ (table.ask);
      if (ask.mode === 'variants') table.choose(rng.int(ask.variants.length + 1));
      else if (ask.buttons.length && rng.int(3)) { const id = (n % 2 && ask.buttons.find((/** @type {any} */ b) => b.id === 'ready' || b.id === 'pass') || pick(ask.buttons)).id; seen.add(id); table.press(id); } else if (ask.selectable.size) {
        // 一半的場次照電腦的選擇打，才有機會聽牌、立直
        const wise = n % 2 && ask.mode === 'main' ? /** @type {any} */ (createBot('simple').decide(table.match?.observe(0), { ...ask.req, options: ask.req.options.filter((/** @type {any} */ o) => o.type === 'discard') })).tile : null;
        table.discard(wise ?? pick([...ask.selectable]));
      } else table.press('pass');
      if (!rng.int(40)) { const key = pick(['autoWin', 'noCall', 'autoDrop', 'peek']); table.set({ [key]: true }); table.set({ [key]: false }); }
      g.clock.advance(rng.int(200));
    }
    assert.equal(table.screen?.type, 'final', `第 ${n} 場沒打完`);
    assert.equal(table.match?.points.reduce((a, b) => a + b, 0), 100000);
    table.stop();
  }
  for (const id of ['chow', 'pong', 'ready', 'pass', 'win', 'scores']) assert.ok(seen.has(id), `沒走到 ${id}（${[...seen]}）`);
});

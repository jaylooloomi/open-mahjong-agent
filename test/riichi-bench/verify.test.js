// @ts-nocheck
/**
 * 獨立審查寫的測試，不沿用轉接作者的寫法。報告：scripts/riichi-lab/bench/notes/verify.md
 *
 * 「看不到的牌換掉」：不是在事件上改字，而是換掉牌山後把這一局用引擎重打一次，比真正寫進外部程序的每一行。
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createBot } from '../../src/ai/riichi/bots.js';
import { HandEngine } from '../../src/core/riichi/engine.js';
import { buildWall } from '../../src/core/riichi/wall.js';
import { Rng } from '../../src/core/rng.js';
import { OURS } from '../../scripts/riichi-lab/crosscheck.js';
import { playWall } from '../../scripts/riichi-lab/bench/arena.js';
import { EXT, createAgent, entrant } from '../../scripts/riichi-lab/bench/entrants.js';
import { Feed, paiOf, possibleActions } from '../../scripts/riichi-lab/bench/mjai.js';
import { playMatch } from '../../scripts/riichi-lab/bench/play.js';
import { compare, measure } from '../../scripts/riichi-lab/bench/stats.js';

const NEEDS = { mortal: 'mortal/s42-inference.pth', akagi: 'akagi-bench/target/release/akagi-bench', alphajong: 'alphajong/src/main.js', 'mahjong-helper': 'mahjong-helper/mahjong-helper-mjai' };
const SLOW = new Set(['alphajong', 'mahjong-helper']); // 重放由成績檔重跑核對（data/verify-*.jsonl），這裡不再花時間
const EXE = process.platform === 'win32' ? '.exe' : '';
const skipOf = (name) => ([NEEDS[name], NEEDS[name] + EXE].some((f) => existsSync(join(EXT, f))) ? false : `沒有裝 ${name}`);
const open = new Map();
const bot = (name) => { if (!open.has(name)) open.set(name, createAgent(entrant(name))); const b = open.get(name); b.reset(); return b; };
after(() => Promise.all([...open.values()].map((b) => b.close())));

const BAD = ['illegal', 'timeout', 'crash', 'error'];
const badOf = (b) => BAD.map((k) => b.faults[k]);
/** 引擎走到第幾個「問大家要不要」（打牌、加槓、暗槓） */
const windows = (hand) => hand.events.filter((e) => ['discard', 'addedKong', 'concealedKong'].includes(e.type)).length;

/** 換過牌山的同一局：照紀錄重打到輪到 seat 的同一次決定；別家因為手牌不同而多出來的選項一律放過。走不到就回傳 null */
function replay(original, wallOrder, steps, seat) {
  const hand = new HandEngine({ rules: OURS, dealer: original.dealer, roundWind: original.roundWind, honba: original.honba, deposits: original.events[0].data.deposits, points: original.points, seed: '別的種子', wallOrder }).start();
  const turns = steps.filter((s) => s.kind === 'turn'), claims = new Map(steps.filter((s) => s.kind !== 'turn').map((s) => [`${s.window}/${s.seat}`, s.action]));
  const target = original.requestFor(seat).kind === 'turn' ? null : windows(original);
  let next = 0;
  while (!hand.result) {
    if (hand.phase === 'turn') {
      if (next === turns.length) return target === null && hand.turn.seat === seat ? hand : null;
      const { seat: who, action } = turns[next++];
      try { hand.submit(who, action); } catch { return null; } // 例如換掉手牌後立直的人不再聽牌
    } else {
      const at = windows(hand);
      if (at === target) return hand.requestFor(seat) ? hand : null;
      for (const { seat: who } of hand.pending()) { try { hand.submit(who, claims.get(`${at}/${who}`) ?? { type: 'pass' }); } catch { return null; } }
    }
  }
  return null;
}

/** 座位 seat 這時看得到的牌 */
const seenBy = (hand, seat) => new Set([...hand.players.flatMap((p) => [...p.melds.flatMap((m) => m.tiles), ...p.discards.map((d) => d.tile), ...(p.seat === seat ? [...p.hand, p.drawn] : [])]), ...hand.doraIndicators]);

/** 打幾場，對每一次決定換牌重打，比寫進程序的文字 */
function audit(name, { seeds, foes, every = 1, seat = 1 }) {
  const me = bot(name), rng = new Rng(`換牌-${name}`), count = { 比過: 0, 走不到: 0, 換過手牌: 0 }, before = badOf(me);
  let lines = [], steps = [], hand = null, asked = 0;
  const write = me.pipe.write.bind(me.pipe);
  me.pipe.write = (text) => { lines.push(...text.trim().split('\n')); write(text); };
  const watch = { reset: () => { me.reset(); lines = []; }, decide(obs, req, match) {
    const from = lines.length, h = match.hand, action = me.decide(obs, req, match), sent = lines.slice();
    if (++asked % every) return action;
    const seen = seenBy(h, seat), order = h.wall.tiles;
    // 先連別家手牌一起換；立直的人的手牌換掉就不能立直了，走不到時改成不動立直的人
    for (const keepReady of [false, true]) {
      const fixed = new Set(seen);
      if (keepReady) for (const p of h.players) if (p.ready.declared) for (const id of [...p.hand, p.drawn]) fixed.add(id);
      const hidden = order.filter((id) => !fixed.has(id)), mixed = rng.shuffle(hidden.slice()), swap = new Map(hidden.map((id, i) => [id, mixed[i]]));
      const other = replay(h, order.map((id) => swap.get(id) ?? id), steps, seat);
      // 對手換到別張同種牌時，碰吃亮出來的可能變成另一張（例如變成赤五）；那是公開資訊不同，不能拿來比
      if (!other || [...seenBy(other, seat)].sort().join() !== [...seen].sort().join()) { if (keepReady) count.走不到++; continue; }
      const feed = new Feed(seat), again = feed.take({ hand: other, current: match.current }).map((e) => JSON.stringify(e)).slice(1);
      const at = sent.findLastIndex((l) => l.startsWith('{"type":"start_kyoku"')), ask = sent.findIndex((l, i) => i >= from && l.startsWith('{"type":"request_action"'));
      const real = sent.slice(at, ask).filter((l) => !l.startsWith('{"type":"request_action"'));
      assert.deepEqual(again, real, '換掉看不到的牌，事件不能變');
      assert.deepEqual(possibleActions(other, other.requestFor(seat)), JSON.parse(sent[ask]).possible_actions, '換掉看不到的牌，選項不能變');
      if (h.players.some((p) => p.seat !== seat && p.hand.join() !== other.players[p.seat].hand.join())) count.換過手牌++;
      count.比過++;
      break;
    }
    return action;
  } };
  const agents = [0, 1, 2, 3].map((s) => (s === seat ? watch : createBot(foes[s] ?? 'random', { seed: `審查${s}` })));
  try {
    for (const seed of seeds) playMatch({ agents, seed, onAction: (h, who, req, action) => { if (h !== hand) { hand = h; steps = []; } steps.push({ seat: who, kind: req.kind, action, window: windows(h) }); } });
  } finally { me.pipe.write = write; }
  assert.deepEqual(badOf(me), before, '不能有不合法、超時、當掉、錯誤');
  return count;
}

test('裁判：換掉看不到的牌、整局重打，寫進外部程序的每一行都不變', () => {
  const n = audit('own:basic', { seeds: ['審查1', '審查2'], foes: ['standard', null, 'random', 'basic'] });
  assert.ok(n.比過 > 150 && n.走不到 < n.比過 * 0.2 && n.換過手牌 > n.比過 * 0.9, JSON.stringify(n));
  console.log(`# 裁判 ${JSON.stringify(n)}`);
});

for (const name of Object.keys(NEEDS)) test(`${name}：換掉看不到的牌，它收到的每一行都不變`, { skip: skipOf(name) }, () => {
  const n = audit(name, { seeds: ['審查1'], foes: ['standard', null, 'random', 'basic'], every: 2 });
  assert.ok(n.比過 > 30 && n.走不到 < n.比過 * 0.2 && n.換過手牌 > n.比過 * 0.9, JSON.stringify(n));
  console.log(`# ${name} ${JSON.stringify(n)}`);
  const trace = () => { const out = []; playMatch({ agents: [bot(name), createBot('basic'), createBot('basic'), createBot('basic')], seed: '審查3', onAction: (h, s, r, a) => { if (!s) out.push(JSON.stringify(a)); } }); return out; };
  if (!SLOW.has(name)) assert.deepEqual(trace(), trace());
});

test('給外部程式的點數：每局開始時四家加場上的立直棒都是 100,000', () => {
  const feed = [0, 1, 2, 3].map((s) => new Feed(s));
  let kyoku = 0;
  const agents = [0, 1, 2, 3].map((s) => { const b = createBot(s % 2 ? 'standard' : 'basic'); return { decide(obs, req, match) {
    for (const e of feed[s].take(match)) if (e.type === 'start_kyoku') { kyoku++; assert.equal(e.scores.reduce((a, b) => a + b, 0) + e.kyotaku * 1000, 100000); assert.equal(e.oya, e.kyoku - 1); }
    return b.decide(obs, req);
  } }; });
  for (const seed of ['點數1', '點數2', '點數3']) playMatch({ agents, seed });
  assert.ok(kyoku > 60);
});

test('裁判沒有偏向：四家同一個打法時，四個位子各拿一次一到四名、總輸贏和對手平均一樣', () => {
  for (const wall of [0, 1]) {
    const r = playWall({ me: createBot('basic'), foes: [0, 1, 2].map(() => createBot('basic')) }, '公平', wall);
    assert.deepEqual(r.rank, [1, 1, 1, 1]);
    for (const k of ['hands', 'ev', 'win', 'deal', 'riichi']) assert.equal(r[k] * 3, r.foe[k], k);
  }
});

test('誤差以牌山為單位：和另外寫的刀切法一致', () => {
  const rng = new Rng('誤差'), row = (wall) => ({ wall, ev: (rng.int(200) - 100) * 100, hands: 38 + rng.int(12), rank: [1, 1, 1, 1], win: 1, tsumo: 0, deal: 1, points: 1, lost: 1, riichi: 1, open: 1, total: 0 });
  const a = Array.from({ length: 60 }, (_, w) => row(w)), b = Array.from({ length: 60 }, (_, w) => row(w)), mean = (l) => l.reduce((x, r) => x + r.ev, 0) / l.reduce((x, r) => x + r.hands, 0);
  const jack = (f) => { const v = a.map((_, i) => f(i)), m = v.reduce((x, y) => x + y, 0) / v.length; return Math.sqrt(((v.length - 1) / v.length) * v.reduce((x, y) => x + (y - m) ** 2, 0)); };
  const near = (x, y) => assert.ok(Math.abs(x / y - 1) < 0.02, `${x} / ${y}`), out = (l, i) => l.filter((_, n) => n !== i);
  near(measure(a)['每局輸贏'][1], jack((i) => mean(out(a, i))));
  near(compare(a, b)['每局輸贏'][1], jack((i) => mean(out(a, i)) - mean(out(b, i))));
});

// ---------------------------------------------------------------- 少見的局面

const deal = (script) => new HandEngine({ rules: OURS, dealer: 0, wallOrder: buildWall(script), dice: [1, 1] }).start();
const cut = (hand, pai = null) => { const { seat } = hand.turn; hand.submit(seat, hand.turnOptions.find((o) => o.type === 'discard' && !o.ready && (pai ? paiOf(o.tile).startsWith(pai) : o.tile === hand.players[seat].drawn))); };
const kong = (hand) => hand.submit(hand.turn.seat, hand.turnOptions.find((o) => o.type === 'addedKong'));
const claim = (hand, seat = -1, type = 'pass') => { while (hand.window) for (const { seat: s } of hand.pending()) hand.submit(s, { type: s === seat ? type : 'pass' }); };
const answer = (name, hand, seat) => { const b = bot(name), before = badOf(b), a = b.decide(null, hand.requestFor(seat), { hand, current: { roundHand: 0 } }); assert.deepEqual(badOf(b), before); return a.type; };

/** 座位 1 碰五筒之後加槓，座位 2 只有搶槓一役 */
function robbed() {
  const hand = deal({ hands: ['5p19m19s1pESWNCFP', '55p147m258s2399p1s', '123m789m46p678s11p', '2p'], draws: 'E1s9s4s5p' });
  cut(hand, '5p'); claim(hand, 1, 'pong'); cut(hand, '1m'); claim(hand);
  for (let i = 0; i < 3; i++) { cut(hand); claim(hand); }
  kong(hand);
  return hand;
}
/** 大明槓之後馬上加槓：引擎的事件是 加槓 → 寶牌，再問搶槓 */
function robbedAfterDora() {
  const hand = deal({ hands: ['5pW19m19s1pESNCFP', '55pWWW147m258s23p', '123m789m46p678s11p', '2p'], draws: 'E1s9s4s', rinshan: '5p' });
  cut(hand, '5p'); claim(hand, 1, 'pong'); cut(hand, '1m'); claim(hand);
  for (let i = 0; i < 2; i++) { cut(hand); claim(hand); }
  cut(hand, 'W'); claim(hand, 1, 'kong'); kong(hand);
  assert.deepEqual(hand.events.slice(-2).map((e) => e.type), ['addedKong', 'dora']);
  return hand;
}
/** 自己加槓後從嶺上摸到，只有嶺上開花一役 */
function rinshan() {
  const hand = deal({ hands: ['5p19m19s1pESWNCFP', '55p123m789m46s11p2s', '147m258s369p2p3s4s4m', '19m19p2s'], draws: '9m9s2p3p5p', rinshan: '5s' });
  cut(hand, '5p'); claim(hand, 1, 'pong'); cut(hand, '2s'); claim(hand);
  for (let i = 0; i < 3; i++) { cut(hand); claim(hand); }
  kong(hand); claim(hand);
  return hand;
}

// 已知的問題用 todo：會照樣執行並顯示，但不算失敗；修好以後拿掉 todo
const KNOWN = { 'mortal/連續槓後搶槓': '轉接錯誤：reorder() 沒有處理加槓之後的寶牌（verify.md 問題 2）', 'akagi/嶺上開花': '原版本來就看不到嶺上開花（verify.md 問題 6）' };
for (const name of Object.keys(NEEDS)) for (const [label, make, seat, want] of [['搶槓', robbed, 2, 'ron'], ['連續槓後搶槓', robbedAfterDora, 2, 'ron'], ['嶺上開花', rinshan, 1, 'tsumo']])
  test(`${name}：只有這一役的${label}會和`, { skip: skipOf(name), todo: KNOWN[`${name}/${label}`] }, () => assert.equal(answer(name, make(), seat), want));

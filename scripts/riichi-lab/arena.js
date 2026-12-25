// 日麻打法對戰：同一批牌山輪流換座位，統計每局輸贏、胡牌、自摸、放槍、打點、名次。
//
//   node scripts/riichi-lab/arena.js --a standard --b basic --matches 100 --seed tune --jobs 8 [--set k=v]… [--setb k=v]…
//   --b majiang：對手換成 majiang-ai ×3；--save 檔名：存每副牌山的成績，之後可以合併
//
// 每一副牌山打四場，A 輪流坐四個位子，B 坐另外三個。兩個版本要比較時，用同一個種子各跑一次。
import { fork } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createBot } from '../../src/ai/riichi/bots.js';
import { Match } from '../../src/core/riichi/match.js';
import { createRules } from '../../src/core/riichi/rules.js';

const blank = () => ({ hands: 0, ev: 0, win: 0, tsumo: 0, deal: 0, riichi: 0, open: 0, points: 0, lost: 0, drawTenpai: 0, draws: 0 });

/** 一局結束後記到 A 的成績 */
export function record(s, hand, result, seat) {
  const p = hand.players[seat], win = result.wins.find((w) => w.seat === seat);
  s.hands++;
  s.ev += result.deltas[seat];
  if (p.ready.declared) s.riichi++;
  if (p.melds.some((m) => m.kong !== 'concealed')) s.open++;
  if (win) { s.win++; if (result.winType === 'tsumo') s.tsumo++; s.points += result.deltas[seat]; }
  else if (result.type === 'win' && result.loser === seat) { s.deal++; s.lost -= result.deltas[seat]; }
  if (result.reason === '荒牌流局') { s.draws++; if (result.tenpai[seat]) s.drawTenpai++; }
}

/** 四個自己的打法打一場 */
export function playMatch({ agents, seed, rules = createRules(), startingDealer = 0, onHand = null, onDecide = null }) {
  const match = new Match({ rules, seed, startingDealer });
  while (!match.over) {
    const hand = match.startHand();
    while (!hand.result) for (const { seat } of hand.pending()) {
      const req = hand.requestFor(seat);
      if (!req) continue;
      const at = performance.now(), action = agents[seat].decide(match.observe(seat), req);
      onDecide?.(performance.now() - at, seat);
      hand.submit(seat, action);
    }
    onHand?.(hand, hand.result, match);
    match.finishHand();
    if (match.handNumber > 200) throw new Error('這一場打不完');
  }
  return match;
}

async function worker() {
  const { a, b, setA, setB, from, to, seed } = JSON.parse(process.argv[3]);
  const lockstep = b === 'majiang' ? (await import('./versus.js')).playVersus : null;
  for (let i = from; i < to; i++) {
    const s = { ...blank(), foe: blank(), rank: [0, 0, 0, 0], total: 0, slow: 0, time: 0, decisions: 0, wall: i };
    for (let seat = 0; seat < 4; seat++) {
      const agents = [0, 1, 2, 3].map((x) => (x === seat ? createBot(a, { style: setA }) : b === 'majiang' ? null : createBot(b, { style: setB, seed: `${seed}/${i}/${x}` })));
      const match = (lockstep ?? playMatch)({
        agents, seed: `${seed}/${i}`, startingDealer: 0, onHand: (hand, result) => { for (let x = 0; x < 4; x++) record(x === seat ? s : s.foe, hand, result, x); },
        onDecide: (ms, x) => { if (x === seat) { s.slow = Math.max(s.slow, ms); s.time += ms; s.decisions++; } },
      });
      const p = match.placement.find((x) => x.seat === seat);
      s.rank[p.rank - 1]++;
      s.total += p.total;
    }
    process.send(s);
  }
  process.disconnect();
}

/** 每副牌山當一個樣本算誤差（同一副牌山的四場互相有關） */
export function summarize(rows) {
  const n = rows.length, sum = (f) => rows.reduce((x, r) => x + f(r), 0), ratio = (f, g) => {
    const F = sum(f), G = sum(g), m = G ? F / G : 0, v = rows.reduce((x, r) => x + (f(r) - m * g(r)) ** 2, 0);
    return [m, G && n > 1 ? Math.sqrt((v * n) / (n - 1)) / G : 0];
  };
  const hands = (r) => r.hands, pct = (f, g) => ratio(f, g).map((x) => +(x * 100).toFixed(2)), games = (r) => r.rank.reduce((a, b) => a + b, 0);
  return {
    matches: sum(games), hands: sum(hands), 每局輸贏: ratio((r) => r.ev, hands).map((x) => +x.toFixed(1)), 平均名次: ratio((r) => r.rank.reduce((a, c, i) => a + c * (i + 1), 0), games).map((x) => +x.toFixed(3)),
    平均總分: ratio((r) => r.total, games).map((x) => +x.toFixed(2)), 胡牌: pct((r) => r.win, hands), 自摸: pct((r) => r.tsumo, hands), 放槍: pct((r) => r.deal, hands), 立直: pct((r) => r.riichi, hands), 副露: pct((r) => r.open, hands),
    平均打點: ratio((r) => r.points, (r) => r.win).map(Math.round), 平均失點: ratio((r) => r.lost, (r) => r.deal).map(Math.round), 名次: [0, 1, 2, 3].map((i) => sum((r) => r.rank[i])),
    對手: { 胡牌: pct((r) => r.foe.win, (r) => r.foe.hands)[0], 自摸: pct((r) => r.foe.tsumo, (r) => r.foe.hands)[0], 放槍: pct((r) => r.foe.deal, (r) => r.foe.hands)[0], 立直: pct((r) => r.foe.riichi, (r) => r.foe.hands)[0], 副露: pct((r) => r.foe.open, (r) => r.foe.hands)[0], 平均打點: Math.round(sum((r) => r.foe.points) / sum((r) => r.foe.win)) },
    流局: pct((r) => r.draws, hands)[0], 流局聽牌: pct((r) => r.drawTenpai, (r) => r.draws)[0], 每次毫秒: +(sum((r) => r.time) / sum((r) => r.decisions)).toFixed(1), 最慢毫秒: Math.round(Math.max(...rows.map((r) => r.slow))),
  };
}

async function main() {
  const arg = { a: 'standard', b: 'basic', matches: '40', seed: 'tune', jobs: String(Math.min(16, availableParallelism() - 2)), seconds: '100000' }, sets = { set: {}, setb: {} };
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i].slice(2), value = process.argv[i + 1];
    if (key in sets) { const [k, v] = value.split('='); sets[key][k] = JSON.parse(v); } else arg[key] = value;
  }
  // matches：場數；每副牌山四場
  const walls = Math.ceil(Number(arg.matches) / 4), jobs = Math.min(walls, Number(arg.jobs)), rows = [], start = Date.now();
  await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise((done, fail) => {
    const child = fork(fileURLToPath(import.meta.url), ['--worker', JSON.stringify({ a: arg.a, b: arg.b, setA: sets.set, setB: sets.setb, seed: arg.seed, from: Math.floor((walls * j) / jobs), to: Math.floor((walls * (j + 1)) / jobs) })]);
    const timer = setTimeout(() => child.kill(), Number(arg.seconds) * 1000);
    child.on('message', (m) => rows.push(m));
    child.on('exit', (code) => { clearTimeout(timer); if (code) fail(new Error(`子程序結束代碼 ${code}`)); else done(); });
  })));
  rows.sort((x, y) => x.wall - y.wall);
  if (arg.save) writeFileSync(arg.save, JSON.stringify(rows));
  console.log(JSON.stringify({ a: arg.a, b: arg.b, seed: arg.seed, set: sets.set, 秒: Math.round((Date.now() - start) / 1000), ...summarize(rows) }));
}

if (process.argv[2] === '--worker') await worker();
else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

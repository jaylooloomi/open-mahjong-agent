// 參賽者 ×1 對 對手 ×3，無畫面。每副牌山打四場，A 輪流坐四個位子。
//
//   node scripts/riichi-lab/bench/arena.js --a mahjong-helper --b basic --matches 100 --seed smoke --jobs 8 --save output/bench/x.jsonl
//
// a、b：自己的打法（standard、basic…）、majiang、own:basic（走介面的 basic）、entrants/ 裡的外部策略。
// --save：每打完一副牌山就存一行；同一個檔案再跑一次會跳過打過的，所以中斷可以接著跑。--from 從第幾副牌山開始（分給不同機器）。
// --faults 檔名：把每一次出錯的局面存下來。
import { fork } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { record } from '../arena.js';
import { createAgent, entrant } from './entrants.js';
import { blankFaults } from './external.js';
import { playMatch } from './play.js';
import { summarize } from './stats.js';

const blank = () => ({ hands: 0, ev: 0, win: 0, tsumo: 0, deal: 0, riichi: 0, open: 0, points: 0, lost: 0, drawTenpai: 0, draws: 0 });

/** 一副牌山的四場 @param {{me:any, foes:any[]}} table */
export function playWall({ me, foes }, seed, wall) {
  const s = { wall, ...blank(), rank: [0, 0, 0, 0], total: 0, decisions: 0, time: 0, slow: 0, faults: null, foe: blank(), foeFaults: null };
  const all = [me, ...foes].filter((x) => x?.faults);
  for (const x of all) x.faults = blankFaults();
  for (let seat = 0; seat < 4; seat++) {
    const agents = [0, 1, 2, 3].map((x) => (x === seat ? me : foes[(x - seat + 3) % 4]));
    const match = playMatch({
      agents, seed: `${seed}/${wall}`, onHand: (hand, result) => { for (let x = 0; x < 4; x++) record(x === seat ? s : s.foe, hand, result, x); },
      onDecide: (ms, x) => { if (x === seat) { s.slow = Math.max(s.slow, ms); s.time += ms; s.decisions++; } },
    });
    const p = match.placement.find((x) => x.seat === seat);
    s.rank[p.rank - 1]++;
    s.total += p.total;
  }
  s.total = +s.total.toFixed(2); s.time = +s.time.toFixed(1); s.slow = +s.slow.toFixed(1);
  if (me?.faults) s.faults = me.faults;
  const theirs = foes.filter((x) => x?.faults);
  if (theirs.length) { s.foeFaults = blankFaults(); for (const x of theirs) { for (const k of ['illegal', 'timeout', 'crash', 'error']) s.foeFaults[k] += x.faults[k]; for (const [k, n] of Object.entries(x.faults.fill)) s.foeFaults.fill[k] = (s.foeFaults.fill[k] ?? 0) + n; } }
  return s;
}

async function worker() {
  const { a, b, seed, faults } = JSON.parse(process.argv[3]), onFault = faults ? (f) => appendFileSync(faults, `${JSON.stringify(f)}\n`) : null;
  const table = { me: createAgent(entrant(a), { onFault }), foes: [0, 1, 2].map(() => createAgent(entrant(b), { onFault })) };
  process.on('message', async (wall) => {
    if (wall === null) { await Promise.all([table.me, ...table.foes].map((x) => x?.close?.())); process.disconnect(); process.exit(0); }
    process.send(playWall(table, seed, wall));
  });
  process.send('ready');
}

async function main() {
  const arg = { a: 'standard', b: 'basic', matches: '100', from: '0', seed: 'smoke', jobs: String(Math.max(1, Math.min(8, availableParallelism() - 1))) };
  for (let i = 2; i < process.argv.length; i += 2) arg[process.argv[i].slice(2)] = process.argv[i + 1];
  if (Number(arg.jobs) > Math.min(40, availableParallelism())) throw new RangeError(`--jobs 最多 ${Math.min(40, availableParallelism())}`);
  const head = { a: arg.a, b: arg.b, seed: arg.seed }, rows = new Map();
  if (arg.save) {
    mkdirSync(dirname(arg.save), { recursive: true });
    if (existsSync(arg.save)) {
      const [first, ...lines] = readFileSync(arg.save, 'utf8').split('\n').filter(Boolean);
      if (JSON.stringify(JSON.parse(first)) !== JSON.stringify(head)) throw new Error(`${arg.save} 是別的設定：${first}`);
      for (const l of lines) { const r = JSON.parse(l); rows.set(r.wall, r); }
    } else writeFileSync(arg.save, `${JSON.stringify(head)}\n`);
  }
  const from = Number(arg.from), todo = Array.from({ length: Math.ceil(Number(arg.matches) / 4) }, (_, i) => from + i).filter((w) => !rows.has(w)), start = Date.now(), done = rows.size;
  const errors = [];
  await Promise.all(Array.from({ length: Math.min(todo.length, Number(arg.jobs)) }, () => new Promise((ok) => {
    const child = fork(fileURLToPath(import.meta.url), ['--bench-worker', JSON.stringify({ ...head, faults: arg.faults })]);
    child.on('message', (m) => {
      if (m !== 'ready') { rows.set(m.wall, m); if (arg.save) appendFileSync(arg.save, `${JSON.stringify(m)}\n`); }
      child.send(todo.length ? todo.shift() : null);
    });
    child.on('exit', (code) => { if (code) errors.push(code); ok(); });
  })));
  const list = [...rows.values()].sort((x, y) => x.wall - y.wall);
  console.log(JSON.stringify({ ...head, 這次打了: list.length - done, 秒: Math.round((Date.now() - start) / 1000), ...summarize(list) }));
  if (errors.length) { console.error(`有 ${errors.length} 個子程序中途結束，用同一個 --save 再跑一次會補上`); process.exitCode = 1; }
}

if (process.argv[2] === '--bench-worker') await worker();
else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

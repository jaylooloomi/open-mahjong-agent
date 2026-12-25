// 產生隨機局面，用 mahjong-helper（MIT）原版的答案核對 src/ai/riichi/danger.js、efficiency.js。
//
//   node scripts/riichi-lab/helper-cases.js make 10000 種子 > cases.jsonl
//   （用 scripts/riichi/helper-oracle.go 算出 answers.jsonl）
//   node scripts/riichi-lab/helper-cases.js check answers.jsonl
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Rng } from '../../src/core/rng.js';
import { riskTiles, tenpaiRate, winRate } from '../../src/ai/riichi/danger.js';
import { ukeire } from '../../src/ai/riichi/efficiency.js';
import { orphansShanten } from '../../src/core/riichi/shape.js';

export function makeCases(n, seed) {
  const rng = new Rng(seed), out = [];
  for (let i = 0; i < n; i++) {
    const wall = rng.shuffle(Array.from({ length: 136 }, (_, x) => x >> 2)), left = new Array(34).fill(4), take = (m) => wall.splice(0, m).map((k) => { left[k]--; return k; });
    // 手牌：一部分湊成接近胡牌的樣子，向聽數才會分布得開
    const melds = rng.int(4), size = 13 - 3 * melds, hand = [];
    if (rng.int(3)) {
      const suits = rng.int(2) ? [rng.int(3)] : [0, 1, 2];
      const pool = wall.filter((k) => k >= 27 ? rng.int(4) === 0 : suits.includes((k / 9) | 0));
      for (const k of pool.slice(0, size)) { wall.splice(wall.indexOf(k), 1); left[k]--; hand.push(k); }
    } else hand.push(...take(size));
    while (hand.length < size) hand.push(...take(1));
    const turns = 1 + rng.int(19), discards = take(turns), passed = take(rng.int(12)), river = take(rng.int(15));
    take(rng.int(25));
    // 加幾面壁
    for (let w = rng.int(3); w > 0; w--) { const k = rng.int(34); while (left[k] > 0) { wall.splice(wall.indexOf(k), 1); left[k]--; } }
    const safe = new Array(34).fill(false);
    for (const k of [...discards, ...passed]) safe[k] = true;
    const dora = take(1 + rng.int(3)), from = rng.int(34), waits = rng.int(3) ? [from, ...(from < 24 && from % 9 < 6 && rng.int(2) ? [from + 3, ...(from % 9 < 3 && rng.int(2) ? [from + 6] : [])] : [])] : [...new Set([from, rng.int(34)])];
    const counts = new Array(34).fill(0);
    for (const k of hand) counts[k]++;
    // 原版的字牌雙碰表只到剩 2 張、單騎到 3 張
    if (waits.some((k) => k >= 27 && left[k] > (waits.length > 1 ? 2 : 3)) || left.some((v) => v < 0)) { i--; continue; }
    const at = turns > 1 ? rng.int(turns) : 0;
    out.push({ turns, safe: safe.map(Number), left, dora, roundWind: 27 + rng.int(2), seatWind: 27 + rng.int(4), river, waits, melds: rng.int(5), open: rng.int(4) > 0, cuts: discards.map((k) => (rng.int(2) ? k : -1)), at, hand: counts });
  }
  return out;
}

export function checkCase(c, a) {
  const bad = [], near = (x, y) => Math.abs(x - y) < 1e-9 * Math.max(1, Math.abs(y));
  const risk = riskTiles(c);
  for (let k = 0; k < 34; k++) if (!near(risk[k], a.risk[k])) { bad.push(`危險度 ${k}: ${risk[k]} / ${a.risk[k]}`); break; }
  const t = tenpaiRate({ melds: c.melds, open: c.open && c.melds > 0, discards: c.turns, handCuts: c.cuts.slice(c.at + 1).filter((x) => x >= 0).length });
  if (!near(t, a.tenpai)) bad.push(`聽牌率 ${t} / ${a.tenpai}`);
  const w = winRate(c.waits, c.left, { river: c.river, dora: c.dora });
  if (!near(w, a.win)) bad.push(`和牌率 ${w} / ${a.win}`);
  // 原版不算國士
  const need = (c.hand.reduce((x, y) => x + y) - 1) / 3, u = ukeire(c.hand, need, c.left);
  if (need < 4 || orphansShanten(c.hand) > a.shanten + 1) {
    if (u.shanten !== a.shanten) bad.push(`向聽 ${u.shanten} / ${a.shanten}`);
    else if (JSON.stringify(u.kinds.filter((k) => c.left[k] > 0)) !== JSON.stringify(a.waits)) bad.push(`進張 ${u.kinds} / ${a.waits}`);
  }
  return bad;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , mode, a, b] = process.argv;
  if (mode === 'make') for (const c of makeCases(Number(a), b ?? 'helper')) process.stdout.write(`${JSON.stringify(c)}\n`);
  else {
    const kinds = {}; let n = 0, shown = 0;
    for (const line of readFileSync(a, 'utf8').trim().split('\n')) {
      const { q, a: ans } = JSON.parse(line); n++;
      for (const m of checkCase(q, ans)) { const key = m.split(' ')[0]; kinds[key] = (kinds[key] ?? 0) + 1; if (shown++ < 5) console.log(m, JSON.stringify(q)); }
    }
    console.log(JSON.stringify({ n, bad: kinds }));
  }
}

#!/usr/bin/env node
// @ts-check
/**
 * 外部機器人評估：主角 ×1 對 同一種我們的電腦 ×3，主角在每一副牌輪流坐四個位子。
 *
 *   node scripts/bot-bench/eval.mjs run --file output/deals/lab20k.ndjson --bot taiwan-mahjong-ai:rule --table fast --deals 500 --jobs 2 --out output/bot-bench/x.ndjson
 *       --bot    我們的 standard｜fast｜aggressive，或「專案:打法」（見 bots.mjs；在 Docker 裡跑）
 *       --table  另外三家：fast（A 桌）｜standard（B 桌），或逗號分開的三種打法（同桌對打，依主角的下家、對家、上家）
 *       --deals  用幾副牌（每副 4 局）；--skip 先跳過前幾副（正式樣本分段跑用）
 *   node scripts/bot-bench/eval.mjs report --base output/bot-bench/標準.ndjson output/bot-bench/*.ndjson
 *       同一種打法、同一桌的多個分段會合併；依每局輸贏排序；差異是同一副牌同一個座位的配對差。誤差是以「副」為單位的標準誤（同一副牌的四局不獨立）。
 *
 *   node scripts/bot-bench/eval.mjs check 某次結果.ndjson
 *       不合法（含錯誤）超過 1% 就以代碼 1 結束，正式樣本會跳過它
 *
 *   node scripts/bot-bench/eval.mjs select 小樣本/*.ndjson
 *       決定誰進正式樣本：各桌合併，與 standard 的配對差落後超過 2 倍誤差就排除；標準、進攻是對照，一定留。
 *       名單印在 stdout，理由印在 stderr；有任何一項沒跑完或不合法超過 1% 就以代碼 1 結束，不給名單
 *
 * 輸出每局一行 [副, 座位, 輸贏, 結果, 台]（結果：w 自摸、r 胡別人、f 放槍、- 其他），最後一行是決定時間與不合法統計。
 */
import { fork } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { cpus, loadavg, setPriority } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createBot } from '../../src/ai/taiwan/bots.js';
import { startExternal } from './bots.mjs';
import { externalAgent, newStats } from './external-agent.mjs';
import { loadDeals, playDealAsync } from './play.mjs';

const SELF = fileURLToPath(import.meta.url);
const MAX_JOBS = 16;
const isOurs = (/** @type {string} */ spec) => !spec.includes(':');
const quantile = (/** @type {number[]} */ sorted, /** @type {number} */ q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0);

/** 一個工作程序：打 index % jobs === slice 的那些副 @param {any} o */
async function slice(o) {
  const deals = await loadDeals(resolve(o.file), (i) => i >= (o.skip ?? 0) && i % o.jobs === o.slice, (o.skip ?? 0) + o.deals);
  const table = o.table.split(',').length === 3 ? o.table.split(',') : [o.table, o.table, o.table];
  /** @type {Map<string, ReturnType<typeof startExternal>>} */
  const procs = new Map();
  for (const spec of new Set([o.bot, ...table])) if (!isOurs(spec)) procs.set(spec, startExternal(spec));
  /** @type {Record<string, ReturnType<typeof newStats>>} */
  const stats = Object.fromEntries([...procs.keys()].map((k) => [k, newStats()]));
  const make = (/** @type {string} */ spec, /** @type {number} */ seat, /** @type {string} */ key) => {
    const ext = procs.get(spec);
    // 我們的電腦跟 deal-lab.js 一樣：每一局新的一隻，種子固定
    return ext ? externalAgent(ext.proc, stats[spec], { key: `${key}/${seat}`, bot: ext.bot, translate: ext.translate }) : createBot(spec, { name: spec, seed: `bot-${seat}` });
  };
  const same = isOurs(o.bot) && table.every((t) => t === o.bot);
  const ourMs = [];
  for (const deal of deals) {
    /** @type {any} */
    let shared = null;
    for (let s = 0; s < 4; s++) {
      if (!same || !shared) {
        const agents = [0, 1, 2, 3].map((seat) => make(seat === s ? o.bot : table[(seat - s + 3) % 4], seat, `${deal.lib}/${deal.id}/${s}`));
        if (isOurs(o.bot)) {
          const inner = agents[s];
          agents[s] = { name: inner.name, decide: (obs, req) => { const t = performance.now(); const a = inner.decide(obs, req); ourMs.push(performance.now() - t); return a; } };
        }
        shared = await playDealAsync(deal, agents);
      }
      const r = shared;
      const how = r.winner === s ? (r.winType === 'tsumo' ? 'w' : 'r') : r.loser === s ? 'f' : '-';
      process.send?.({ row: [deal.id, s, r.deltas[s], how, r.winner === s ? r.tai : 0] });
    }
  }
  for (const p of procs.values()) p.proc.close();
  await new Promise((done) => process.send?.({ done: { stats, ourMs } }, done));
  process.exit(0);
}

/** 開工前看 CPU 使用率，超過 70% 先等 */
async function waitForCpu() {
  while (loadavg()[0] / cpus().length > 0.7) {
    process.stderr.write(`CPU 負載 ${loadavg()[0].toFixed(1)}／${cpus().length} 核，先等 30 秒\n`);
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

/** @param {any} o */
async function run(o) {
  if (o.jobs > MAX_JOBS) throw new RangeError(`--jobs 上限 ${MAX_JOBS}`);
  await waitForCpu();
  mkdirSync(dirname(resolve(o.out)), { recursive: true });
  const file = createWriteStream(resolve(o.out));
  file.write(`${JSON.stringify({ t: 'header', bot: o.bot, table: o.table, bank: basename(o.file), deals: o.deals, skip: o.skip ?? 0, jobs: o.jobs, created: new Date().toISOString() })}\n`);
  const started = performance.now();
  const parts = await Promise.all(Array.from({ length: o.jobs }, (_, i) => new Promise((ok, fail) => {
    const child = fork(SELF, ['slice', JSON.stringify({ ...o, slice: i })], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    /** @type {any} */
    let result = null;
    child.on('message', (/** @type {any} */ m) => { if (m.row) file.write(`${JSON.stringify(m.row)}\n`); else result = m.done; });
    child.on('exit', (code) => (code || !result ? fail(new Error(`工作程序 ${i} 失敗（代碼 ${code}）`)) : ok(result)));
  })));
  const all = newStats();
  for (const p of parts) {
    const st = p.stats[o.bot] ?? { ...newStats(), decisions: p.ourMs.length, ms: p.ourMs };
    all.decisions += st.decisions; all.illegal += st.illegal; all.errors += st.errors;
    for (const x of st.ms) all.ms.push(x);
    for (const [k, v] of Object.entries(st.samples)) all.samples[k] = (all.samples[k] ?? 0) + Number(v);
  }
  all.ms.sort((a, b) => a - b);
  const others = Object.fromEntries(parts.flatMap((p) => Object.entries(p.stats)).filter(([k]) => k !== o.bot).map(([k]) => {
    const list = parts.map((p) => p.stats[k]);
    return [k, { decisions: list.reduce((n, x) => n + x.decisions, 0), illegal: list.reduce((n, x) => n + x.illegal + x.errors, 0) }];
  }));
  file.write(`${JSON.stringify({ t: 'stats', decisions: all.decisions, illegal: all.illegal, errors: all.errors, p50: quantile(all.ms, 0.5), p95: quantile(all.ms, 0.95), max: all.ms.at(-1) ?? 0, samples: all.samples, hist: histogram(all.ms), others, seconds: Math.round((performance.now() - started) / 1000) })}\n`);
  await new Promise((done) => file.end(done));
  report([o.out], []);
}

/** 決定時間的直方圖（每格 5%），分段合併時才算得出整體的中位數與 95% @param {number[]} ms */
function histogram(ms) {
  /** @type {Record<string, number>} */
  const h = {};
  for (const x of ms) { const b = Math.round(Math.log(Math.max(x, 1e-4)) / Math.log(1.05)); h[b] = (h[b] ?? 0) + 1; }
  return h;
}

/** 合併同一種打法、同一桌、同一個牌庫的分段 @param {any[]} parts */
export function mergeResults(parts) {
  if (parts.length === 1) return parts[0];
  const rows = new Map(parts.flatMap((p) => [...p.rows]));
  if (rows.size !== parts.reduce((n, p) => n + p.rows.size, 0)) throw new Error(`${parts[0].header.bot} 的分段有重複的牌局`);
  const done = parts.map((p) => p.stats);
  if (done.some((x) => !x)) return { header: parts[0].header, stats: null, rows };
  const sum = (/** @type {string} */ k) => done.reduce((n, x) => n + x[k], 0);
  /** @type {Map<number, number>} */
  const h = new Map();
  for (const x of done) for (const [b, n] of Object.entries(x.hist)) h.set(Number(b), (h.get(Number(b)) ?? 0) + Number(n));
  const total = sum('decisions');
  const at = (/** @type {number} */ q) => { let n = 0; for (const [b, c] of [...h].sort((x, y) => x[0] - y[0])) { n += c; if (n > q * total) return 1.05 ** b; } return 0; };
  return { header: parts[0].header, rows, stats: { decisions: total, illegal: sum('illegal'), errors: sum('errors'), p50: at(0.5), p95: at(0.95), max: Math.max(...done.map((x) => x.max)) } };
}

/** @param {string} path */
export function readResult(path) {
  /** @type {any} */
  const out = { header: null, stats: null, rows: new Map() };
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line) continue;
    const x = JSON.parse(line);
    if (Array.isArray(x)) out.rows.set(`${x[0]}/${x[1]}`, x);
    else out[x.t] = x;
  }
  return out;
}

/** 以「副」為一群的平均與標準誤 @param {[number, number][]} items [副, 值] */
export function clusterMean(items) {
  const n = items.length;
  const mean = items.reduce((t, [, v]) => t + v, 0) / n;
  /** @type {Map<number, number>} */
  const groups = new Map();
  for (const [g, v] of items) groups.set(g, (groups.get(g) ?? 0) + v - mean);
  const G = groups.size;
  const ss = [...groups.values()].reduce((t, v) => t + v * v, 0);
  return { mean, se: G > 1 ? Math.sqrt((ss * G) / (G - 1)) / n : NaN, n };
}

/** @param {string[]} files @param {string[]} basePaths */
function report(files, basePaths) {
  const base = basePaths.length ? mergeResults(basePaths.map(readResult)) : null;
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  for (const path of files) { const r = readResult(path); const k = `${r.header.bot}|${r.header.table}|${r.header.bank}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  const f = (/** @type {number} */ x, d = 1) => `${x > 0 ? '+' : ''}${x.toFixed(d)}`;
  const lines = [...groups].map(([name, parts]) => {
    const r = mergeResults(parts);
    if (base && (base.header.table !== r.header.table || base.header.bank !== r.header.bank)) throw new Error(`${name} 跟基準不是同一桌或同一個牌庫`);
    const rows = [...r.rows.values()];
    const ev = clusterMean(rows.map((x) => [x[0], x[2]]));
    const rate = (/** @type {(x:any)=>boolean} */ p) => rows.filter(p).length / rows.length;
    const wins = rows.filter((x) => x[3] === 'w' || x[3] === 'r');
    let diff = '';
    if (base && r.header.bot !== base.header.bot) {
      const pairs = rows.filter((x) => base.rows.has(`${x[0]}/${x[1]}`));
      const d = clusterMean(pairs.map((x) => [x[0], x[2] - base.rows.get(`${x[0]}/${x[1]}`)[2]]));
      diff = `${f(d.mean)} ± ${d.se.toFixed(1)}`;
    }
    const pct = (/** @type {number} */ x) => `${(100 * x).toFixed(2)}%`;
    const bad = r.stats ? (r.stats.illegal + r.stats.errors) / Math.max(1, r.stats.decisions) : NaN;
    return { ev: ev.mean, text: `| ${r.header.bot} | ${f(ev.mean)} ± ${ev.se.toFixed(1)} | ${diff || '—'} | ${pct(wins.length / rows.length)} | ${pct(rate((x) => x[3] === 'w'))} | ${pct(rate((x) => x[3] === 'f'))} | ${(wins.reduce((t, x) => t + x[4], 0) / wins.length).toFixed(2)} | ${rows.length} | ${r.stats ? `${(r.stats.p50 / 1000).toFixed(4)}／${(r.stats.p95 / 1000).toFixed(4)}` : '未完成'} | ${r.stats ? `${(100 * bad).toFixed(3)}%` : '—'} |` };
  }).sort((a, b) => b.ev - a.ev);
  process.stdout.write(`| 主角 | 每局（分） | 與標準的差 | 胡牌 | 自摸 | 放槍 | 平均台 | 局數 | 每次決定秒數（中位／95%） | 不合法 |\n|---|---|---|---|---|---|---|---|---|---|\n${lines.map((l) => l.text).join('\n')}\n`);
}

/** 小樣本篩選：回傳每種打法合併各桌之後與標準的差，以及要不要留 @param {ReturnType<typeof readResult>[]} results */
export function selectBots(results) {
  /** @type {Map<string, any>} */
  const base = new Map(results.filter((r) => r.header.bot === 'standard').map((r) => [r.header.table, r]));
  /** @type {Map<string, {tables:string[], items:[number, number][], problem:string|null}>} */
  const bots = new Map();
  for (const r of results) {
    const e = bots.get(r.header.bot) ?? { tables: [], items: [], problem: null };
    bots.set(r.header.bot, e);
    const b = base.get(r.header.table);
    if (!r.stats || !b?.stats) { e.problem = `${r.header.table} 桌沒跑完`; continue; }
    if (r.stats.illegal + r.stats.errors > 0.01 * r.stats.decisions) e.problem = `${r.header.table} 桌不合法超過 1%`;
    e.tables.push(r.header.table);
    for (const [k, x] of r.rows) if (b.rows.has(k)) e.items.push([x[0], x[2] - b.rows.get(k)[2]]);
  }
  return [...bots].map(([bot, e]) => {
    if (!e.problem && e.tables.length !== base.size) e.problem = '少了一桌';
    const { mean, se } = clusterMean(e.items);
    return { bot, mean, se, problem: e.problem, keep: !bot.includes(':') || mean + 2 * se >= 0 };
  });
}

async function main() {
  setPriority(0, 19);
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'slice') return slice(JSON.parse(rest[0]));
  const { values: v, positionals } = parseArgs({
    args: rest, allowPositionals: true,
    options: { file: { type: 'string', default: 'output/deals/lab20k.ndjson' }, bot: { type: 'string', default: 'standard' }, table: { type: 'string', default: 'fast' }, deals: { type: 'string', default: '100' }, jobs: { type: 'string', default: '2' }, out: { type: 'string', default: 'output/bot-bench/run.ndjson' }, skip: { type: 'string', default: '0' }, base: { type: 'string', multiple: true } },
  });
  if (command === 'run') return run({ file: v.file, bot: v.bot, table: v.table, deals: Number(v.deals), skip: Number(v.skip), jobs: Number(v.jobs), out: v.out });
  if (command === 'report') return report(positionals, v.base ?? []);
  if (command === 'select') {
    const list = selectBots(positionals.map(readResult));
    for (const x of list.sort((a, b) => b.mean - a.mean)) process.stderr.write(`${x.problem ?? (x.keep ? '留下' : '排除')}\t${x.bot}\t與標準的差 ${x.mean.toFixed(1)} ± ${x.se.toFixed(1)}\n`);
    if (!list.length || list.some((x) => x.problem)) { process.exitCode = 1; return; }
    process.stdout.write(`${list.filter((x) => x.keep).map((x) => x.bot).join('\n')}\n`);
    return;
  }
  if (command === 'check') {
    const st = readResult(positionals[0]).stats;
    process.exitCode = st && st.illegal + st.errors <= 0.01 * st.decisions ? 0 : 1;
    return;
  }
  throw new Error('用法：eval.mjs run｜report｜check｜select（見檔頭說明）');
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  main().catch((error) => { process.stderr.write(`${error?.stack ?? error}\n`); process.exit(1); });
}

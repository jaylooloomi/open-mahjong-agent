#!/usr/bin/env node
// @ts-check
/**
 * 外部機器人跟我們的電腦同桌比：主角輪流坐四個位子、另外三家固定，同一批牌配對比較。
 *
 *   node scripts/bot-bench/eval.mjs run --file output/deals/lab20k.ndjson --table fast --hero tma/nnguard:guard_plain \
 *        --from 0 --limit 500 --jobs 4 --out output/bench/small
 *       --table：另外三家的打法（fast = 只求聽牌，standard = 標準）
 *       --hero ：standard、aggressive… 或 <專案>/<打法>
 *       每副牌寫一行到 <out>/<table>__<hero>.<slice>.ndjson，中斷後重跑會跳過已完成的牌。
 *   node scripts/bot-bench/eval.mjs report --out output/bench/small --table fast [--base standard]
 *       只用「這張表裡每個主角都打完」的牌；誤差以一副牌（四個座位合計）為單位。
 *       --salt：外部程式換一組亂數種子（並列時隨機挑牌的起伏有多大）
 *   node scripts/bot-bench/eval.mjs mix --file … --seats a,b,c,d --out …   四個不同的主角同桌（輪換四次）
 */
import { fork } from 'node:child_process';
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createBot } from '../../src/ai/bots.js';
import { playDeal } from '../deal-lab.js';
import { ExternalBot, newStats } from './external-bot.mjs';
import { startProject } from './projects.mjs';

const SELF = fileURLToPath(import.meta.url);

/** 檔名用 @param {string} s */
const slug = (s) => s.replace(/[^\w.-]+/g, '_');

/** @param {string} file @param {(i:number)=>boolean} want @returns {AsyncGenerator<any>} */
async function* deals(file, want) {
  let i = 0;
  for await (const line of createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })) {
    if (!line.startsWith('{"t":"deal"')) continue;
    if (want(i++)) yield JSON.parse(line);
  }
}

/** 已完成的牌（最後一行可能寫到一半，跳過壞掉的） @param {string} path */
function readRows(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
}

/** 做一個主角：我們的打法每局重建；外部程式常駐 @param {string} hero @param {number} [salt] 換一組亂數種子 */
function heroMaker(hero, salt = 0) {
  const slash = hero.indexOf('/');
  if (slash < 0) return { get: (/** @type {number} */ seat) => createBot(hero, { name: hero, seed: `bot-${seat}` }), stats: null, close() {} };
  const [project, style] = [hero.slice(0, slash), hero.slice(slash + 1)];
  const bot = new ExternalBot({ name: hero, start: () => startProject(project, style) });
  return {
    get: (/** @type {number} */ seat, /** @type {number} */ id) => { bot.newHand(salt * 1_000_000 + id * 4 + seat); return bot; },
    stats: () => { const s = bot.stats; bot.stats = newStats(); return s; },
    close: () => bot.close(),
  };
}

/** 一個座位的結果 [輸贏, 胡, 自摸, 放槍, 台] @param {any} r @param {number} s */
const seatRow = (r, s) => [r.deltas[s], Number(r.winner === s), Number(r.winner === s && r.winType === 'tsumo'), Number(r.loser === s), r.winner === s ? r.tai : 0];

/** @param {any} v */
async function runSlice(v) {
  const path = `${v.out}/${slug(v.name)}.${v.slice}.ndjson`;
  const done = new Set(readRows(path).map((r) => r.id));
  const heroes = v.seats.map((/** @type {string} */ h) => heroMaker(h, v.salt));
  const others = (/** @type {number} */ seat) => createBot(v.table, { name: v.table, seed: `bot-${seat}` });
  for await (const deal of deals(v.file, (i) => i >= v.from && i < v.from + v.limit && i % v.jobs === v.slice)) {
    if (done.has(deal.id)) continue;
    /** @type {any} */
    const row = { id: deal.id };
    if (v.seats.length === 1) {
      row.r = [0, 1, 2, 3].map((s) => {
        const agents = [0, 1, 2, 3].map((q) => (q === s ? heroes[0].get(s, deal.id) : others(q)));
        return seatRow(playDeal(deal, agents), s);
      });
      const st = heroes[0].stats?.();
      if (st) row.st = st;
    } else {
      // 四個主角同桌，輪換四次；mix[h] = 第 h 個主角坐四個位子的結果
      row.mix = heroes.map(() => []);
      for (let shift = 0; shift < 4; shift++) {
        const who = [0, 1, 2, 3].map((s) => (s + shift) % 4);
        const r = playDeal(deal, who.map((h, s) => heroes[h].get(s, deal.id)));
        who.forEach((h, s) => row.mix[h].push(seatRow(r, s)));
      }
      row.sts = heroes.map((/** @type {any} */ h) => h.stats?.() ?? null);
    }
    appendFileSync(path, `${JSON.stringify(row)}\n`);
  }
  for (const h of heroes) h.close();
}

/** @param {any} v */
async function run(v) {
  mkdirSync(v.out, { recursive: true });
  await Promise.all(Array.from({ length: v.jobs }, (_, slice) => new Promise((ok, fail) => {
    const child = fork(SELF, ['slice', JSON.stringify({ ...v, slice })], { stdio: 'inherit' });
    child.on('exit', (code) => (code ? fail(new Error(`工作程序 ${slice} 失敗`)) : ok(undefined)));
  })));
}

/** @param {number[]} xs @returns {{mean:number, se:number}} */
export function meanSe(xs) {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const varsum = xs.reduce((a, b) => a + (b - mean) ** 2, 0);
  return { mean, se: n > 1 ? Math.sqrt(varsum / (n - 1) / n) : NaN };
}

/** @param {number[]} sorted @param {number} q */
const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : NaN);

/**
 * 把每副牌的紀錄整理成一列一個主角。
 * @param {Map<string, Map<number, {r:number[][], st?:any}>>} data 主角 → 牌號 → 結果
 * @param {string} base 對照組
 */
export function summarize(data, base) {
  const names = [...data.keys()];
  const ids = names.length ? [...(/** @type {Map<number, any>} */ (data.get(names[0])).keys())].filter((id) => names.every((n) => data.get(n)?.has(id))) : [];
  const avg = (/** @type {number[][]} */ r) => r.reduce((t, x) => t + x[0], 0) / r.length;
  const baseRows = data.get(base);
  return names.map((name) => {
    const rows = ids.map((id) => /** @type {any} */ (data.get(name)?.get(id)));
    const flat = rows.flatMap((x) => x.r);
    const sum = (/** @type {number} */ i) => flat.reduce((t, x) => t + x[i], 0);
    const st = rows.map((x) => x.st).filter(Boolean);
    const asked = st.reduce((t, s) => t + s.asked, 0);
    const ms = st.flatMap((s) => s.ms).sort((a, b) => a - b);
    return {
      name, hands: flat.length, deals: rows.length, ...meanSe(rows.map((x) => avg(x.r))),
      win: sum(1) / flat.length, tsumo: sum(2) / flat.length, feed: sum(3) / flat.length, tai: sum(4) / Math.max(1, sum(1)),
      diff: baseRows && name !== base ? meanSe(ids.map((id, i) => avg(rows[i].r) - avg(/** @type {any} */ (baseRows.get(id)).r))) : null,
      asked, illegal: st.reduce((t, s) => t + s.illegal, 0), errors: st.reduce((t, s) => t + s.errors, 0), restarts: st.reduce((t, s) => t + s.restarts, 0),
      p50: quantile(ms, 0.5) / 1000, p95: quantile(ms, 0.95) / 1000, max: quantile(ms, 1) / 1000,
    };
  }).sort((a, b) => b.mean - a.mean);
}

/** @param {ReturnType<typeof summarize>} rows @param {string} base */
export function table(rows, base) {
  const pct = (/** @type {number} */ x) => `${(100 * x).toFixed(2)}%`;
  const sign = (/** @type {number} */ x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}`;
  return [
    `| 主角 | 每局（分）± 誤差 | 胡牌 | 自摸 | 放槍 | 平均台 | 和 ${base} 的差 ± 誤差 | 局數 | 每次決定秒數（中位／95%） | 不合法＋出錯 |`,
    '|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${sign(r.mean)} ± ${r.se.toFixed(1)} | ${pct(r.win)} | ${pct(r.tsumo)} | ${pct(r.feed)} | ${r.tai.toFixed(2)} | ${r.diff ? `${sign(r.diff.mean)} ± ${r.diff.se.toFixed(1)}` : '—'} | ${r.hands} | ${r.asked ? `${r.p50.toFixed(3)}／${r.p95.toFixed(3)}` : '—'} | ${r.asked ? `${pct((r.illegal + r.errors) / r.asked)}（${r.illegal}＋${r.errors}／${r.asked}）` : '—'} |`),
  ].join('\n');
}

/** @param {{out:string, prefix:string}} o */
function load({ out, prefix }) {
  /** @type {Map<string, Map<number, any>>} */
  const data = new Map();
  for (const f of readdirSync(out).sort()) {
    const m = f.match(/^(.*)\.(\d+)\.ndjson$/);
    if (!m || !m[1].startsWith(prefix)) continue;
    const name = m[1].slice(prefix.length);
    const map = data.get(name) ?? new Map();
    for (const r of readRows(`${out}/${f}`)) map.set(r.id, r);
    data.set(name, map);
  }
  return data;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'slice') return runSlice(JSON.parse(rest[0]));
  const { values } = parseArgs({ args: rest, options: {
    file: { type: 'string', default: 'output/deals/lab20k.ndjson' }, out: { type: 'string', default: 'output/bench/small' },
    table: { type: 'string', default: 'fast' }, hero: { type: 'string', default: 'standard' }, seats: { type: 'string', default: '' },
    from: { type: 'string', default: '0' }, limit: { type: 'string', default: '100' }, jobs: { type: 'string', default: '4' },
    base: { type: 'string', default: 'standard' }, only: { type: 'string', default: '' }, salt: { type: 'string', default: '0' },
  } });
  const common = { file: values.file, out: values.out, from: Number(values.from), limit: Number(values.limit), jobs: Number(values.jobs), salt: Number(values.salt) };
  if (command === 'run') return run({ ...common, table: values.table, seats: [values.hero], name: `${values.table}__${values.hero}${common.salt ? `#${common.salt}` : ''}` });
  if (command === 'mix') return run({ ...common, table: 'mix', seats: String(values.seats).split(','), name: `mix__${values.seats}` });
  if (command === 'report') {
    const data = load({ out: String(values.out), prefix: `${values.table}__` });
    if (values.only) for (const n of [...data.keys()]) if (!values.only.split(',').map(slug).includes(n)) data.delete(n);
    process.stdout.write(`${table(summarize(data, String(values.base)), String(values.base))}\n`);
  } else if (command === 'mix-report') {
    const seats = String(values.seats).split(',');
    const rows = [...(load({ out: String(values.out), prefix: slug(`mix__${values.seats}`) }).get('') ?? new Map()).values()];
    const data = new Map(seats.map((s, h) => [s, new Map(rows.map((r) => [r.id, { r: r.mix[h], st: r.sts[h] }]))]));
    process.stdout.write(`${table(summarize(data, String(values.base)), String(values.base))}\n`);
  } else process.stdout.write(`${readFileSync(SELF, 'utf8').split('\n').slice(2, 19).join('\n')}\n`);
}

if (process.argv[1] === SELF) main().catch((error) => { process.stderr.write(`${error?.stack ?? error}\n`); process.exitCode = 1; });

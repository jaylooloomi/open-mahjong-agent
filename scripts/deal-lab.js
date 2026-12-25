#!/usr/bin/env node
// @ts-check
/**
 * 牌局快照庫：把無畫面模擬的每一局完整記下來，之後在一模一樣的牌局上換打法重跑。
 *
 * 每一局記：牌牆順序（144 張）、骰子、莊家、圈風、連莊數，以及四家每一步的動作與結果。
 * 引擎是決定性的，所以「牌牆 + 動作序列」就能一步不差地重建任何時間點的完整畫面
 * （四家手牌、牌河、副露、當時要做的決定），檔案不必存每一幀。
 *
 *   node scripts/deal-lab.js record --deals 20000 --seed lab --out output/deals/lab.ndjson [--jobs 8]
 *       用目前的電腦打 N 局（照一將一將的正常流程：輪莊、連莊、圈風），每局寫一行；--jobs 平行。
 *   node scripts/deal-lab.js replay --file output/deals/lab.ndjson --deal 17 [--dump out.ndjson]
 *       照紀錄重播第 17 局，確認結果一致；--dump 把每一步的完整畫面（旁觀視角＋該座位的決定）寫成 NDJSON。
 *   node scripts/deal-lab.js eval --file output/deals/lab.ndjson [--variant 另一份bots.js] [--set k=v,...] [--jobs 8]
 *       每一局讓新打法輪流坐四個位子（另外三家用目前的電腦），跟四家都用目前電腦打同一副牌的結果逐局配對比較。
 *       --limit N 只用前 N 局。--set 改新打法模組裡 VARIANT／BLIND 的參數（或建構參數 readyThreshold；hideFromDrawn=1 讓新打法看不到摸切／手切）。
 *
 * 動作的精簡寫法：[seat, type, tile?/kind?/base?, ready?]，例如 [2,'discard',57,1]。
 */
import { fork } from 'node:child_process';
import { createReadStream, createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { HeuristicBot } from '../src/ai/taiwan/bots.js';
import { HandEngine } from '../src/core/taiwan/engine.js';
import { Match } from '../src/core/taiwan/match.js';
import { createRules } from '../src/core/taiwan/rules.js';

const SELF = fileURLToPath(import.meta.url);
const RULES = createRules({ rounds: 1 });

/** @param {any} a @param {number} seat */
function pack(a, seat) {
  const out = [seat, a.type];
  if (a.type === 'discard') out.push(a.tile, a.ready ? 1 : 0);
  else if (a.type === 'chow') out.push(a.base);
  else if (a.type === 'concealedKong' || a.type === 'addedKong') out.push(a.kind);
  return out;
}

/** @param {any[]} p */
function unpack(p) {
  const [, type, x, y] = p;
  if (type === 'discard') return y ? { type, tile: x, ready: true } : { type, tile: x };
  if (type === 'chow') return { type, base: x };
  if (type === 'concealedKong' || type === 'addedKong') return { type, kind: x };
  return { type };
}

/** 一局的開局條件 → 新的引擎 @param {any} deal */
function engineOf(deal) {
  return new HandEngine({
    rules: RULES, dealer: deal.dealer, roundWind: deal.roundWind, dealerStreak: deal.dealerStreak,
    wallOrder: deal.wall, dice: deal.dice, seed: `lab/${deal.id}`,
  }).start();
}

/** 電腦看到的 Observation（引擎的視角加上 Session 會補的 match 欄位） @param {HandEngine} engine @param {number} seat @param {any} deal */
function observe(engine, seat, deal) {
  return { ...engine.observe(seat), match: { roundWind: deal.roundWind, seed: deal.lib ?? 'lab', handNumber: deal.id, dealer: deal.dealer, dealerStreak: deal.dealerStreak } };
}

/** 照開局條件用四個 Agent 打完一局 @param {any} deal @param {any[]} agents @param {((rec:any)=>void)|null} [onStep] */
export function playDeal(deal, agents, onStep = null) {
  const engine = engineOf(deal);
  for (let step = 0; engine.phase !== 'end'; step++) {
    if (step > 3000) throw new Error(`第 ${deal.id} 局步數過多`);
    const requests = engine.pending();
    const actions = requests.map((req) => agents[req.seat].decide(observe(engine, req.seat, deal), req));
    requests.forEach((req, i) => {
      onStep?.({ step, seat: req.seat, req, action: actions[i], engine });
      engine.submit(req.seat, actions[i]);
    });
  }
  return /** @type {NonNullable<HandEngine['result']>} */ (engine.result);
}

/** @param {any} r */
const brief = (r) => ({ type: r.type, winner: r.winner, loser: r.loser, winType: r.winType, tai: r.tai, deltas: r.deltas });

/** 平行記錄：每個工作程序打 match ≡ slice (mod jobs) 的那幾將，最後依將序合併、重新編號 */
async function record({ deals, seed, out, jobs }) {
  mkdirSync(dirname(resolve(out)), { recursive: true });
  const per = Math.ceil(deals / jobs);
  const parts = await Promise.all(Array.from({ length: jobs }, (_, slice) => new Promise((done, fail) => {
    const child = fork(SELF, ['record-slice', '--deals', String(per), '--seed', seed, '--slice', String(slice), '--jobs', String(jobs)], { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
    /** @type {any[]} */
    const got = [];
    child.on('message', (m) => got.push(m));
    child.on('exit', (code) => (code ? fail(new Error(`工作程序 ${slice} 失敗`)) : done(got)));
  })));
  /** @type {any[]} */
  const all = parts.flat().sort((a, b) => a.match - b.match || a.hand - b.hand).slice(0, deals);
  const file = createWriteStream(resolve(out), { encoding: 'utf8' });
  file.write(`${JSON.stringify({ t: 'header', seed, bots: 'HeuristicBot standard', rules: { rounds: 1 }, deals: all.length, created: new Date().toISOString() })}\n`);
  all.forEach((d, id) => file.write(`${JSON.stringify({ ...d, id })}\n`));
  await new Promise((done) => file.end(done));
  process.stdout.write(`已記錄 ${all.length} 局 → ${resolve(out)}\n`);
}

/** @param {{deals:number, seed:string, slice:number, jobs:number, emit:(d:any)=>void}} o */
async function recordSlice({ deals, seed, slice, jobs, emit }) {
  let id = 0;
  for (let m = slice; id < deals; m += jobs) {
    const match = new Match({ rules: RULES, seed: `${seed}/match-${m}` });
    const bots = [0, 1, 2, 3].map((s) => new HeuristicBot({ name: `bot${s}`, seed: `bot-${s}` }));
    while (!match.over && id < deals) {
      const engine = match.startHand();
      const deal = {
        t: 'deal', id: id++, lib: seed, match: m, hand: match.handNumber,
        dealer: engine.dealer, roundWind: engine.roundWind, dealerStreak: engine.dealerStreak,
        dice: engine.dice.slice(), wall: engine.wall.tiles.slice(),
      };
      /** @type {any[]} */
      const actions = [];
      while (engine.phase !== 'end') {
        const requests = engine.pending();
        const chosen = requests.map((req) => bots[req.seat].decide(observe(engine, req.seat, deal), req));
        requests.forEach((req, i) => { actions.push(pack(chosen[i], req.seat)); engine.submit(req.seat, chosen[i]); });
      }
      match.finishHand();
      emit({ ...deal, actions, result: brief(/** @type {any} */ (engine.result)) });
    }
  }
}

/** @param {string} path @returns {Promise<any[]>} */
async function loadDeals(path) {
  const deals = [];
  const rl = createInterface({ input: createReadStream(resolve(path), { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line);
    if (rec.t === 'deal') deals.push(rec);
  }
  return deals;
}

async function replay({ file, deal: id, dump }) {
  const deals = await loadDeals(file);
  const deal = deals.find((d) => d.id === id);
  if (!deal) throw new RangeError(`找不到第 ${id} 局`);
  const queue = deal.actions.slice();
  const scripted = [0, 1, 2, 3].map(() => ({ decide: (/** @type {any} */ _obs, /** @type {any} */ req) => {
    const next = queue.shift();
    if (!next || next[0] !== req.seat) throw new Error(`第 ${id} 局動作順序不符`);
    return unpack(next);
  } }));
  const out = dump ? createWriteStream(resolve(dump), { encoding: 'utf8' }) : null;
  const result = playDeal(deal, scripted, out ? ({ step, seat, req, action, engine }) => {
    out.write(`${JSON.stringify({ step, seat, kind: req.kind, request: req, action, state: engine.observe(-1), view: engine.observe(seat) })}\n`);
  } : null);
  if (out) await new Promise((done) => out.end(done));
  const same = JSON.stringify(brief(result)) === JSON.stringify(deal.result);
  process.stdout.write(`第 ${id} 局（第 ${deal.match} 將第 ${deal.hand} 局，莊 ${deal.dealer}）重播 ${deal.actions.length} 步，結果${same ? '與紀錄一致' : '與紀錄不同！'}：${JSON.stringify(brief(result))}\n`);
  if (dump) process.stdout.write(`每一步的完整畫面 → ${resolve(dump)}\n`);
  if (!same) process.exitCode = 1;
}

/** 載入新打法模組（另開一份，參數改了不影響目前的電腦） @param {string|undefined} variant @param {string} set */
async function loadVariant(variant, set) {
  const url = variant ? pathToFileURL(resolve(variant)).href : new URL('../src/ai/taiwan/bots.js', import.meta.url).href;
  const mod = await import(`${url}?variant`);
  /** @type {Record<string, number>} */
  const ctor = {};
  let hideFromDrawn = false;
  for (const kv of set.split(',').filter(Boolean)) {
    const [k, v] = kv.split('=');
    if (k === 'readyThreshold') ctor[k] = Number(v);
    // 看不到摸切／手切（同看畫面打牌：一律當手切），量這個資訊值多少
    else if (k === 'hideFromDrawn') hideFromDrawn = Number(v) !== 0;
    else if (mod.VARIANT && k in mod.VARIANT) mod.VARIANT[k] = Number(v);
    else if (mod.BLIND && k in mod.BLIND) mod.BLIND[k] = Number(v);
    else throw new RangeError(`不認得的參數 ${k}`);
  }
  if (!hideFromDrawn) return () => new mod.HeuristicBot({ name: 'variant', seed: 'variant', ...ctor });
  return () => {
    const bot = new mod.HeuristicBot({ name: 'variant', seed: 'variant', ...ctor });
    const decide = bot.decide.bind(bot);
    bot.decide = (/** @type {any} */ obs, /** @type {any} */ req) => decide({ ...obs, seats: obs.seats.map((/** @type {any} */ st) => ({ ...st, discards: st.discards.map((/** @type {any} */ d) => ({ ...d, fromDrawn: false })) })) }, req);
    return bot;
  };
}

/** 一個工作程序：評估 deals 中 index % jobs === slice 的那些局 */
async function evalSlice({ file, variant, set, slice, jobs, limit }) {
  const makeVariant = await loadVariant(variant, set);
  const deals = (await loadDeals(file)).slice(0, limit).filter((_, i) => i % jobs === slice);
  const z = () => ({ n: 0, total: 0, sq: 0, wins: 0, tsumo: 0, feeds: 0, tai: 0, diff: 0, diffSq: 0, winDiffSq: 0, feedDiffSq: 0 });
  const acc = { base: z(), variant: z(), deals: deals.length };
  const baseBots = () => [0, 1, 2, 3].map((s) => new HeuristicBot({ name: 'base', seed: `bot-${s}` }));
  for (const deal of deals) {
    const base = playDeal(deal, baseBots());
    for (let s = 0; s < 4; s++) {
      const agents = baseBots();
      agents[s] = makeVariant();
      const r = playDeal(deal, agents);
      for (const [key, res] of /** @type {const} */ ([['base', base], ['variant', r]])) {
        const a = acc[key];
        a.n++;
        a.total += res.deltas[s];
        if (res.winner === s) { a.wins++; a.tai += res.tai; if (res.winType === 'tsumo') a.tsumo++; }
        if (res.loser === s) a.feeds++;
      }
      const d = r.deltas[s] - base.deltas[s];
      acc.variant.diff += d;
      acc.variant.diffSq += d * d;
      acc.variant.winDiffSq += (Number(r.winner === s) - Number(base.winner === s)) ** 2;
      acc.variant.feedDiffSq += (Number(r.loser === s) - Number(base.loser === s)) ** 2;
    }
  }
  return acc;
}

async function evaluate({ file, variant, set, jobs, limit }) {
  const started = performance.now();
  const parts = await Promise.all(Array.from({ length: jobs }, (_, slice) => new Promise((done, fail) => {
    const child = fork(SELF, ['eval-slice', '--file', file, '--set', set, '--slice', String(slice), '--jobs', String(jobs), '--limit', String(limit), ...(variant ? ['--variant', variant] : [])], { stdio: ['ignore', 'pipe', 'inherit', 'ipc'] });
    child.on('message', done);
    child.on('exit', (code) => { if (code) fail(new Error(`工作程序 ${slice} 失敗`)); });
  })));
  const sum = (/** @type {'base'|'variant'} */ key, /** @type {string} */ f) => parts.reduce((t, p) => t + /** @type {any} */ (p)[key][f], 0);
  const n = sum('variant', 'n');
  const deals = parts.reduce((t, p) => t + /** @type {any} */ (p).deals, 0);
  const mean = sum('variant', 'diff') / n;
  const se = Math.sqrt((sum('variant', 'diffSq') / n - mean * mean) / n);
  const pct = (/** @type {number} */ x) => `${((100 * x) / n).toFixed(2)}%`;
  /** 配對的比率差與標準誤（百分點） @param {string} f @param {string} sq */
  const rateDiff = (f, sq) => {
    const m = (sum('variant', f) - sum('base', f)) / n;
    return `${(100 * m).toFixed(2)} ± ${(100 * Math.sqrt((sum('variant', sq) / n - m * m) / n)).toFixed(2)} 個百分點`;
  };
  const row = (/** @type {'base'|'variant'} */ key) => `每局 ${(sum(key, 'total') / n).toFixed(1).padStart(7)}  胡牌 ${pct(sum(key, 'wins'))}  自摸 ${pct(sum(key, 'tsumo'))}  放槍 ${pct(sum(key, 'feeds'))}  平均台 ${(sum(key, 'tai') / sum(key, 'wins')).toFixed(2)}`;
  process.stdout.write([
    `${deals} 局 × 4 個座位 = ${n} 座局，${((performance.now() - started) / 1000).toFixed(1)} 秒${set ? `，參數 ${set}` : ''}`,
    `目前電腦  ${row('base')}`,
    `新打法    ${row('variant')}`,
    `配對差（新 − 目前，同一副牌同一個座位）：每局 ${mean.toFixed(1)} ± ${se.toFixed(1)}；胡牌率 ${rateDiff('wins', 'winDiffSq')}；放槍率 ${rateDiff('feeds', 'feedDiffSq')}`,
  ].join('\n') + '\n');
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      deals: { type: 'string', default: '1000' }, seed: { type: 'string', default: 'lab' }, out: { type: 'string' },
      file: { type: 'string' }, deal: { type: 'string', default: '0' }, dump: { type: 'string' },
      variant: { type: 'string' }, set: { type: 'string', default: '' }, jobs: { type: 'string', default: '8' },
      slice: { type: 'string', default: '0' }, limit: { type: 'string', default: '1000000000' },
    },
  });
  const file = String(values.file ?? '');
  if (command === 'record') {
    await record({ deals: Number(values.deals), seed: String(values.seed), out: String(values.out ?? `output/deals/${values.seed}.ndjson`), jobs: Number(values.jobs) });
  } else if (command === 'record-slice') {
    const p = /** @type {any} */ (process);
    /** @type {Promise<void>[]} */
    const sent = [];
    await recordSlice({ deals: Number(values.deals), seed: String(values.seed), slice: Number(values.slice), jobs: Number(values.jobs), emit: (d) => sent.push(new Promise((ok) => p.send(d, ok))) });
    await Promise.all(sent);
    process.exit(0);
  } else if (command === 'replay') {
    await replay({ file, deal: Number(values.deal), dump: values.dump });
  } else if (command === 'eval') {
    await evaluate({ file, variant: values.variant, set: String(values.set), jobs: Number(values.jobs), limit: Number(values.limit) });
  } else if (command === 'eval-slice') {
    const acc = await evalSlice({ file, variant: values.variant, set: String(values.set), slice: Number(values.slice), jobs: Number(values.jobs), limit: Number(values.limit) });
    /** @type {any} */ (process).send(acc, () => process.exit(0));
  } else {
    process.stdout.write(readFileSync(SELF, 'utf8').split('\n').slice(2, 20).join('\n') + '\n');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

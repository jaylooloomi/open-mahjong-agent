#!/usr/bin/env node
// @ts-check
/**
 * 電腦打法評估（無畫面；預設看不到別家暗手，--peek 開著看四家手牌，--peek-next 只看得到下家的暗手）：四家電腦跑 N 將，統計每家輸贏、胡牌率、自摸率、
 * 放槍率、流局率、平均台數、平均幾巡胡、宣告聽牌與吃碰的成效。
 *
 *   node scripts/bot-eval.js --hands 100 --seed eval
 *   node scripts/bot-eval.js --hands 100 --seed eval --peek
 *   node scripts/bot-eval.js --hands 100 --seed eval --peek-next
 *   node scripts/bot-eval.js --hands 100 --old ./old-bots.js --mix new,old,new,old --rotate
 *
 * --hands 只統計前 N 局（預設 100；--matches 是最多跑幾將）。
 *
 * --old 指向另一份 bots.js（匯出 HeuristicBot），--mix 指定四家用哪一版；--rotate 會把同一組種子
 * 依座位輪換四次再加總，消除座位與牌運的影響。
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { HeuristicBot } from '../src/ai/taiwan/bots.js';
import { shanten } from '../src/core/analysis.js';
import { Match } from '../src/core/taiwan/match.js';
import { countsOfIds, kindOf } from '../src/core/tiles.js';
import { createRules } from '../src/core/taiwan/rules.js';
import { ImmediateScheduler } from '../src/runtime/scheduler.js';
import { Session } from '../src/runtime/session.js';

class NullView { present() {} }

/** 收集紀錄並逐局統計 */
class StatsLog {
  /** @param {string[]} labels 四家的版本名稱 */
  constructor(labels) {
    this.labels = labels;
    /** 只統計前幾局（到了就呼叫 onLimit） */
    this.handLimit = Infinity;
    /** @type {() => void} */
    this.onLimit = () => {};
    this.hands = 0;
    this.draws = 0;
    const seat = () => ({
      total: 0, wins: 0, tsumo: 0, dealIns: 0, tai: 0, winTurns: 0,
      declared: 0, declaredWin: 0, declaredDealIn: 0, declareTurns: 0,
      melds: 0, meldHands: 0, meldHandWin: 0, meldHandDealIn: 0, chow: 0, pong: 0, kong: 0,
      closedHands: 0, closedWin: 0, feedTenpai: 0, feedNear: 0, feedFar: 0, feedThreat: 0, feedTai: 0, feedToReady: 0,
    });
    this.seats = [0, 1, 2, 3].map(seat);
    this.reset();
  }

  reset() {
    this.turns = [0, 0, 0, 0];
    this.declaredAt = [-1, -1, -1, -1];
    this.melds = [0, 0, 0, 0];
    /** 打出最後一張牌之後的向聽數、當時是否有別家宣告聽牌 */
    this.lastShanten = [9, 9, 9, 9];
    this.lastThreat = [false, false, false, false];
  }

  /** @param {any} r */
  write(r) {
    if (this.hands >= this.handLimit) return;
    if (r.t === 'decision') {
      const a = r.action;
      if (a.type === 'discard') {
        this.turns[r.seat]++;
        if (a.ready && this.declaredAt[r.seat] < 0) this.declaredAt[r.seat] = this.turns[r.seat];
      }
      if (a.type === 'chow' || a.type === 'pong' || a.type === 'kong') {
        this.melds[r.seat]++;
        this.seats[r.seat][a.type]++;
        this.seats[r.seat].melds++;
      }
    } else if (r.t === 'handEnd') {
      const res = r.result;
      this.hands++;
      if (res.type === 'draw') this.draws++;
      for (let s = 0; s < 4; s++) {
        const st = this.seats[s];
        st.total += res.deltas[s];
        const won = res.winner === s;
        const fed = res.loser === s;
        if (won) {
          st.wins++;
          if (res.winType === 'tsumo') st.tsumo++;
          st.tai += res.tai;
          st.winTurns += this.turns[s] + 1;
        }
        if (fed) {
          st.dealIns++;
          st.feedTai += res.tai;
          const sh = this.lastShanten[s];
          if (sh <= 0) st.feedTenpai++; else if (sh === 1) st.feedNear++; else st.feedFar++;
          if (this.lastThreat[s]) st.feedThreat++;
          if (this.declaredAt[res.winner] >= 0) st.feedToReady++;
        }
        if (this.declaredAt[s] >= 0) {
          st.declared++;
          st.declareTurns += this.declaredAt[s];
          if (won) st.declaredWin++;
          if (fed) st.declaredDealIn++;
        }
        if (this.melds[s] > 0) {
          st.meldHands++;
          if (won) st.meldHandWin++;
          if (fed) st.meldHandDealIn++;
        } else {
          st.closedHands++;
          if (won) st.closedWin++;
        }
      }
      this.reset();
      if (this.hands >= this.handLimit) this.onLimit();
    }
  }
}

/** 包住電腦，記下每次打牌後的向聽數 @param {any} bot @param {StatsLog} log */
function watch(bot, log) {
  return {
    name: bot.name,
    /** @param {any} obs @param {any} req */
    decide(obs, req) {
      const action = bot.decide(obs, req);
      if (req.kind === 'turn' && action.type === 'discard') {
        const me = obs.seats[req.seat];
        const ids = [...me.hand, ...(me.drawn === null ? [] : [me.drawn])];
        const counts = countsOfIds(ids);
        counts[kindOf(action.tile)]--;
        log.lastShanten[req.seat] = shanten(counts, 5 - me.melds.length);
        log.lastThreat[req.seat] = obs.seats.some((/** @type {any} */ x) => x.seat !== req.seat && x.ready.declared);
      }
      return action;
    },
  };
}

/**
 * @param {{matches:number, hands?:number, seed:string, rounds:number, makers:Array<(seat:number)=>any>, labels:string[], peek?:boolean|'next'}} o
 */
export async function runEval({ matches, hands = Infinity, seed, rounds, makers, labels, peek = false }) {
  const log = new StatsLog(labels);
  log.handLimit = hands;
  const agents = makers.map((make, seat) => watch(make(seat), log));
  const session = new Session({
    createMatch: ({ seed: s, rules, ...scenario }) => new Match({ rules: createRules(rules), seed: s, ...scenario }),
    agents,
    modeProvider: () => ({ view: new NullView(), scheduler: new ImmediateScheduler() }),
    eventLog: log,
    clock: { now: () => performance.now(), setTimeout, clearTimeout },
    config: {
      mode: 'headless', seed, humanSeat: null, viewer: -1, matchLimit: matches,
      settlementSeconds: 0, matchEndSeconds: 0, autoPlay: false, speed: 1, rules: { rounds }, peek: peek === true, botsPeek: peek,
    },
    human: null,
    humanAgent: null,
    auditor: null,
  });
  log.onLimit = () => { session.stop(); };
  await session.start().catch(() => {});
  return log;
}

const pct = (/** @type {number} */ a, /** @type {number} */ b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
const avg = (/** @type {number} */ a, /** @type {number} */ b) => (b ? (a / b).toFixed(2) : '-');

/** 把多次評估依版本名稱加總 @param {StatsLog[]} logs */
export function aggregate(logs) {
  /** @type {Map<string, any>} */
  const groups = new Map();
  let hands = 0;
  let draws = 0;
  for (const log of logs) {
    hands += log.hands;
    draws += log.draws;
    log.seats.forEach((st, s) => {
      const key = log.labels[s];
      const g = groups.get(key) ?? { seatHands: 0 };
      for (const [k, v] of Object.entries(st)) g[k] = (g[k] ?? 0) + v;
      g.seatHands += log.hands;
      groups.set(key, g);
    });
  }
  return { hands, draws, groups };
}

/** @param {ReturnType<typeof aggregate>} agg */
export function report(agg) {
  const lines = [`共 ${agg.hands} 局，流局 ${agg.draws}（${pct(agg.draws, agg.hands)}）`];
  lines.push('版本      座局   總輸贏   每局    胡牌率  自摸率  放槍率  平均台  平均巡  聽牌率  聽後胡  聽後放槍  平均聽巡  吃  碰  槓  副露局胡  副露局放槍  門清局胡');
  for (const [key, g] of agg.groups) {
    lines.push([
      key.padEnd(8), String(g.seatHands).padStart(6), String(g.total).padStart(8), avg(g.total, g.seatHands).padStart(7),
      pct(g.wins, g.seatHands).padStart(7), pct(g.tsumo, g.wins).padStart(7), pct(g.dealIns, g.seatHands).padStart(7),
      avg(g.tai, g.wins).padStart(7), avg(g.winTurns, g.wins).padStart(7),
      pct(g.declared, g.seatHands).padStart(7), pct(g.declaredWin, g.declared).padStart(7), pct(g.declaredDealIn, g.declared).padStart(9),
      avg(g.declareTurns, g.declared).padStart(9),
      String(g.chow).padStart(4), String(g.pong).padStart(4), String(g.kong).padStart(4),
      pct(g.meldHandWin, g.meldHands).padStart(9), pct(g.meldHandDealIn, g.meldHands).padStart(10), pct(g.closedWin, g.closedHands).padStart(9),
    ].join(' '));
  }
  lines.push('版本      放槍時聽牌  差一張  差兩張以上  別家已聽  放給已聽  放槍平均台');
  for (const [key, g] of agg.groups) {
    lines.push([key.padEnd(8), pct(g.feedTenpai, g.dealIns).padStart(10), pct(g.feedNear, g.dealIns).padStart(7),
      pct(g.feedFar, g.dealIns).padStart(11), pct(g.feedThreat, g.dealIns).padStart(9), pct(g.feedToReady, g.dealIns).padStart(9), avg(g.feedTai, g.dealIns).padStart(10)].join(' '));
  }
  return lines.join('\n');
}

async function main() {
  const { values } = parseArgs({
    options: {
      matches: { type: 'string', default: '1000' },
      hands: { type: 'string', default: '100' },
      rounds: { type: 'string', default: '1' },
      seed: { type: 'string', default: 'eval' },
      old: { type: 'string' },
      mix: { type: 'string', default: 'new,new,new,new' },
      rotate: { type: 'boolean', default: false },
      'by-seat': { type: 'boolean', default: false },
      peek: { type: 'boolean', default: false },
      'peek-next': { type: 'boolean', default: false },
    },
  });
  const versions = { new: HeuristicBot, old: HeuristicBot };
  if (values.old) versions.old = (await import(pathToFileURL(resolve(String(values.old))).href)).HeuristicBot;
  const mix = String(values.mix).split(',').map((s) => s.trim());
  const shifts = values.rotate ? [0, 1, 2, 3] : [0];
  const logs = [];
  for (const shift of shifts) {
    const versionsOf = [0, 1, 2, 3].map((s) => mix[(s + shift) % 4]);
    const labels = values['by-seat'] ? versionsOf.map((v, s) => `${v}@${s}`) : versionsOf;
    const makers = versionsOf.map((label) => (/** @type {number} */ seat) => new versions[/** @type {'new'|'old'} */ (label)]({ name: `${label}${seat}`, seed: `bot-${seat}` }));
    logs.push(await runEval({ matches: Number(values.matches), hands: Number(values.hands), seed: String(values.seed), rounds: Number(values.rounds), makers, labels, peek: values['peek-next'] ? 'next' : values.peek }));
  }
  process.stdout.write(`${report(aggregate(logs))}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

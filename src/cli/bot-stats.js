#!/usr/bin/env node
// @ts-check
/**
 * 電腦打法統計：無畫面跑 N 將，統計每家的輸贏、胡牌率、自摸率、放槍率、流局率、平均台數、
 * 平均幾巡胡、宣告聽牌與吃碰的成效。可以開「看四家手牌」，也可以讓不同版本的電腦對打。
 *
 *   node src/cli/bot-stats.js --hands 100 --seed stats --peek       （跑 100 局）
 *   node src/cli/bot-stats.js --matches 100 --seed stats --peek     （跑 100 將）
 *   node src/cli/bot-stats.js --matches 100 --peek --bots new,old,new,old --old path/to/old-bots.js --rotate
 *
 * --bots 的每一格是 new（現在的 HeuristicBot）、old（--old 指定的模組裡的 HeuristicBot）、basic 或 random。
 * --rotate 會把座位輪轉四次（同一組種子），抵銷座位與牌運的差別，按電腦種類合計。
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { HeuristicBot, RandomBot } from '../ai/bots.js';
import { Match } from '../core/match.js';
import { createRules } from '../core/rules.js';
import { ImmediateScheduler } from '../runtime/scheduler.js';
import { Session } from '../runtime/session.js';
import { NullView } from '../view/null-view.js';

/** 一家（或一種電腦）的累計 */
function emptyLine() {
  return {
    seats: 0, hands: 0, total: 0, wins: 0, selfDraws: 0, dealIns: 0, taiWon: 0, winTurns: 0, draws: 0,
    readyHands: 0, readyWins: 0, readyDealIns: 0, readyTurns: 0, readyNet: 0,
    claimHands: 0, claims: 0, claimWins: 0, claimDealIns: 0, claimNet: 0,
    damaWins: 0,
  };
}

/** 邊跑邊統計的紀錄器（不保留紀錄本身） */
export class StatsLog {
  /** @param {(seat: number) => string} groupOf  座位 → 合計用的分組名稱 */
  constructor(groupOf) {
    this.groupOf = groupOf;
    /** @type {Map<string, ReturnType<typeof emptyLine>>} */
    this.lines = new Map();
    this.hands = 0;
    this.draws = 0;
    /** @type {(() => void)|null} 每局結束時呼叫 */
    this.onHand = null;
    this.resetHand();
  }

  resetHand() {
    this.turns = [0, 0, 0, 0];
    /** @type {(number|null)[]} 第幾巡宣告聽牌 */
    this.readyAt = [null, null, null, null];
    this.claimCount = [0, 0, 0, 0];
  }

  /** @param {string} key */
  line(key) {
    let l = this.lines.get(key);
    if (!l) this.lines.set(key, (l = emptyLine()));
    return l;
  }

  /** @param {any} r */
  write(r) {
    if (r.t === 'decision') {
      const a = r.action;
      if (r.kind === 'turn' && a.type === 'discard') {
        this.turns[r.seat]++;
        if (a.ready && this.readyAt[r.seat] === null) this.readyAt[r.seat] = this.turns[r.seat];
      }
      if (r.kind === 'claim' && (a.type === 'chow' || a.type === 'pong' || a.type === 'kong')) this.claimCount[r.seat]++;
    } else if (r.t === 'handEnd') {
      const res = r.result;
      this.hands++;
      if (res.type !== 'win') this.draws++;
      for (let seat = 0; seat < 4; seat++) {
        const l = this.line(this.groupOf(seat));
        l.hands++;
        l.total += res.deltas[seat];
        if (res.type !== 'win') l.draws++;
        const won = res.type === 'win' && res.winner === seat;
        const dealt = res.type === 'win' && res.loser === seat;
        if (won) {
          l.wins++;
          if (res.winType === 'tsumo') l.selfDraws++;
          l.taiWon += res.tai;
          l.winTurns += this.turns[seat] + (res.winType === 'tsumo' ? 1 : 0);
          if (this.readyAt[seat] === null) l.damaWins++;
        }
        if (dealt) l.dealIns++;
        if (this.readyAt[seat] !== null) {
          l.readyHands++;
          l.readyTurns += /** @type {number} */ (this.readyAt[seat]);
          l.readyNet += res.deltas[seat];
          if (won) l.readyWins++;
          if (dealt) l.readyDealIns++;
        }
        if (this.claimCount[seat] > 0) {
          l.claimHands++;
          l.claims += this.claimCount[seat];
          l.claimNet += res.deltas[seat];
          if (won) l.claimWins++;
          if (dealt) l.claimDealIns++;
        }
      }
      this.resetHand();
      this.onHand?.();
    }
  }
}

/** 環境變數 BOT_TACTICS（JSON）可以覆寫 new 電腦的打法細節，方便比較 */
const tacticsOverride = process.env.BOT_TACTICS ? JSON.parse(process.env.BOT_TACTICS) : {};

/**
 * 依名稱建立電腦
 * @param {string} kind @param {number} seat @param {any} oldModule
 */
function makeBot(kind, seat, oldModule) {
  const options = { name: `${kind}${seat}`, seed: `stats/bot-${seat}` };
  if (kind === 'new') return new HeuristicBot({ ...options, tactics: tacticsOverride });
  if (kind === 'old') {
    if (!oldModule) throw new RangeError('用 old 時要給 --old 模組路徑');
    return new oldModule.HeuristicBot(options);
  }
  if (kind === 'basic') return new HeuristicBot({ ...options, level: 'basic' });
  if (kind === 'random') return new RandomBot(options);
  throw new RangeError(`未知的電腦：${kind}`);
}

/**
 * 跑一輪（四家固定座位）。
 * matches 是將數；給 hands 時改成跑滿這麼多局就停（不管打到第幾將）。
 * @param {{kinds: string[], matches?: number|null, hands?: number|null, seed: string, peek: boolean, rounds: number, oldModule?: any, log: StatsLog}} options
 */
export async function runStats({ kinds, matches = null, hands = null, seed, peek, rounds, oldModule = null, log }) {
  const view = new NullView();
  const scheduler = new ImmediateScheduler();
  const session = new Session({
    createMatch: ({ seed: s, rules, ...scenario }) => new Match({ rules: createRules({ rounds, ...(rules ?? {}) }), seed: s, ...scenario }),
    agents: kinds.map((k, seat) => makeBot(k, seat, oldModule)),
    modeProvider: () => ({ view, scheduler }),
    eventLog: log,
    clock: { now: () => performance.now(), setTimeout, clearTimeout },
    config: /** @type {any} */ ({
      mode: 'headless', seed, humanSeat: null, viewer: -1, matchLimit: hands ? null : matches, settlementSeconds: 0, matchEndSeconds: 0,
      autoPlay: false, speed: 1, rules: { rounds }, peek,
    }),
  });
  /** @type {Promise<void>|null} */
  let stopping = null;
  let played = 0;
  log.onHand = hands ? () => { if (++played === hands) stopping = session.stop(); } : null;
  await session.start();
  await stopping;
  log.onHand = null;
  return session.status().stats;
}

/** @param {number} a @param {number} b */
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : '-');
/** @param {number} a @param {number} b */
const avg = (a, b) => (b ? (a / b).toFixed(2) : '-');

/** @param {StatsLog} log */
export function formatStats(log) {
  const rows = [
    ['分組', '局數', '總輸贏', '每局', '胡牌率', '自摸率', '放槍率', '平均台', '幾巡胡', '默聽胡', '聽牌率', '聽巡', '聽後胡', '聽後放槍', '聽淨', '吃碰局', '吃碰次', '吃碰胡', '吃碰放槍', '吃碰淨'],
  ];
  for (const [key, l] of [...log.lines.entries()].sort()) {
    rows.push([
      key, String(l.hands), String(l.total), avg(l.total, l.hands), pct(l.wins, l.hands), pct(l.selfDraws, l.hands), pct(l.dealIns, l.hands), avg(l.taiWon, l.wins), avg(l.winTurns, l.wins),
      String(l.damaWins), pct(l.readyHands, l.hands), avg(l.readyTurns, l.readyHands), pct(l.readyWins, l.readyHands), pct(l.readyDealIns, l.readyHands), avg(l.readyNet, l.readyHands),
      String(l.claimHands), String(l.claims), pct(l.claimWins, l.claimHands), pct(l.claimDealIns, l.claimHands), avg(l.claimNet, l.claimHands),
    ]);
  }
  const width = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const lines = rows.map((r) => r.map((c, i) => c.padStart(width[i])).join('  '));
  lines.push(`共 ${log.hands} 局，流局 ${log.draws}（${pct(log.draws, log.hands)}）`);
  return lines.join('\n');
}

async function main() {
  const { values } = parseArgs({
    options: {
      matches: { type: 'string', default: '100' },
      hands: { type: 'string' },
      rounds: { type: 'string', default: '1' },
      seed: { type: 'string', default: 'stats' },
      bots: { type: 'string', default: 'new,new,new,new' },
      old: { type: 'string' },
      peek: { type: 'boolean', default: false },
      rotate: { type: 'boolean', default: false },
      'by-seat': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
    },
  });
  const kinds = String(values.bots).split(',').map((s) => s.trim());
  if (kinds.length !== 4) throw new RangeError('--bots 要四個');
  const oldModule = values.old ? await import(pathToFileURL(resolve(String(values.old))).href) : null;
  const matches = Number(values.matches);
  const hands = values.hands ? Number(values.hands) : null;
  const rounds = Number(values.rounds);
  /** @type {number[]} */
  let rotation = [];
  const log = new StatsLog((seat) => (values['by-seat'] ? `座${seat}:${rotation[seat]}` : rotation[seat]));
  const started = performance.now();
  for (let shift = 0; shift < (values.rotate ? 4 : 1); shift++) {
    const seated = kinds.map((_, seat) => kinds[(seat + shift) % 4]);
    rotation = /** @type {any} */ (seated);
    await runStats({ kinds: seated, matches, hands, seed: String(values.seed), peek: values.peek, rounds, oldModule, log });
  }
  const elapsed = performance.now() - started;
  if (values.json) {
    process.stdout.write(`${JSON.stringify({ hands: log.hands, draws: log.draws, lines: Object.fromEntries(log.lines) }, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${formatStats(log)}\n耗時 ${(elapsed / 1000).toFixed(1)} 秒${values.peek ? '（看四家手牌）' : ''}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}

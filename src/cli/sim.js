#!/usr/bin/env node
// @ts-check
/**
 * 無畫面模擬（同一套 Session，DI 注入 NullView + 全速排程，四家電腦）。
 *
 *   node src/cli/sim.js --matches 20 --seed demo --rounds 1
 *   node src/cli/sim.js --matches 3 --log output/sim.ndjson --audit
 *   node src/cli/sim.js --matches 1 --rounds 1 --view text      （文字畫面：每局結果）
 *   node src/cli/sim.js --bots standard,basic,random,standard
 *   node src/cli/sim.js --game riichi --matches 5 --rounds 2 --audit   （日本麻將：半莊）
 */
import { createWriteStream, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createHeadlessContainer } from '../di/profiles.js';
import { DEFAULT_GAME, packOf } from '../di/packs.js';
import { TOKENS, viewToken } from '../di/tokens.js';
import { NullEventLog } from '../runtime/event-log.js';
import { TextView } from '../view/text-view.js';

const HELP = `用法：node src/cli/sim.js [選項]
  --game NAME      哪一種麻將 taiwan|riichi（預設 taiwan）
  --matches N      跑幾將（日麻是幾場；預設 10）
  --rounds N       每將幾圈 1..4（預設 1）
  --seed TEXT      種子（預設 sim）
  --bots A,B,C,D   四家電腦 standard|fast|aggressive|cautious|basic|random（預設全部 standard；fast = 只求聽牌不防守）；日麻 simple|random
  --fee N          贏家抽成百分比 0..100（預設 0；神來也實測約 15）；日麻沒有抽成
  --log FILE       把事件寫成 NDJSON
  --audit          每一步檢查牌數守恆與輸贏總和
  --view text      注入文字畫面（輸出每局結果）；預設 none
  --json           結尾輸出 JSON 統計
  -h, --help       顯示說明`;

/** 寫檔用的紀錄器 */
class FileEventLog {
  /** @param {string} path */
  constructor(path) {
    mkdirSync(dirname(path), { recursive: true });
    this.stream = createWriteStream(path, { encoding: 'utf8' });
    this.count = 0;
  }
  /** @param {Record<string, unknown>} record */
  write(record) {
    this.stream.write(`${JSON.stringify(record)}\n`);
    this.count++;
  }
  close() {
    return new Promise((done) => this.stream.end(done));
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      game: { type: 'string', default: DEFAULT_GAME },
      matches: { type: 'string', default: '10' },
      rounds: { type: 'string', default: '1' },
      seed: { type: 'string', default: 'sim' },
      bots: { type: 'string' },
      fee: { type: 'string', default: '0' },
      log: { type: 'string' },
      audit: { type: 'boolean', default: false },
      view: { type: 'string', default: 'none' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help) {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const matches = Number(values.matches);
  const rounds = Number(values.rounds);
  if (!Number.isInteger(matches) || matches < 1) throw new RangeError('--matches 必須是正整數');
  const game = String(values.game), pack = packOf(game), japanese = game === 'riichi', fee = Number(values.fee);
  if (japanese && fee) throw new RangeError('日本麻將沒有抽成，不能用 --fee');
  if (japanese && values.view === 'text') throw new RangeError('--view text 只有台灣麻將能用');
  const bots = (values.bots ?? Array(4).fill(pack.botKinds[0]).join()).split(',').map((s) => s.trim());

  const container = createHeadlessContainer({
    game, seed: String(values.seed), matchLimit: matches, rules: japanese ? { rounds } : { rounds, feePercent: fee }, bots, audit: values.audit,
  });
  const fileLog = values.log ? new FileEventLog(resolve(String(values.log))) : null;
  container.register(TOKENS.eventLog, () => fileLog ?? new NullEventLog());
  if (values.view === 'text') {
    container.register(viewToken('headless'), () => new TextView({ write: (text) => process.stdout.write(text) }));
  } else if (values.view !== 'none') {
    throw new RangeError('--view 只能是 none 或 text');
  }

  /** @type {import('../runtime/session.js').Session} */
  const session = container.resolve(TOKENS.session);
  const started = performance.now();
  await session.start();
  const elapsed = performance.now() - started;
  await fileLog?.close();

  const { stats } = session.status();
  const names = container.resolve(TOKENS.config).names;
  const wins = stats.wins.reduce((a, b) => a + b, 0);
  const summary = {
    matches: stats.matches, hands: stats.hands, draws: stats.draws, wins,
    avgTai: wins ? +(stats.taiTotal / wins).toFixed(2) : 0, maxTai: stats.maxTai,
    elapsedMs: Math.round(elapsed), handsPerSecond: +(stats.hands / (elapsed / 1000)).toFixed(1),
    seats: [0, 1, 2, 3].map((s) => ({
      seat: s, name: names[s], bot: bots[s], total: stats.totals[s], netTotal: stats.netTotals[s], wins: stats.wins[s], selfDraws: stats.selfDraws[s], dealIns: stats.dealIns[s],
    })),
    log: fileLog ? { path: resolve(String(values.log)), records: fileLog.count } : null,
  };
  if (values.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return;
  }
  const unit = japanese ? '翻' : '台';
  const lines = [
    `完成 ${summary.matches} ${japanese ? '場' : '將'}、${summary.hands} 局（流局 ${summary.draws}），耗時 ${(summary.elapsedMs / 1000).toFixed(2)} 秒，每秒 ${summary.handsPerSecond} 局`,
    `胡牌 ${wins} 次，平均 ${summary.avgTai} ${unit}，最高 ${summary.maxTai} ${unit}${values.audit ? '；不變量檢查全部通過' : ''}`,
    `座位  名稱  電腦      累計輸贏${Number(values.fee) ? '  扣抽成後' : ''}    胡  自摸  放槍`,
    ...summary.seats.map((s) => `${String(s.seat).padEnd(4)}  ${s.name.padEnd(4, '　')}${s.bot.padEnd(9)} ${String(s.total).padStart(10)}${Number(values.fee) ? String(s.netTotal).padStart(10) : ''}  ${String(s.wins).padStart(3)}  ${String(s.selfDraws).padStart(4)}  ${String(s.dealIns).padStart(4)}`),
  ];
  if (summary.log) lines.push(`事件紀錄：${summary.log.path}（${summary.log.records} 筆）`);
  process.stdout.write(`${lines.join('\n')}\n`);
}

// 輸出接到 head 之類的程式被提早關閉時安靜結束
process.stdout.on('error', (error) => {
  if (/** @type {NodeJS.ErrnoException} */ (error).code === 'EPIPE') process.exit(0);
  throw error;
});

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});


// @ts-check
/**
 * 實戰統計：從主控的紀錄算出多常聽牌、報聽、胡、自摸，和寄幣輸贏。
 *
 *   node scripts/live-stats.js [--site godcome] [--since 2026-12-25]
 *
 * 只讀主控寫的 <日期>.ndjson（位置跟 live.js 一樣，也吃 MAJ_DATA）。一局打完時有記「聽過牌沒有」的才算進來（之前的舊紀錄沒有記）；看不出來的另外列，不猜。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { dataDir } from './live-options.js';

/** @typedef {{hands:number, unknown:number, tenpai:number, ready:number, win:number, selfDraw:number, coins:number, walls:number[]}} Tally  hands 有記聽牌的局；unknown 其中看不出來的；walls 聽牌時剩幾張 */

/** @param {Iterable<any>} events 依時間順序 @returns {Tally} */
export function tally(events) {
  /** @type {Tally} */
  const n = { hands: 0, unknown: 0, tenpai: 0, ready: 0, win: 0, selfDraw: 0, coins: 0, walls: [] };
  /** 按了胡、還沒確認：是不是自摸 */
  let self = false, won = /** @type {'胡'|'自摸'|null} */ (null), wall = /** @type {number|null} */ (null);
  const close = (/** @type {{ready:boolean|null, tenpai?:boolean|null}|null|undefined} */ last) => {
    if (last && last.tenpai !== undefined) {
      n.hands++;
      if (last.tenpai == null) n.unknown++;
      if (last.tenpai) { n.tenpai++; if (wall != null) n.walls.push(wall); }
      if (last.ready) n.ready++;
      if (won) n.win++;
      if (won === '自摸') n.selfDraw++;
    }
    won = null; wall = null;
  };
  for (const e of events) {
    if (e.t === 'decision' && e.intent?.type === 'win') self = e.state?.prompt === 'turn';
    else if (e.t === 'confirm' && e.intent?.type === 'win' && e.ok) won = self ? '自摸' : '胡';
    else if (e.t === 'tenpai') wall = e.wall;
    else if (e.t === 'handEnd' && e.tenpai !== undefined) n.coins += e.coins[1] - e.coins[0];
    else if (e.t === 'newHand') close(e.last);
    else if (e.t === 'matchEnd') close(e);
  }
  return n;
}

/** @param {Tally} n @returns {string} */
export function report(n) {
  const known = n.hands - n.unknown;
  if (!known) return '還沒有記到聽牌的牌局：新版打過幾局之後再看。';
  const line = (/** @type {string} */ name, /** @type {number} */ k, /** @type {number} */ of) => `${name}　${k} 局（${(100 * k / of).toFixed(1)}％${k ? `，約 ${(of / k).toFixed(1)} 局一次` : ''}）`;
  return [
    `共 ${n.hands} 局${n.unknown ? `，其中 ${n.unknown} 局看不出有沒有聽牌（聽牌率不算這幾局）` : ''}`,
    line('聽牌', n.tenpai, known), line('報聽', n.ready, n.hands), line('胡牌', n.win, n.hands), line('　其中自摸', n.selfDraw, n.hands),
    n.tenpai ? `聽牌後胡到　${(100 * n.win / n.tenpai).toFixed(1)}％` : '', n.walls.length ? `聽牌時平均剩　${(n.walls.reduce((a, b) => a + b, 0) / n.walls.length).toFixed(0)} 張` : '',
    `寄幣　${n.coins > 0 ? '+' : ''}${n.coins}（平均每局 ${(n.coins / n.hands).toFixed(1)}）`,
  ].filter(Boolean).join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { values: o } = parseArgs({ options: { site: { type: 'string', default: 'godcome' }, since: { type: 'string', default: '' } } });
  const at = dataDir(fileURLToPath(new URL('..', import.meta.url)), o.site, process.env.MAJ_DATA);
  if ('error' in at) { console.error(at.error); process.exit(1); }
  const { dir } = at;
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.ndjson') && f >= o.since).sort() : [];
  // 正在寫的最後一行可能只有一半
  const lines = files.flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n')).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  console.log(report(tally(lines)));
}

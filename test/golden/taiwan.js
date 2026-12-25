// @ts-check
/**
 * 台灣麻將的「標準答案」：固定種子打牌局，每個事件、每家的決定、結算、畫面都算進指紋。
 * 把台灣規則搬進規則包之前（3c33a2d）錄下來的；之後改程式，打出來的牌局不能有任何一點不同。
 *
 *   node test/golden/taiwan.js          跟 taiwan.json 對照
 *   node test/golden/taiwan.js --write  重錄（只有故意改規則或打法時才可以）
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHeadlessContainer } from '../../src/di/profiles.js';
import { TOKENS } from '../../src/di/tokens.js';
import { buildScene } from '../../src/view/scene.js';

const FILE = new URL('./taiwan.json', import.meta.url);

/** @type {{name:string, config:Record<string, any>}[]} */
export const CASES = [
  ...['standard', 'fast', 'aggressive', 'cautious', 'basic', 'random'].flatMap((bot) => [1, 2].map((n) => ({ name: `${bot} 第 ${n} 將`, config: { seed: `golden-${bot}-${n}`, bots: [bot, bot, bot, bot], rules: { rounds: 1 } } }))),
  { name: '四種打法同桌、打滿一將', config: { seed: 'golden-mixed', bots: ['standard', 'fast', 'aggressive', 'cautious'] } },
  { name: '抽成、河底、不能聽牌', config: { seed: 'golden-rules', bots: ['standard', 'fast', 'basic', 'random'], rules: { rounds: 1, feePercent: 15, riverBottom: true, allowReady: false } } },
];

/** 打完一個案例的指紋 @param {Record<string, any>} config */
export async function fingerprint(config) {
  const c = createHeadlessContainer({ matchLimit: 1, ...config }), session = c.resolve(TOKENS.session), hash = createHash('sha256');
  let steps = 0;
  const flush = session.flush.bind(session);
  session.flush = async (/** @type {any} */ match, /** @type {any} */ signal) => {
    const events = await flush(match, signal);
    hash.update(JSON.stringify(events));
    // 畫面比較慢：每 25 步畫一次，四家輪流看
    if (steps++ % 25 === 0) hash.update(JSON.stringify(buildScene({ observation: match.observe((steps / 25 | 0) % 4), ui: session.ui() })));
    return events;
  };
  await session.start();
  if (session.error) throw session.error;
  const { startedAt, elapsedMs, ...stats } = session.stats;
  hash.update(session.eventLog.toNdjson());
  hash.update(JSON.stringify(stats));
  return { hands: stats.hands, decisions: stats.decisions, totals: stats.totals, sha256: hash.digest('hex') };
}

export const expected = () => JSON.parse(readFileSync(FILE, 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = /** @type {Record<string, any>} */ ({});
  for (const { name, config } of CASES) { const t = Date.now(); out[name] = await fingerprint(config); console.log(name, JSON.stringify(out[name]).slice(0, 110), `${Date.now() - t} ms`); }
  if (process.argv.includes('--write')) writeFileSync(FILE, `${JSON.stringify(out, null, 1)}\n`);
  else { const same = JSON.stringify(out) === JSON.stringify(expected()); console.log(same ? '完全一樣' : '不一樣！'); process.exitCode = same ? 0 : 1; }
}

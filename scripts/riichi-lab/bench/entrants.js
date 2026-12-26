// 參賽者名單。自己的打法直接呼叫；majiang-ai 走 versus.js；其他人每家一個 entrants/<名稱>.json：
//   { "name", "project", "url", "version", "license", "command", "args", "cwd"?, "env"?, "timeout"? }
// command、args、cwd、env 裡可以用 {node}、{bench}（這個資料夾）、{ext}（外部專案放的地方，不進 git）、{exe}（Windows 是 .exe）。
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOT_KINDS, createBot } from '../../../src/ai/riichi/bots.js';
import { ExternalBot } from './external.js';

const BENCH = dirname(fileURLToPath(import.meta.url));
export const EXT = resolve(process.env.RIICHI_EXT ?? join(BENCH, '../../../output/riichi-ext'));
const fill = (v) => String(v).replaceAll('{node}', process.execPath).replaceAll('{bench}', BENCH).replaceAll('{ext}', EXT).replaceAll('{exe}', process.platform === 'win32' ? '.exe' : '');

export const externalNames = () => readdirSync(join(BENCH, 'entrants')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));

export function entrant(name) {
  if (name === 'majiang') return { name, kind: 'majiang' };
  if (BOT_KINDS.includes(name)) return { name, kind: 'own' };
  let info;
  // own:basic = 自己的打法走外部程序的介面，驗證介面用
  if (name.startsWith('own:')) info = { name, command: '{node}', args: ['{bench}/own-bot.js', name.slice(4)] };
  else info = JSON.parse(readFileSync(join(BENCH, 'entrants', `${name}.json`), 'utf8'));
  return { ...info, name, kind: 'external' };
}

/** majiang-ai 回傳 null（versus.js 的約定） */
export function createAgent(e, { onFault = null } = {}) {
  if (e.kind === 'majiang') return null;
  if (e.kind === 'own') return createBot(e.name);
  return new ExternalBot({
    name: e.name, command: fill(e.command), args: (e.args ?? []).map(fill), cwd: e.cwd ? fill(e.cwd) : undefined, env: Object.fromEntries(Object.entries(e.env ?? {}).map(([k, v]) => [k, fill(v)])),
    timeout: e.timeout, firstTimeout: e.firstTimeout, onFault,
  });
}

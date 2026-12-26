// Mortal-S42 的轉接：把比賽介面轉成 Mortal 的 mjai 用法，問另一個獨立程序（setup/mortal-s42.sh 裝在 repo 外）。
// Mortal 每收到一個「輪到自己可以動作」的事件就回答，所以只讓最後那個事件回答，前面的帶 can_act:false。
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';

const LATE = new Set(['dora', 'reach_accepted']);

/**
 * 一批事件 → 要送的順序與「該回答的那一個」。
 * Mortal 收到 dora、reach_accepted 會把這次能做的動作清掉，所以：
 * - 打牌之後才翻的寶牌移到打牌之前（Mortal 自己的對戰程式就是這個順序）；
 * - 最後的 reach_accepted 等回答完再送（Mortal 的對戰程式也是沒人胡、要吃碰或摸牌時才送）。
 * @param {any[]} events @returns {{before:any[], ask:any|null, after:any[]}}
 */
export function arrange(events) {
  const list = events.slice();
  for (let i = 1; i < list.length; i++) for (let k = i; k > 0 && list[k].type === 'dora' && list[k - 1].type === 'dahai'; k--) [list[k - 1], list[k]] = [list[k], list[k - 1]];
  let at = list.length - 1;
  while (at >= 0 && LATE.has(list[at].type)) at--;
  return { before: list.slice(0, Math.max(0, at)), ask: list[at] ?? null, after: list.slice(at + 1) };
}

/** Mortal 的回答 → 比賽介面的回答；沒回答（它認為沒事可做）時只能「不要」，並標 fill */
export function answer(reply, possible) {
  if (reply) { const { meta, ...action } = reply; void meta; return action; }
  if (possible.some((a) => a.type === 'none')) return { type: 'none', fill: 'Mortal 認為沒有動作可選' };
  return { type: 'error', message: `Mortal 沒有回答：${JSON.stringify(possible).slice(0, 500)}` };
}

async function main() {
  const dir = join(process.argv[2], 'mortal-s42'), python = join(dir, 'venv/bin/python');
  if (!existsSync(join(dir, 'serve.py'))) throw new Error(`還沒安裝：先跑 setup/mortal-s42.sh（${dir}）`);
  const child = spawn(python, ['serve.py', '--device', 'cpu'], { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] });
  child.on('exit', (code) => process.exit(code || 1)); // 它當掉，這裡也結束，讓裁判計成當掉並重開
  child.stdin.on('error', () => {});
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  /** 送一批，每個事件固定會有一行回應 */
  const send = async (events) => {
    if (events.length) child.stdin.write(events.map((e) => `${JSON.stringify(e)}\n`).join(''));
    let last = null;
    for (let i = 0; i < events.length; i++) { const got = await lines.next(); if (got.done) return new Promise(() => {}); last = JSON.parse(got.value); }
    return last;
  };
  const quiet = (list) => list.map((e) => ({ ...e, can_act: false }));
  let batch = [];
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    const e = JSON.parse(line);
    if (e.type !== 'request_action') { batch.push(e); continue; }
    const { before, ask, after } = arrange(batch);
    batch = [];
    const reply = ask ? await send([...quiet(before), ask]) : null;
    await send(quiet(after));
    process.stdout.write(`${JSON.stringify({ ...answer(reply, e.possible_actions), seq: e.seq })}\n`);
  }
  child.removeAllListeners('exit');
  child.stdin.end();
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();

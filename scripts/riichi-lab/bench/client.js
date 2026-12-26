// 給 JS 寫的轉接用的外框：一行一行讀 mjai，遇到 request_action 才回答一行。
import { createInterface } from 'node:readline';

/** @param {{onEvent:(e:any)=>void, onRequest:(possible:any[])=>any}} o  onRequest 丟出例外會回報成 error（裁判會計數） */
export function serve({ onEvent, onRequest }) {
  /** @type {Error|null} */
  let broken = null;
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (!line.trim()) return;
    const e = JSON.parse(line);
    if (e.type !== 'request_action') {
      if (e.type === 'start_game' || e.type === 'start_kyoku') broken = null;
      try { if (!broken) onEvent(e); } catch (x) { broken = /** @type {Error} */ (x); }
      return;
    }
    let reply;
    try { if (broken) throw broken; reply = onRequest(e.possible_actions); } catch (x) { reply = { type: 'error', message: String(/** @type {any} */ (x)?.stack ?? x).slice(0, 1500) }; }
    process.stdout.write(`${JSON.stringify({ ...reply, seq: e.seq })}\n`);
  }).on('close', () => process.exit(0));
}
